import { request as httpRequest } from "node:http";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import type { INestApplication } from "@nestjs/common";
import { createApplication } from "../src/app";
import { LOCAL } from "../src/config";
import { digest, passwordOptions } from "../src/auth";
import * as argon from "argon2";
import {
  base32Decode,
  base32Encode,
  currentCounter,
  generateRecoveryCodes,
  hotp,
  recoveryHash,
  verifyTotp,
} from "../src/mfa";

// ---- TOTP primitives against RFC 6238 test vectors (SHA-1, 30s step) ----

test("RFC 4226/6238 HOTP vectors reproduce with 6 and 8 digits", () => {
  // The RFC key "12345678901234567890" as a base32 secret.
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  const vectors8 = [
    [0, "84755224"],
    [1, "94287082"],
    [2, "37359152"],
    [3, "26969429"],
    [4, "40338314"],
    [5, "68254676"],
    [6, "18287922"],
    [7, "82162583"],
  ] as const;
  for (const [counter, expected] of vectors8)
    assert.equal(hotp(secret, counter, 8), expected);
  // RFC 6238 Appendix B, SHA-1, truncated to the standard 6 digits: T=59.
  assert.equal(hotp(secret, currentCounter(59_000)), "287082");
});

test("base32 round-trips and rejects invalid input", () => {
  const secret = base32Encode(Buffer.from("FinAI synthetic secret"));
  assert.equal(
    base32Decode(secret).toString(),
    "FinAI synthetic secret",
  );
  assert.throws(() => base32Decode("not base32 !!"));
});

test("TOTP verification accepts the window and rejects replays", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  const at = 1_111_111_111_000; // T = 37037037 (step 1 of RFC 6238)
  const code = hotp(secret, currentCounter(at));
  assert.equal(verifyTotp(secret, code, { at }).valid, true);
  assert.equal(verifyTotp(secret, code, { at }).counter, currentCounter(at));
  // One step old still matches inside the ±1 window.
  assert.equal(
    verifyTotp(secret, hotp(secret, currentCounter(at) - 1), { at }).valid,
    true,
  );
  // Two steps old never matches.
  assert.equal(
    verifyTotp(secret, hotp(secret, currentCounter(at) - 2), { at }).valid,
    false,
  );
  // Replay: the same counter cannot be accepted twice once recorded.
  const used = verifyTotp(secret, code, { at });
  assert.equal(
    verifyTotp(secret, code, { at, lastCounter: used.counter }).valid,
    false,
    "a used counter must never verify again",
  );
  assert.equal(verifyTotp(secret, "12345", { at }).valid, false);
  assert.equal(verifyTotp(secret, "abcdef", { at }).valid, false);
});

test("recovery codes hash and never repeat", () => {
  const { codes, hashes } = generateRecoveryCodes(6);
  assert.equal(codes.length, 6);
  assert.equal(new Set(codes).size, 6);
  for (const code of codes) {
    assert.match(code, /^[A-Z2-7]{5}-[A-Z2-7]{5}$/);
    assert.equal(hashes.includes(recoveryHash(code)), true);
  }
});

// ---- End-to-end MFA login over real HTTP against the session backend ----

const initialUrl = process.env.DATABASE_URL!;
assert.ok(
  ["127.0.0.1", "localhost"].includes(new URL(initialUrl).hostname),
  "Tests require local PostgreSQL",
);
const schema = `test_mfa_${randomUUID().replaceAll("-", "")}`;
const testUrl = new URL(initialUrl);
testUrl.searchParams.set("schema", schema);
const admin = new PrismaClient({ datasourceUrl: initialUrl });
const db = new PrismaClient({ datasourceUrl: testUrl.toString() });
const PASSWORD = "synthetic-mfa-test-password";
let app: INestApplication, url: string, proxyToken: string;
const origin = "https://finai.example";

before(async () => {
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  process.env.DATABASE_URL = testUrl.toString();
  for (let run = 0; run < 2; run++) {
    const migrated = spawnSync(
      process.execPath,
      ["node_modules/prisma/build/index.js", "migrate", "deploy"],
      { env: { ...process.env, DATABASE_URL: testUrl.toString() }, encoding: "utf8" },
    );
    assert.equal(migrated.status, 0, migrated.stderr);
  }
  await db.organisation.create({
    data: {
      id: LOCAL.organisationId,
      name: "MFA Test",
      paidAccessUntil: new Date("2099-01-01T00:00:00Z"),
    },
  });
  await db.user.create({ data: { id: LOCAL.userId } });
  await db.membership.create({
    data: {
      organisationId: LOCAL.organisationId,
      userId: LOCAL.userId,
      active: true,
    },
  });
  await db.account.create({
    data: {
      userId: LOCAL.userId,
      username: "mfa-tester",
      passwordHash: await argon.hash(PASSWORD, passwordOptions),
    },
  });
  proxyToken = randomUUID() + randomUUID();
  const instance = await createApplication({
    env: {
      ...process.env,
      NODE_ENV: "production",
      CHECKLIST_IDENTITY: "session",
      PUBLIC_ORIGIN: origin,
      API_HOST: "127.0.0.1",
      API_PORT: "0",
      API_TRUSTED_HOST: "finai.example",
      API_PROXY_TOKEN: proxyToken,
      DATABASE_URL: testUrl.toString(),
      FRONTEND_ORIGINS: origin,
    },
    quiet: true,
  });
  app = instance;
  url = await instance.getUrl();
});

after(async () => {
  await app?.close();
  await db.$disconnect();
  await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  await admin.$disconnect();
  process.env.DATABASE_URL = initialUrl;
});

function call(
  path: string,
  method = "GET",
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return new Promise<{
    r: { status: number; headers: Headers };
    data: any;
  }>((resolve, reject) => {
    const request = httpRequest(
      url + path,
      {
        method,
        headers: {
          Host: "finai.example",
          "X-Forwarded-Proto": "https",
          "X-Finai-Public-Host": "finai.example",
          "X-Finai-Proxy-Token": proxyToken,
          Origin: origin,
          "Content-Type": "application/json",
          ...headers,
        },
      },
      (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk));
        response.on("end", () => {
          const h = new Headers();
          for (const [key, value] of Object.entries(response.headers))
            if (value)
              h.set(key, Array.isArray(value) ? value.join(",") : value);
          resolve({
            r: { status: response.statusCode!, headers: h },
            data: text ? JSON.parse(text) : null,
          });
        });
      },
    );
    request.on("error", reject);
    request.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

// The tests log in far more often than the account-level limit allows;
// the limiter itself is covered by the dedicated rate-limit test below and
// by checklist.test.ts, so each login helper clears only the generic
// login buckets first.
async function clearLoginLimits() {
  await db.rateLimit.deleteMany({
    where: {
      key: {
        in: [digest("login-account:mfa-tester"), digest("login-ip:unknown")],
      },
    },
  });
}

const login = async () => {
  await clearLoginLimits();
  return call("/auth/login", "POST", {
    username: "mfa-tester",
    password: PASSWORD,
    organisationId: LOCAL.organisationId,
  });
};

/** A session cookie + CSRF pair from a plain (MFA-less) login. */
async function session() {
  const logged = await login();
  assert.equal(logged.r.status, 200);
  return {
    cookie: logged.r.headers.get("set-cookie")!.split(";")[0],
    csrf: logged.data.csrfToken,
  };
}

/** A login that returns an MFA challenge instead of a session. */
async function challenge() {
  const r = await login();
  assert.equal(r.r.status, 200);
  assert.equal(r.data.mfaRequired, true);
  assert.ok(!r.r.headers.get("set-cookie"));
  assert.ok(!r.data.csrfToken);
  return r.data.challengeToken as string;
}

/**
 * The next code the server will actually accept: replay protection records
 * the last used counter, so this picks the lowest still-valid counter in the
 * current ±1 window, or waits for the next 30-second window when both are
 * spent. The end-to-end tests exercise real replay protection this way.
 */
async function freshCode(secret: string) {
  for (;;) {
    const row = await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaLastCounter: true },
    });
    const last =
      row?.mfaLastCounter === null || row?.mfaLastCounter === undefined
        ? -1
        : Number(row.mfaLastCounter);
    const present = currentCounter(Date.now());
    for (const candidate of [present, present + 1])
      if (candidate > last) return hotp(secret, candidate);
    const next = (present + 1) * 30_000 - Date.now() + 100;
    await new Promise((resolve) => setTimeout(resolve, next));
  }
}

test("enrollment requires the password, then a working authenticator code", async () => {
  const { cookie, csrf } = await session();
  const headers = { Cookie: cookie, "X-CSRF-Token": csrf };
  // Unauthenticated and CSRF-less calls are rejected before anything else.
  assert.equal(
    (await call("/auth/mfa/enroll", "POST", { password: PASSWORD })).r.status,
    401,
  );
  assert.equal(
    (
      await call(
        "/auth/mfa/enroll",
        "POST",
        { password: PASSWORD },
        { Cookie: cookie },
      )
    ).r.status,
    403,
  );
  // Wrong step-up password is denied.
  assert.equal(
    (
      await call("/auth/mfa/enroll", "POST", { password: "wrong" }, headers)
    ).r.status,
    401,
  );
  const enrolled = await call(
    "/auth/mfa/enroll",
    "POST",
    { password: PASSWORD },
    headers,
  );
  assert.equal(enrolled.r.status, 200);
  assert.match(enrolled.data.secret, /^[A-Z2-7]{32}$/);
  assert.match(
    enrolled.data.otpauth,
    /^otpauth:\/\/totp\/FinAI%3Amfa-tester\?/,
  );
  const stored = await db.account.findUnique({
    where: { userId: LOCAL.userId },
    select: { mfaSecret: true, mfaEnabledAt: true },
  });
  assert.equal(stored!.mfaSecret, enrolled.data.secret);
  assert.equal(stored!.mfaEnabledAt, null, "not enabled before confirmation");
  // A wrong confirmation code cannot enable MFA.
  assert.equal(
    (
      await call("/auth/mfa/enable", "POST", { code: "000000" }, headers)
    ).r.status,
    401,
  );
  assert.equal(
    (
      await db.account.findUnique({
        where: { userId: LOCAL.userId },
        select: { mfaEnabledAt: true },
      })
    )!.mfaEnabledAt,
    null,
  );
  const enabled = await call(
    "/auth/mfa/enable",
    "POST",
    { code: await freshCode(enrolled.data.secret) },
    headers,
  );
  assert.equal(enabled.r.status, 200);
  assert.equal(enabled.data.enabled, true);
  assert.equal(enabled.data.recoveryCodes.length, 10);
  // Status reflects the enabled state.
  const status = await call("/auth/mfa/status", "GET", undefined, {
    Cookie: cookie,
  });
  assert.equal(status.r.status, 200);
  assert.equal(status.data.enabled, true);
  assert.equal(status.data.remainingRecoveryCodes, 10);
});

test("login with MFA requires the second factor and consumes challenges once", async () => {
  const secret = (
    await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaSecret: true },
    })
  )!.mfaSecret!;
  // Password alone no longer issues a session.
  const token = await challenge();
  // A wrong code is denied and the challenge survives for the right code.
  const wrong = await call("/auth/login/mfa", "POST", {
    challengeToken: token,
    code: "000000",
  });
  assert.equal(wrong.r.status, 401);
  assert.ok(!wrong.r.headers.get("set-cookie"));
  const missing = await call("/auth/login/mfa", "POST", {
    challengeToken: token,
  });
  assert.equal(missing.r.status, 400);
  const malformed = await call("/auth/login/mfa", "POST", {
    challengeToken: token,
    code: "12345",
  });
  assert.equal(malformed.r.status, 422);
  const done = await call("/auth/login/mfa", "POST", {
    challengeToken: token,
    code: await freshCode(secret),
  });
  assert.equal(done.r.status, 200);
  assert.ok(
    done.r.headers.get("set-cookie")!.includes("__Host-finai_session"),
  );
  assert.ok(done.data.csrfToken);
  // The same challenge token cannot be used twice.
  assert.equal(
    (
      await call("/auth/login/mfa", "POST", {
        challengeToken: token,
        code: await freshCode(secret),
      })
    ).r.status,
    401,
  );
  // A brand-new TOTP code from a fresh challenge works.
  const fresh = await challenge();
  const second = await call("/auth/login/mfa", "POST", {
    challengeToken: fresh,
    code: await freshCode(secret),
  });
  assert.equal(second.r.status, 200);
});

test("a TOTP code cannot be replayed inside its validity window", async () => {
  const secret = (
    await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaSecret: true },
    })
  )!.mfaSecret!;
  const shared = await freshCode(secret);
  const first = await call("/auth/login/mfa", "POST", {
    challengeToken: await challenge(),
    code: shared,
  });
  assert.equal(first.r.status, 200, "first use must succeed");
  // The counter recorded from the first login now blocks the same code.
  const replay = await call("/auth/login/mfa", "POST", {
    challengeToken: await challenge(),
    code: shared,
  });
  assert.equal(replay.r.status, 401, "replayed code must be rejected");
});

test("recovery codes work exactly once and decrement the store", async () => {
  const before = (
    await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaRecoveryHashes: true },
    })
  )!.mfaRecoveryHashes;
  // Disable then re-enroll through the API to receive a fresh recovery set.
  const secret0 = (
    await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaSecret: true },
    })
  )!.mfaSecret!;
  const { cookie, csrf } = await call("/auth/login", "POST", {
    username: "mfa-tester",
    password: PASSWORD,
    organisationId: LOCAL.organisationId,
  }).then(async (r) => {
    const t = r.data.challengeToken;
    const done = await call("/auth/login/mfa", "POST", {
      challengeToken: t,
      code: await freshCode(secret0),
    });
    return {
      cookie: done.r.headers.get("set-cookie")!.split(";")[0],
      csrf: done.data.csrfToken,
    };
  });
  const headers = { Cookie: cookie, "X-CSRF-Token": csrf };
  const disabled = await call(
    "/auth/mfa/disable",
    "POST",
    { password: PASSWORD, code: await freshCode(secret0) },
    headers,
  );
  assert.equal(disabled.r.status, 200);
  const enrolled = await call(
    "/auth/mfa/enroll",
    "POST",
    { password: PASSWORD },
    headers,
  );
  assert.equal(enrolled.r.status, 200);
  const enabled = await call(
    "/auth/mfa/enable",
    "POST",
    { code: await freshCode(enrolled.data.secret) },
    headers,
  );
  assert.equal(enabled.r.status, 200);
  const recovery = enabled.data.recoveryCodes as string[];
  const secret = enrolled.data.secret as string;
  // Recovery code spends once.
  const spent = await call("/auth/login/mfa", "POST", {
    challengeToken: await challenge(),
    recoveryCode: recovery[0].toLowerCase(),
  });
  assert.equal(spent.r.status, 200);
  assert.ok(spent.r.headers.get("set-cookie"));
  // The same recovery code never works again.
  assert.equal(
    (
      await call("/auth/login/mfa", "POST", {
        challengeToken: await challenge(),
        recoveryCode: recovery[0],
      })
    ).r.status,
    401,
  );
  // Other recovery codes still work and the count decreased.
  const status = await call("/auth/mfa/status", "GET", undefined, {
    Cookie: cookie,
  });
  assert.equal(status.data.remainingRecoveryCodes, recovery.length - 1);
  const another = await call("/auth/login/mfa", "POST", {
    challengeToken: await challenge(),
    recoveryCode: recovery[1],
  });
  assert.equal(another.r.status, 200);
  // A TOTP login still works alongside recovery codes.
  const totpLogin = await call("/auth/login/mfa", "POST", {
    challengeToken: await challenge(),
    code: await freshCode(secret),
  });
  assert.equal(totpLogin.r.status, 200);
  assert.notEqual(
    before.length,
    0,
    "the original set had codes for comparison",
  );
});

test("a password reset between the two steps kills the challenge", async () => {
  const token = await challenge();
  const secret = (
    await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaSecret: true },
    })
  )!.mfaSecret!;
  // The reset changes the password hash the challenge was bound to.
  await db.account.update({
    where: { userId: LOCAL.userId },
    data: { passwordHash: await argon.hash(PASSWORD, passwordOptions) },
  });
  assert.equal(
    (
      await call("/auth/login/mfa", "POST", {
        challengeToken: token,
        code: await freshCode(secret),
      })
    ).r.status,
    401,
    "an old password proof must not complete after a reset",
  );
});

test("an expired challenge is refused", async () => {
  const token = await challenge();
  const secret = (
    await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaSecret: true },
    })
  )!.mfaSecret!;
  await db.mfaChallenge.updateMany({
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  assert.equal(
    (
      await call("/auth/login/mfa", "POST", {
        challengeToken: token,
        code: await freshCode(secret),
      })
    ).r.status,
    401,
  );
});

test("disable requires password and code, then login is single-factor again", async () => {
  const secret = (
    await db.account.findUnique({
      where: { userId: LOCAL.userId },
      select: { mfaSecret: true },
    })
  )!.mfaSecret!;
  const { cookie, csrf } = await call("/auth/login", "POST", {
    username: "mfa-tester",
    password: PASSWORD,
    organisationId: LOCAL.organisationId,
  }).then(async (r) => {
    const done = await call("/auth/login/mfa", "POST", {
      challengeToken: r.data.challengeToken,
      code: await freshCode(secret),
    });
    return {
      cookie: done.r.headers.get("set-cookie")!.split(";")[0],
      csrf: done.data.csrfToken,
    };
  });
  const headers = { Cookie: cookie, "X-CSRF-Token": csrf };
  // Wrong password cannot disable.
  assert.equal(
    (
      await call(
        "/auth/mfa/disable",
        "POST",
        { password: "wrong", code: "000000" },
        headers,
      )
    ).r.status,
    401,
  );
  const disabled = await call(
    "/auth/mfa/disable",
    "POST",
    { password: PASSWORD, code: await freshCode(secret) },
    headers,
  );
  assert.equal(disabled.r.status, 200);
  assert.equal(disabled.data.enabled, false);
  const status = await call("/auth/mfa/status", "GET", undefined, {
    Cookie: cookie,
  });
  assert.equal(status.data.enabled, false);
  assert.equal(status.data.remainingRecoveryCodes, 0);
  // Login returns straight to a session now.
  const direct = await login();
  assert.equal(direct.r.status, 200);
  assert.ok(direct.data.csrfToken);
  assert.equal(direct.data.mfaRequired, undefined);
});

test("re-enrollment is refused while MFA is enabled", async () => {
  const { cookie, csrf } = await session();
  const enrolled = await call(
    "/auth/mfa/enroll",
    "POST",
    { password: PASSWORD },
    { Cookie: cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(enrolled.r.status, 200);
  const enabled = await call(
    "/auth/mfa/enable",
    "POST",
    { code: await freshCode(enrolled.data.secret) },
    { Cookie: cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(enabled.r.status, 200);
  const again = await call(
    "/auth/mfa/enroll",
    "POST",
    { password: PASSWORD },
    { Cookie: cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(again.r.status, 409);
  assert.equal(again.data.code, "MFA_ALREADY_ENABLED");
  // Clean up: leave the account single-factor for any later suites.
  const disabled = await call(
    "/auth/mfa/disable",
    "POST",
    { password: PASSWORD, code: await freshCode(enrolled.data.secret) },
    { Cookie: cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(disabled.r.status, 200);
});

test("MFA completion is rate-limited per challenge token", async () => {
  const { cookie, csrf } = await session();
  const enrolled = await call(
    "/auth/mfa/enroll",
    "POST",
    { password: PASSWORD },
    { Cookie: cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(enrolled.r.status, 200);
  const enabled = await call(
    "/auth/mfa/enable",
    "POST",
    { code: await freshCode(enrolled.data.secret) },
    { Cookie: cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(enabled.r.status, 200);
  const secret = enrolled.data.secret as string;
  const token = await challenge();
  let limited = false;
  for (let i = 0; i < 12; i++) {
    const r = await call("/auth/login/mfa", "POST", {
      challengeToken: token,
      code: "000000",
    });
    if (r.r.status === 429) {
      limited = true;
      break;
    }
    assert.equal(r.r.status, 401);
  }
  assert.equal(limited, true, "brute-forcing a challenge must be limited");
  const disabled = await call(
    "/auth/mfa/disable",
    "POST",
    { password: PASSWORD, code: await freshCode(secret) },
    { Cookie: cookie, "X-CSRF-Token": csrf },
  );
  assert.equal(disabled.r.status, 200);
});
