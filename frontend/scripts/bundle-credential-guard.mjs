// Production bundle credential guard (December 2026 hardening).
//
// The public browser assets must never carry real account verifiers. The
// synthetic demo sign-in (demo@finai8.com, public password shown on the
// log-in card) is the only credential record allowed in the bundle. Any
// address from the real-account denylist — addresses that were previously
// shipped by mistake — fails the deployment build before it reaches the
// public. Extracted as a module so the failure behavior is unit-tested.
import { readdirSync, lstatSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";

// Addresses known to have been exposed in earlier shipped bundles. If a real
// address was provisioned by mistake again, add it here and rotate it.
export const REAL_ACCOUNT_DENYLIST = ["tariksahon@gmail.com"];
// @finai8.com addresses legitimately appearing in public assets: the
// synthetic demo sign-in and the public contact/support addresses.
export const ALLOWED_FINAI8_ADDRESSES = new Set([
  "demo@finai8.com",
  "info@finai8.com",
  "support@finai8.com",
]);
const TEXT_EXTENSIONS = new Set([".html", ".js", ".css", ".svg", ".txt"]);
const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

export function collectBundleEmails(dist) {
  const seen = new Set();
  const scanDirectory = (path) => {
    for (const name of readdirSync(path)) {
      const entry = resolve(path, name);
      if (lstatSync(entry).isDirectory()) scanDirectory(entry);
      else if (TEXT_EXTENSIONS.has(extname(entry))) {
        const content = readFileSync(entry, "utf8");
        for (const match of content.matchAll(EMAIL_PATTERN))
          seen.add(match[0].toLowerCase());
      }
    }
  };
  scanDirectory(dist);
  return seen;
}

/** Throws on any violation; returns the collected emails otherwise. */
export function verifyBundleCredentials(
  dist,
  { denylist = REAL_ACCOUNT_DENYLIST, allowed = ALLOWED_FINAI8_ADDRESSES } = {},
) {
  const seen = collectBundleEmails(dist);
  for (const email of seen)
    if (denylist.includes(email))
      throw new Error(
        `Real account verifier "${email}" found in the production bundle; real credentials must never ship to the browser.`,
      );
  for (const email of seen)
    if (email.endsWith("@finai8.com") && !allowed.has(email))
      throw new Error(
        `Unexpected @finai8.com address in the bundle: "${email}". Only the synthetic demo sign-in and the public contact addresses may appear.`,
      );
  if (!seen.has("demo@finai8.com"))
    throw new Error(
      "Synthetic demo sign-in missing from the bundle; the demo log-in would dead-end.",
    );
  return seen;
}
