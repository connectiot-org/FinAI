# DDR Remediation — Implementation Plan (December 2026)

This document records the implementation plan derived from the 19 December 2026
Technical Due-Diligence Report (DDR) and tracks the status of every finding
against the actual repository. It was produced by an implementation pass on the
`fix/ddr-2026-12-remediation` branch.

Severity convention follows the DDR: P0 stop-the-line, P1 release/operations
blocker, P2 material gap, P3 improvement.

Legend for "Status":

- **Confirmed** — reproduced against the current code/CI state.
- **Already fixed** — the current code no longer has the issue.
- **Partially fixed** — a real fix exists but a residue or an owner action remains.
- **Owner action** — cannot be completed from the repository; requires
  GitHub/Vercel/DNS/legal/production credentials or a human decision.
- **Deferred** — deliberately scheduled by the DDR's own remediation sequence.

## 1. Findings register and plan

### F-01 (P1) Frontend manifest and lockfile diverged on PR #20 — FIXED ON THIS BRANCH

Reproduced: `npm ci` on the PR head fails with
`Invalid: lock file's vite@7.3.7 does not satisfy vite@7.3.8` and
`semver@6.3.1 does not satisfy semver@6.3.2`.

**Plan**: carry the intended security pins (Vite `^7.3.8`, Babel toolchain
`semver` `6.3.2` via overrides) on this branch and regenerate
`frontend/package-lock.json` with the repository toolchain (Node 24 / npm 11).
Commit `package.json` and the lockfile together. Verify with a clean-checkout
`npm ci`, `npm ls vite semver`, `npm audit`, lint, typecheck, build and tests.

**Done when**: clean checkout installs; `npm ls vite` shows 7.3.8; audit clean;
CI/Vercel-style install steps pass.

### F-02 (P1) main branch lint gate red (unused `readFileSync`) — FIXED ON THIS BRANCH

`frontend/scripts/vercel-build.mjs` line 11 imports `readFileSync` but never
uses it; `npm run lint` fails on `main`.

**Plan**: remove exactly that import (same fix as PR #20). No unrelated
refactors.

**Done when**: `npm run lint` passes from a clean install.

### F-03 (P1) No enforced protected-main release gate — CONFIRMED — OWNER ACTION

`main` is not protected (verified via the GitHub API: `protected: false`).

**Plan**: repository code cannot enable branch protection. This document lists
the exact owner steps in `docs/remediation/OWNER_ACTIONS.md`. A CODEOWNERS file
*can* be added from the branch, and is included.

**Done when**: owner enables the ruleset; direct pushes rejected; required
checks configured.

### F-04 (P1) Hosted invoice scanner not provisioned — CONFIRMED (design is correct)

`AP_CLAMD_HOST` is optional and empty by default; the scanner fails closed
(independently re-tested: `payables-scanner.test.ts` passes on this machine).
This is an infrastructure activation blocker, not a code defect.

**Plan**: keep fail-closed behaviour untouched. Document the provisioning and
acceptance-test procedure (already in `backend/RELEASE.md`; cross-linked from
the owner-actions document). No code change.

### F-05 (P1) Live deployment readiness not re-proven — OWNER ACTION

The production alias points at the 14 December deployment; the 19 December
preview failed at `npm ci` (F-01). A hosted smoke suite exists
(`frontend/scripts/smoke-hosted.mjs`) but must be executed against the real
host with a test tenant.

**Plan**: after this branch merges and deploys, the owner runs the smoke
suite against the production hostname. Exact commands are recorded in
`docs/remediation/OWNER_ACTIONS.md`.

### F-06 (P2) Marketing taxonomy exceeds evidence for live capability — FIXED ON THIS BRANCH

Verified: `frontend/src/features/marketing/content.ts` maps
`accounts-payable` to the generic `ledger` preview; no capability labels exist
anywhere on product pages.

**Plan** (product-truth pass on this branch):

1. Add a `capability` label to every product entry: `DEMO`, `SIMULATED`,
   `PILOT`, or `ROADMAP`, with a one-line `capabilityNote` explaining what is
   real (server-backed, provisioned workspaces) versus local/synthetic.
2. Render the label as a visible badge on every product page hero and inside
   the preview window chrome.
3. Add a new `payables` preview view so the AP product page demonstrates the
   supplier-invoice review/approval journey (Inbox → Review → Approved) using
   the demo bills/vendors fixtures, instead of the generic ledger table.
4. Keep honest copy that already exists (bank "fixture", "explicitly
   simulated", "UI permissions, not a security boundary").

**Done when**: every product page shows its capability status; AP page opens
the AP journey; browser tests assert both.

### F-07 (P2) Public and authenticated AI experiences easy to confuse — COPY FIXED (code boundary was already correct)

`frontend/server/public-chat.ts` correctly forbids book access; the
authenticated Assistant is permission-gated with confirmation. Marketing copy
still says "FinAI Assistant, live" on the demo-request page.

**Plan**: rename the demo expectation to "FinAI Assistant walkthrough" and
state that demo answers are deterministic local records; keep the code
boundary untouched.

### F-08 (P2) Finance scope too narrow for broad ERP/GAAP positioning — CONFIRMED

Backend AP is GBP-only with NONE/STANDARD-20% tax; no payments, no external
posting, free-text account codes.

**Plan**: no scope expansion in this pass (the DDR explicitly warns against
feature sprawl before the pilot proves one workflow). The product-truth labels
from F-06 carry the honest scope to the public site; deeper accounting
capabilities remain on the DDR roadmap. The AP product page copy is tightened
to describe the controlled intake→review→approval→export pilot.

### F-09 (P2) No PostgreSQL RLS — CONFIRMED — DEFERRED WITH DESIGN

No `CREATE POLICY` exists in any migration. Application predicates are the
current (and well-tested) boundary.

**Plan**: RLS requires a dedicated non-superuser runtime role and
transaction-local tenant context on every connection — a deployment-affecting
architecture change the DDR itself sequences *after* the pilot. Shipping
policies that are silently bypassed by the table-owner connection would be
fake security, so this pass documents the design and migration path in
`docs/remediation/RLS_DESIGN.md` instead of half-enabling it.

### F-10 (P2) No MFA for privileged authentication — IMPLEMENTED AND TESTED (this branch)

Verified: `backend/src/auth.ts` implements Argon2id + CSRF + rate limits; no
MFA anywhere.

**Plan**: implement standards-based TOTP MFA (RFC 6238, SHA-1, 30s step,
±1 window, 6 digits) with no new npm dependencies:

- New migration adds `Account.mfaSecret`, `Account.mfaEnabledAt`,
  `Account.mfaRecoveryHashes` and a single-use `MfaChallenge` table.
- Password/Google login on an MFA-enabled account no longer issues a session
  directly; it returns `{ mfaRequired: true, challengeToken }` and the client
  completes `/auth/login/mfa` with a 6-digit code or a one-time recovery code.
- Enrollment (`/auth/mfa/enroll`, `/auth/mfa/enable`, `/auth/mfa/disable`)
  is session-gated; disable requires the account password again.
- All MFA endpoints are rate-limited; challenge tokens are stored hashed and
  single-use with a short expiry.
- Frontend: `SessionGate` gains the challenge step; the workspace
  Administration area gains enrollment (secret + otpauth URI, confirmation
  code, recovery codes shown once).
- Unit tests: RFC 6238 test vectors, login challenge flow (success, wrong
  code, expired, replayed, recovery single-use, rate limit), enrollment
  lifecycle; browser test for the challenge UI.

**Done when**: an MFA-enabled account cannot get a session without a valid
code; recovery codes work exactly once; tests prove it.

### F-11 (P2) Public-chat throttling is per-instance — CONFIRMED — OWNER ACTION

`public-chat.ts` keeps per-instance in-memory buckets; a deployment-wide cap
needs Vercel WAF/rate limiting or a shared store.

**Plan**: document the exact control (Vercel WAF rule or shared token bucket)
in `docs/remediation/OWNER_ACTIONS.md`. The in-memory limiter remains as a
per-instance backstop; nothing is weakened.

### F-12 (P2) Privacy/backup/monitoring/mailbox evidence incomplete — CONFIRMED — OWNER ACTION (docs drafted)

**Plan**: the repository gains `docs/remediation/PRIVACY_RETENTION_OUTLINE.md`
mapping exactly what must be published (privacy notice, terms, DPA,
subprocessors, retention schedule) with placeholders for counsel review — not
a live legal claim. Backup/restore/monitoring checks remain owner actions with
the existing runbooks.

### F-13 (P3) Unverified one-business-day SLA in RequestDemo — FIXED ON THIS BRANCH

Verified: "Our team responds within one business day" still in
`RequestDemo.tsx`.

**Plan**: replace the measurable, unverified promise with non-measurable copy
("Our team will follow up to schedule a session"). Form end-to-end delivery
remains an owner action (Google Form ownership/notification).

### F-14 (P3) Two Vercel configs need one canonical path — GUARDED ON THIS BRANCH

`vercel.json` (root) and `frontend/vercel.json` duplicate routes/headers with
different relative paths. Vercel metadata reported framework `nextjs` while the
repo declares `vite`.

**Plan**: add a repository guard test that fails if the two configs drift:
routes, functions and headers must be semantically identical after path
normalisation. Document the canonical project configuration (repo root,
framework `vite`, `build:vercel`). Dashboard reconciliation remains an owner
action.

### F-15 (P1) Historical credential verifier requires rotation — PARTIALLY FIXED — OWNER ACTION

Verified current state: `frontend/src/lib/provisioned-credentials.ts` contains
only the synthetic demo account, and `bundle-credential-guard.mjs` fails the
build on the denylisted real address. Remaining items are explicitly owner
actions recorded in `docs/remediation/OWNER_ACTIONS.md`: rotate the exposed
password wherever reused, review sign-in logs for the exposure window, decide
on history rewrite.

## 2. Execution order on this branch

1. Release reliability (F-01, F-02, CI cleanup step noise). Tests: clean
   install, lint, typecheck, build, backend suite, browser suites.
2. Vercel configuration drift guard (F-14) + CODEOWNERS (part of F-03 that is
   possible from a branch).
3. MFA (F-10) end-to-end with tests.
4. Product truth (F-06, F-07 copy, F-13) with browser tests.
5. Documentation pass (this plan, progress tracker, owner actions, RLS
   design, privacy outline) and README updates.
6. Full regression run; open the pull request (supersedes PR #20).

Nothing on this branch deploys, merges to `main`, or touches production
infrastructure.
