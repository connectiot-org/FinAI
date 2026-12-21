import { test, expect } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { createHmac } from "node:crypto";
let fixture: ChildProcess,
  info: { origin: string; organisationId: string; entityId: string };
async function action(command: string) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("Fixture command timeout")),
      15000,
    );
    fixture.once("message", (v: { ok: boolean }) => {
      clearTimeout(timer);
      if (v.ok) resolve();
      else reject(new Error("Fixture failed"));
    });
    fixture.send(command);
  });
}
test.beforeAll(async () => {
  fixture = spawn(
    process.execPath,
    [
      "--env-file=../backend/.env",
      "--import",
      "../backend/node_modules/tsx/dist/loader.mjs",
      "scripts/session-fixture.ts",
    ],
    {
      env: { ...process.env, FINAI_TEST_WORKSPACE: "1" },
      stdio: ["ignore", "ignore", "pipe", "ipc"],
    },
  );
  let stderr = "";
  fixture.stderr?.on("data", (c) => (stderr += c));
  info = await new Promise((resolve, reject) => {
    fixture.once("message", (v) => resolve(v as typeof info));
    fixture.once("exit", () =>
      reject(new Error("Synthetic workspace fixture failed: " + stderr)),
    );
  });
});
test.afterAll(async () => {
  if (fixture?.exitCode === null) {
    const done = new Promise<void>((r) => fixture.once("exit", () => r()));
    fixture.kill("SIGTERM");
    await done;
  }
});
test("real private workspace: single session, imported snapshots, saved tasks/subscriptions, restart, expiry/logout and no demo persistence", async ({
  page,
  context,
}) => {
  const capture = async (name: string) => {
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `artifacts/workspace-production/${name}-${width}.png`,
        fullPage: true,
      });
    }
  };
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(info.origin + "/workspace");
  await page.getByLabel("Account name").fill("browser-test");
  await page.getByLabel("Organisation ID").fill(info.organisationId);
  await page
    .getByLabel("Password", { exact: true })
    .fill("synthetic-browser-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const card = page.getByRole("region", {
    name: "Outstanding by customer",
    exact: true,
  });
  await card.getByLabel("Receivables entity").selectOption(info.entityId);
  await expect(card.locator("dd")).toHaveText(["$750.00", "1", "1"]);
  await expect(
    page.getByRole("button", { name: "Sign out", exact: true }),
  ).toHaveCount(1);
  await expect(page.locator(".finance-snapshot")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Northstar");
  await page
    .getByRole("link", { name: "Monthly checklist", exact: true })
    .click();
  await page.getByLabel("Checklist entity").selectOption(info.entityId);
  await page.getByLabel("Checklist month").fill("2061-09");
  await page.getByLabel("Task title").fill("Synthetic workspace task");
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "Synthetic workspace task" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("checkbox", { name: "Synthetic workspace task" }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Subscriptions", exact: true }).click();
  await page
    .getByLabel("Subscription entity", { exact: true })
    .selectOption(info.entityId);
  await page
    .getByRole("button", { name: "Add subscription", exact: true })
    .click();
  await page
    .getByLabel("Supplier name", { exact: true })
    .fill("Synthetic workspace supplier");
  await page
    .getByLabel("Subscription name", { exact: true })
    .fill("Workspace plan");
  await page.getByLabel("Renewal date", { exact: true }).fill("2061-10-01");
  await page
    .getByRole("button", { name: "Save subscription", exact: true })
    .click();
  await expect(
    page.getByRole("cell", {
      name: "Synthetic workspace supplier Workspace plan",
      exact: true,
    }),
  ).toBeVisible();
  await action("restart");
  await page.reload();
  await expect(
    page.getByRole("cell", {
      name: "Synthetic workspace supplier Workspace plan",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Receivables", exact: true }).click();
  await page.getByLabel("Receivables entity").selectOption(info.entityId);
  await expect(
    page.getByRole("heading", { name: "Imported invoices", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "$750.00", exact: true }),
  ).toBeVisible();
  await capture("invoices");
  const pinned = new URL(page.url()).searchParams.get("snapshotId");
  await action("importB");
  await page.reload();
  expect(new URL(page.url()).searchParams.get("snapshotId")).toBe(pinned);
  await expect(
    page.getByRole("cell", { name: "$750.00", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Customers", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Customer balances", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Issue periods", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Balances by invoice issue month",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await card.getByLabel("Receivables entity").selectOption(info.entityId);
  await expect(card.locator("dd")).toHaveText(["$500.00", "1", "1"]);
  await expect(card).toContainText("version 2");
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `artifacts/workspace-production/overview-${width}.png`,
      fullPage: true,
    });
  }
  await page.getByRole("link", { name: "Imports", exact: true }).click();
  await page
    .getByLabel("Import entity", { exact: true })
    .selectOption(info.entityId);
  const register = {
    schemaVersion: 1,
    currency: "USD",
    completeRegister: true,
    sourceName: "Synthetic browser source C",
    sourceCapturedAt: "2026-10-24T00:00:00Z",
    invoices: [
      {
        invoiceId: "browser-invoice",
        customerId: "browser-customer",
        customerName: "Synthetic browser customer",
        issuedOn: "2026-09-01",
        status: "Issued",
        amountCents: 32100,
        paidCents: 0,
      },
    ],
  };
  await page.getByLabel("Register JSON file", { exact: false }).setInputFiles({
    name: "synthetic.json",
    mimeType: "application/json",
    buffer: Buffer.from(" ".repeat(17000) + JSON.stringify(register)),
  });
  await page
    .getByRole("button", { name: "Preview import", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Review before applying" }),
  ).toBeVisible();
  await expect(page.locator("dd")).toContainText([
    "Synthetic browser source C",
  ]);
  await capture("import-preview");
  await page
    .getByRole("button", { name: "Confirm and apply snapshot" })
    .click();
  await expect(
    page.getByText("Version 3: Synthetic browser source C", { exact: false }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Administration", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Server audit" }),
  ).toBeVisible();
  await expect(
    page.getByText("receivables.preview_applied", { exact: false }),
  ).toBeVisible();
  await capture("administration");
  await page
    .getByLabel("Entity name", { exact: true })
    .fill("Synthetic browser-created entity");
  await page
    .getByRole("button", { name: "Create entity", exact: true })
    .click();
  await page.getByRole("link", { name: "Overview", exact: true }).click();
  await card.getByLabel("Receivables entity").selectOption(info.entityId);
  await expect(card.locator("dd")).toHaveText(["$321.00", "1", "1"]);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  const cookie = (await context.cookies()).find(
    (c) => c.name === "__Host-finai_session",
  );
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.secure).toBe(true);
  await action("proxyOff");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("alert").first()).toContainText("unavailable");
  await expect(
    page.getByRole("heading", { name: "Sign in to your finance workspace" }),
  ).toHaveCount(0);
  await action("proxyOn");
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to your finance workspace" }),
  ).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.getByLabel("Account name").fill("browser-test");
  await page.getByLabel("Organisation ID").fill(info.organisationId);
  await page
    .getByLabel("Password", { exact: true })
    .fill("synthetic-browser-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page
    .getByRole("link", { name: "Monthly checklist", exact: true })
    .click();
  await action("expire");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Sign in to your finance workspace" }),
  ).toBeVisible();
  await expect(
    page.getByText("Synthetic workspace task", { exact: true }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  expect(errors).toEqual([]);
});

// ---- Multi-factor authentication (DDR F-10) ----
// The TOTP primitive is reproduced inline (base32 + HMAC-SHA-1) so the
// browser suite stays independent of the backend's dist bundle.
function hotp(secret: string, counter: number) {
  let bits = 0,
    buffer = 0;
  const bytes: number[] = [];
  for (const character of secret) {
    buffer =
      (buffer << 5) | "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  const counterBytes = Buffer.alloc(8);
  counterBytes.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBytes.writeUInt32BE(counter % 0x100000000, 4);
  const digest = createHmac("sha1", Buffer.from(bytes))
    .update(counterBytes)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return String(binary % 10 ** 6).padStart(6, "0");
}
const presentCounter = () => Math.floor(Date.now() / 1000 / 30);
test("TOTP multi-factor sign-in challenge on the production workspace", async ({
  page,
}) => {
  try {
    await page.goto(info.origin + "/workspace/security");
    await expect(
      page.getByRole("heading", { name: "Sign in to your finance workspace" }),
    ).toBeVisible();
    await page.getByLabel("Account name").fill("browser-test");
    await page.getByLabel("Organisation ID").fill(info.organisationId);
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-browser-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Account security" }),
    ).toBeVisible();
    // Enrollment: password step-up, secret shown once, then a working code.
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-browser-password");
    await page.getByRole("button", { name: "Start enrollment" }).click();
    const secret = (await page.locator("code").first().textContent())!.replace(
      /[^A-Z2-7]/g,
      "",
    );
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    await page
      .getByLabel("Authenticator code")
      .fill(hotp(secret, presentCounter()));
    await page.getByRole("button", { name: "Confirm and enable" }).click();
    await expect(
      page.getByText("Multi-factor authentication is enabled"),
    ).toBeVisible();
    await expect(page.getByRole("listitem")).toHaveCount(10);
    // Sign out: the password alone must no longer be enough.
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Sign in to your finance workspace" }),
    ).toBeVisible();
    await page.getByLabel("Account name").fill("browser-test");
    await page.getByLabel("Organisation ID").fill(info.organisationId);
    await page
      .getByLabel("Password", { exact: true })
      .fill("synthetic-browser-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(
      page.getByText("multi-factor authentication", { exact: false }),
    ).toBeVisible();
    // A wrong code is refused without consuming the challenge.
    await page.getByLabel("Authenticator code").fill("000000");
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(page.getByRole("alert")).toContainText("Sign-in failed");
    // The valid code (next counter in the window) completes the sign-in.
    await page
      .getByLabel("Authenticator code")
      .fill(hotp(secret, presentCounter() + 1));
    await page.getByRole("button", { name: "Verify and sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Account security" }),
    ).toBeVisible();
    await expect(
      page.getByText("Multi-factor authentication is enabled"),
    ).toBeVisible();
  } finally {
    // Always leave the shared synthetic account single-factor for the
    // other suites, even when an assertion above fails.
    await action("mfaOff");
  }
});
