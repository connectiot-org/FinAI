# Security review — production hardening run (2026-12-14)

Scope: identity/credential exposure, authentication boundaries, scanner
fail-closed behavior, security headers, dependency surface, secrets hygiene,
rate limiting, AI-assistant authorization boundaries.

## 1. Credential exposure (F01) — RESOLVED

- The owner's real email + PBKDF2 verifier no longer ships to the browser
  (see FINDINGS F01). The only credential record in public assets is the
  clearly synthetic demo sign-in whose password is intentionally printed on
  the log-in card (the workspace it opens is synthetic fixture data).
- Automated guard: the Vercel build fails if a denylisted real address, any
  unexpected @finai8.com account address ships, or the demo sign-in is
  missing (`bundle-credential-guard.mjs`, 6 unit tests, wired into
  `build:vercel` and `test:repository`).
- Secrets scan: no tokens/keys anywhere in the working tree or git history
  (`git grep` over all revisions). `.env` files are gitignored and absent.

## 2. Authentication boundaries (F02) — verified

- Session mode (the Vercel deployment): backend argon2id sessions, exact
  origin/CSRF checks, rate-limited login, paid-access gates; server-derived
  identity and per-operation permission checks on every route (proven by
  403/409/422 negative paths in the API journey and integration suites).
- Default build: browser sign-in opens only the synthetic demo workspace;
  workspace routes are guarded; the guard defers to the backend session on
  session-mode deployments.
- Lockout ledger, fixed-time compares and identical error replies prevent
  account enumeration on the demo entry.

## 3. Document scanning (F04) — strict fail-closed framing

Unterminated/partial/malformed clamd replies, stale signatures, unavailable
scanner, oversize replies and absolute timeouts all quarantine; a document
can only be marked clean by a correctly NUL-terminated `stream: OK` from a
fresh-signature engine.

## 4. Security headers (F07) — set in both Vercel configs

CSP (`default-src 'self'`, only Google Identity/Forms origins allow-listed,
`object-src 'none'`, `frame-ancestors 'none'`), nosniff, referrer policy,
Permissions-Policy, HSTS, X-Frame-Options DENY. Hosted verification after
redeploy is an operator step.

## 5. Dependencies

`npm audit` clean in both workspaces (prod + dev) after the effect,
minimatch, cross-spawn and typescript-eslint pins (PRs #13–#15).

## 6. Rate limiting (F05)

Per-identity and per-instance limits, request/output caps, provider
timeouts, budgets and model eligibility are implemented and tested for the
public chat. Deployment-wide limiting across warm instances needs
infrastructure (Vercel WAF/rate limiting or a shared store) — operator
activation requirement, documented in DEPLOYMENT_CHECKLIST.md.

## 7. AI assistant boundaries (reviewed, no change needed)

The assistant is grounded on server-side facts; financial mutations require
explicit human confirmation with fresh server-side validation; the suites
(`assistant` 20/20, `assistant:production` 1/1, integration journey)
exercise rejected proposals, stale confirmations, ambiguous retries and
grounded-answer invariants. No unauthorized mutation or cross-organisation
disclosure paths were found in the reviewed code; a finite test set does not
prove complete AI safety.

## 8. Open items requiring owner decisions

1. **Rotate the exposed owner credential** (F01) and treat the public
   verifier published between 17 Nov and this fix as brute-forceable.
2. MFA for privileged accounts — product decision; not implemented.
3. Branch protection + rulesets on GitHub (F08) — currently absent.
4. Deployment-wide public-chat rate limiting (F05).
5. Confirm the info@finai8.com mailbox receives mail (C01).
