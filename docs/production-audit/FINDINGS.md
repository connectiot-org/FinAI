# Findings register — production hardening run (2026-12-14)

Legend: CONFIRMED / FIXED / NOT_REPRODUCED / CONFIGURATION_BLOCKER / DEFERRED_BY_SCOPE / REQUIRES_OWNER_APPROVAL.

| ID | Severity | Status | Summary |
| --- | --- | --- | --- |
| F01 | HIGH | **CONFIRMED → FIXED** | Real account verifier shipped to the browser |
| F02 | HIGH | CONFIRMED (already correct) | Demo/production auth boundary |
| F03 | MEDIUM | **CONFIRMED → FIXED** | Login journey consistency for paying customers |
| F04 | HIGH | **CONFIRMED → FIXED** | Scanner accepted unterminated clamd replies |
| F05 | MEDIUM | CONFIGURATION_BLOCKER | Public-chat rate limits are instance-local |
| F06 | HIGH | CONFIGURATION_BLOCKER | Live deployment stale/unconfigured (500s) |
| F07 | MEDIUM | **FIXED (config)** | No security headers in checked-in configs |
| F08 | MEDIUM | REQUIRES_OWNER_APPROVAL | No branch protection / rulesets on the repo |
| C01 | MEDIUM | **CONFIRMED → FIXED** | No official contact experience |
| C02 | LOW | **FIXED** | Unverifiable "one business day" response promise |
| C03 | LOW | **CONFIRMED → FIXED** | Static 404 page used non-official support address |

---

## F01 — real account verifier in browser-delivered code (HIGH, CONFIRMED → FIXED)

- **Source:** `frontend/src/lib/provisioned-credentials.ts:33` — the company
  owner's real personal address (`tariksahon@gmail.com`) with a salted PBKDF2
  verifier shipped in every public bundle since 17 November 2026.
- **Evidence:** the file on the baseline commit; `grep -rn tariksahon` also
  matches `context/provisioned-login.md` and `context/progress.md` (history
  and docs — see "Remaining limitations").
- **Expected:** browser-delivered code carries no real account credential
  material; production customer authentication uses the backend identity
  architecture.
- **Observed:** the public site verified the owner's password in the browser
  against a published verifier (offline brute-forceable; the real address
  itself public), then opened the *synthetic* demo workspace.
- **Root cause:** the founder-directed Rillet-style login was implemented with
  client-side verification instead of the existing backend sessions.
- **Correction (this run):** the real record is removed; the file now holds
  one clearly synthetic demo account (`demo@finai8.com`, public password shown
  on the log-in card). The card is relabelled "Open the demo workspace.",
  paying customers are directed to the backend-authenticated
  `/workspace/overview` entry (F03), and the PBKDF2 + lockout machinery is
  preserved for the synthetic demo.
- **Regression guard:** `frontend/scripts/bundle-credential-guard.mjs` — the
  Vercel build now FAILS if any denylisted real address, or any unexpected
  @finai8.com account address, appears in the shipped assets, or if the
  synthetic demo sign-in is missing. Six unit tests
  (`scripts/bundle-credential-guard.test.mjs`) prove each failure mode; the
  guard also runs on every `build:vercel`.
- **Remaining limitations / owner actions:**
  1. **Rotate the exposed credential now.** The PBKDF2 verifier for the
     owner's Gmail address was public since 17 November 2026; if that password
     is reused anywhere, change it there.
  2. Git history still contains the old file (rewriting history is not
     authorized; do not rewrite without an explicit decision — the verifier is
     one-way salted PBKDF2, so exposure is bounded by offline brute force).
  3. If a future team account is needed, use the backend session
     architecture (argon2id server sessions), never this file.

## F02 — demo/production authentication boundary (HIGH, verified correct)

- **Sources:** `RequireWorkspaceSession.tsx`, `SessionGate.tsx`,
  `workspace-session.ts`, `session.ts`, router, `backend/src/auth.ts`,
  `backend/src/customer-access.ts`.
- **Verification:** workspace routes are gated; the session-mode build
  defers to the live backend `/auth` session; every backend operation
  enforces server-derived identity, organisation/entity permissions,
  separation of duties and CSRF (proven this run: payables integration 9/9
  incl. submitter-cannot-approve 403, optimistic-lock 409, cross-entity
  isolation; journey:payables 20/20). Browser-local sign-in opens only the
  synthetic demo workspace (fixtures), never real data.
- **Status:** the previously reviewed risks are already closed on main; no
  change needed. MFA remains a product decision (documented in
  SECURITY_REVIEW.md as REQUIRES_OWNER_APPROVAL).

## F03 — login journey consistency (MEDIUM, CONFIRMED → FIXED)

- **Observed:** the /login card claimed "Sign in to your workspace." while it
  actually opened the synthetic demo; paying customers had no pointer to the
  authoritative backend entry.
- **Correction:** card relabelled to the honest demo wording with the public
  demo credential printed; a "Paying customer? … workspace entry" link now
  points to `/workspace/overview` (the backend session sign-in). Marketing
  link audit extended for the sanctioned mailto + workspace-entry additions.
- **Regression:** `tests/marketing.spec.ts` login cases + link-audit case.

## F04 — scanner protocol framing (HIGH, CONFIRMED → FIXED)

- **Source:** `backend/src/payables/scanner.ts` `command()` —
  `socket.on("end", () => finish())` resolved the reply even when the
  connection ended WITHOUT the NUL record terminator.
- **Expected:** a truncated/interrupted/malformed reply must never authorize
  a clean verdict (fail-closed, per ClamAV INSTREAM framing).
- **Observed (reproduced with a controlled local clamd fixture):** a reply
  `"stream: OK"` sent WITHOUT the trailing NUL was accepted as a clean scan.
- **Correction:** `end` without a NUL terminator now rejects with a protocol
  error (quarantined).
- **Regression:** `backend/test/payables-scanner.test.ts` — new case covering
  unterminated verdict, partial reply, unterminated VERSION, and recovery
  scan; passes on the fix and would fail on the old code.
- **Also verified:** stale signatures, unavailable scanner, oversized reply,
  absolute deadline, concurrency-slot release (existing cases, still green).

## F05 — public-chat deployment-wide rate limits (MEDIUM, CONFIGURATION_BLOCKER)

- **Source:** `frontend/server/public-chat.ts` — per-instance token buckets
  and concurrency accounting.
- **Analysis:** per-identity limits, request/output caps, provider timeouts,
  budgets and model eligibility are all implemented and tested
  (`test:public-chat` 22/22). What process-local counters cannot give is a
  deployment-wide limit across warm instances — that requires shared
  infrastructure (e.g. Vercel WAF/attack challenge or a Redis token bucket).
- **Status:** CONFIGURATION_BLOCKER — recorded in DEPLOYMENT_CHECKLIST.md as
  an operator activation requirement; no code change was made because
  inventing an unconfigured shared store would add a failure mode, not
  protection.

## F06 — production runtime verification (HIGH, CONFIGURATION_BLOCKER)

- Live site (read-only probes): `/` → 200; `/auth/session` and
  `/api/chat/models` → 500 `FUNCTION_INVOCATION_FAILED` (platform-level
  crash). The live deployment predates current main and/or misses
  `DATABASE_URL`/`FINAI_PUBLIC_ORIGIN`/`OPENROUTER_API_KEY`.
- Code-side proof: `test:vercel` boots the exact embedded serverless handler
  with the packaged backend and passes 6/6 (login, session, CSRF, caps,
  background work, warm-instance replacement). The loopback runtime fix
  from `bb45258` is intact.
- Remediation: `docs/PRODUCTION_API_OUTAGE_RUNBOOK.md` (redeploy + env vars
  + hosted smoke). No agent-side hosting access exists (Vercel connection
  reports no teams).

## F07 — security headers (MEDIUM, FIXED in config)

- **Observed:** neither `vercel.json` nor `frontend/vercel.json` contained
  security-header rules.
- **Correction:** both files now set, for all routes: CSP (self-only by
  default; Google Identity script/connect, Google Forms frame-src, blob:
  PDF previews; `object-src 'none'`; `frame-ancestors 'none'`), nosniff,
  strict-origin-when-cross-origin referrer, minimal Permissions-Policy,
  HSTS and X-Frame-Options DENY.
- **Verification:** the CSP allows exactly the external origins the source
  uses (`accounts.google.com/gsi/client`, the Google Forms embed, blob:
  object URLs) — grep-verified against the app's external-resource usage.
  Hosted header verification after deploy is an operator step
  (DEPLOYMENT_CHECKLIST.md); the configs are JSON-valid and the app builds.

## F08 — repository release controls (MEDIUM, REQUIRES_OWNER_APPROVAL)

- **Observed via API:** repository is public; zero rulesets; `main` has no
  branch protection (404). Required reviews, required CI checks and
  restricted force-pushes are therefore NOT enforced.
- **Recommendation (needs owner action, not authorized here):** protect
  `main` with required PR reviews + the 8 existing CI checks, restrict
  force pushes, enable secret scanning / push protection and dependency
  alerts.

## C01 — official contact experience (MEDIUM, CONFIRMED → FIXED)

- **Observed:** no `mailto:` link or official address anywhere in the
  frontend source.
- **Correction:** `frontend/src/features/marketing/contact.ts` centralizes
  the single official address (`info@finai8.com`); an accessible reusable
  `ContactLink` (mailto + copy action with honest feedback) surfaces it on
  the homepage final CTA, marketing footer, mobile navigation, About,
  Request-a-demo (always-visible fallback beside the third-party form),
  log-in help area and the static 404 page.
- **Regression:** `tests/marketing.spec.ts` "official contact address is
  reachable and copyable across the public surfaces" (mailto hrefs, copy
  feedback, mobile, no fake phone numbers).
- **Owner action:** verify the mailbox actually receives mail (no test
  message was sent — sending one unsolicited is out of scope).

## C02 — unverifiable response-time promise (LOW, FIXED)

"Request a demo" promised "We respond within one business day." with no
operational evidence; replaced with the honest "Every request is read by our
team." Retain-able only if the owner confirms the SLA.

## C03 — 404 page address (LOW, FIXED)

`public/404.html` listed `support@finai8.com` (not a verified address);
now uses the official `info@finai8.com`.
