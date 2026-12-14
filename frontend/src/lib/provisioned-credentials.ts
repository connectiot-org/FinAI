// Synthetic demo accounts for the public log-in entry.
//
// Production hardening (December 2026): this file previously shipped the
// company owner's real personal address with a salted PBKDF2 verifier in
// browser-delivered source — anyone could take the published verifier and
// brute-force the password offline, and the real address itself was public.
// Real customer sign-ins never belonged here: paying customers authenticate
// against the backend identity architecture (/auth/login, argon2id server
// sessions, CSRF and rate limits) on session-mode deployments — the /login
// page only opens the standalone SYNTHETIC demonstration workspace
// (local Northstar fixtures under finai-demo-v1; no real company data).
//
// The only credentials allowed in this file are therefore clearly synthetic
// demo records whose password is intentionally public (printed on the
// log-in card), because the data behind the gate is itself a public
// demonstration. The PBKDF2 stretching and lockout ledger remain in place so
// the demo exercises the real verification machinery.
//
// Each record stores a PBKDF2-HMAC-SHA256 verifier (16-byte random salt,
// 310k iterations, 256-bit derived key). Derive new synthetic records with:
//
//   node scripts/provision-account.mjs demo@finai8.com 'Their-Password-123'
//
// NEVER provision a real person's address here; the production bundle
// check in scripts/vercel-build.mjs fails the build if a known real
// account email appears in the shipped assets.

export type ProvisionedAccount = {
  /** normalized (trimmed, lower-cased) sign-in email */
  email: string;
  /** base64 of the 16-byte random salt */
  salt: string;
  /** base64 of the 256-bit PBKDF2 derived key */
  hash: string;
  iterations: number;
};

// The clearly synthetic demo sign-in. The password is public by design and
// shown on the log-in card; everything the workspace shows is synthetic
// fixture data. Removing a record revokes that sign-in on the next deploy.
export const PROVISIONED_ACCOUNTS: readonly ProvisionedAccount[] = [
  {
    email: "demo@finai8.com",
    salt: "ZbMqZpwv+QlMFzX/jL3ipw==",
    hash: "h1B6lSdvK2GpzB+6HXosC1y6jCPrf3i2g29S7/oILLs=",
    iterations: 310_000,
  },
];

/** The public password of the synthetic demo sign-in (shown on the card). */
export const DEMO_ACCOUNT_EMAIL = "demo@finai8.com";
export const DEMO_ACCOUNT_PASSWORD = "FinAI-Demo-2026";

// Development-only credential for the Playwright suites. The test web
// server (playwright.config.ts) exports VITE_E2E_ACCOUNT="email:password";
// the dev build registers it with the exact same salted-hash path the
// production accounts use, so the tests exercise the real verification.
// Production builds (import.meta.env.DEV === false) never read it, and a
// production deployment never sets the variable — the credential simply
// does not exist outside a local dev server.
export const devE2eAccountSpec: { email: string; password: string } | null =
  import.meta.env.DEV && typeof import.meta.env.VITE_E2E_ACCOUNT === "string"
    ? parseE2eSpec(import.meta.env.VITE_E2E_ACCOUNT)
    : null;

// Published sign-in for build artifacts whose whole purpose is to be freely
// explorable: the standalone invoice demo (scripts/build-invoice-demo.mjs)
// and the CI-only integration builds. Those are production builds, so the
// dev-only variable above cannot reach them; instead the build scripts set
// VITE_PUBLISHED_DEMO_ACCOUNT="email:password" and the credential is printed
// in the artifact README for anyone opening it. Real deployments (the Vercel
// build in scripts/vercel-build.mjs) never set this variable — on the public
// site the only accepted sign-ins stay the synthetic demo records above.
export const publishedDemoAccountSpec: {
  email: string;
  password: string;
} | null =
  typeof import.meta.env.VITE_PUBLISHED_DEMO_ACCOUNT === "string"
    ? parseE2eSpec(import.meta.env.VITE_PUBLISHED_DEMO_ACCOUNT)
    : null;

function parseE2eSpec(
  spec: string,
): { email: string; password: string } | null {
  const separator = spec.lastIndexOf(":");
  if (separator <= 0) return null;
  const email = spec.slice(0, separator).trim().toLowerCase();
  const password = spec.slice(separator + 1);
  return email.length > 0 && password.length > 0 ? { email, password } : null;
}
