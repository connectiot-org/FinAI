// TOTP multi-factor authentication (RFC 6238 / RFC 4226, DDR F-10).
//
// Implemented directly on node:crypto with no new dependencies: base32
// secrets, HMAC-SHA-1, 30-second steps, 6-digit codes and a one-step
// window on either side. Verification is timing-safe and refuses counters
// at or below the account's last accepted counter, so a captured code
// cannot be replayed within its validity window.
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** RFC 4648 base32 (no padding) decode. */
export function base32Decode(value: string): Buffer {
  const clean = value.replace(/=+$/, "").replace(/[\s-]/g, "");
  if (clean.length === 0 || /[^A-Z2-7]/i.test(clean))
    throw new Error("Invalid base32 secret.");
  let bits = 0,
    buffer = 0;
  const bytes: number[] = [];
  for (const character of clean.toUpperCase()) {
    buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** RFC 4648 base32 (no padding) encode. */
export function base32Encode(data: Buffer): string {
  let bits = 0,
    value = 0,
    output = "";
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

/** A fresh 160-bit TOTP secret, base32-encoded for authenticator apps. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

/** HOTP (RFC 4226) with a configurable digit count for test vectors. */
export function hotp(
  secret: string,
  counter: number,
  digits = 6,
): string {
  const counterBytes = Buffer.alloc(8);
  // JavaScript numbers stay exact far above the 2^48 counter range used by
  // TOTP, so the writeUInt32BE pair below covers the full 64-bit counter.
  counterBytes.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBytes.writeUInt32BE(counter % 0x100000000, 4);
  const digest = createHmac("sha1", base32Decode(secret))
    .update(counterBytes)
    .digest();
  // Dynamic truncation (RFC 4226 §5.3).
  const offset = digest[digest.length - 1] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, "0");
}

/** The current TOTP step for a moment in time (default 30 seconds). */
export function currentCounter(at = Date.now(), stepSeconds = 30): number {
  return Math.floor(at / 1000 / stepSeconds);
}

export type TotpVerification = {
  /** True when the code is valid; when false, other fields are absent. */
  valid: boolean;
  /** The counter the code matched (within the ±1 window). */
  counter?: number;
};

/**
 * Verify a 6-digit TOTP code with a one-step window on either side.
 * `lastCounter` rejects replays: a counter at or below it never matches.
 */
export function verifyTotp(
  secret: string,
  code: string,
  options: {
    at?: number;
    stepSeconds?: number;
    window?: number;
    lastCounter?: number | bigint | null;
  } = {},
): TotpVerification {
  const at = options.at ?? Date.now(),
    stepSeconds = options.stepSeconds ?? 30,
    window = options.window ?? 1,
    lastCounter =
      options.lastCounter === null || options.lastCounter === undefined
        ? null
        : Number(options.lastCounter);
  if (!/^\d{6}$/.test(code)) return { valid: false };
  const present = currentCounter(at, stepSeconds);
  for (
    let counter = present - window;
    counter <= present + window;
    counter++
  ) {
    if (counter < 0) continue;
    if (lastCounter !== null && counter <= Number(lastCounter)) continue;
    const expected = hotp(secret, counter);
    if (
      expected.length === code.length &&
      timingSafeEqual(Buffer.from(expected), Buffer.from(code))
    )
      return { valid: true, counter };
  }
  return { valid: false };
}

/** Ten recovery codes in the human-friendly abcde-fghij shape. */
export function generateRecoveryCodes(count = 10): {
  codes: string[];
  hashes: string[];
} {
  const codes: string[] = [],
    hashes: string[] = [];
  while (codes.length < count) {
    const code =
      base32Encode(randomBytes(5)).slice(0, 5) +
      "-" +
      base32Encode(randomBytes(5)).slice(0, 5);
    if (!codes.includes(code)) {
      codes.push(code);
      hashes.push(recoveryHash(code));
    }
  }
  return { codes, hashes };
}

/** Recovery codes are matched on their sha256 digest, never in the clear. */
export function recoveryHash(code: string): string {
  return createHash("sha256")
    .update(code.trim().toLowerCase())
    .digest("hex");
}

/**
 * The otpauth:// URI authenticator apps import. The account label uses the
 * issuer convention; callers supply the username (already lower-cased) and
 * the site name.
 */
export function otpauthUri(username: string, secret: string, issuer = "FinAI") {
  const label = encodeURIComponent(`${issuer}:${username}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
