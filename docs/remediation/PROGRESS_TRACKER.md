# DDR Remediation — Progress Tracker

Branch: `fix/ddr-2026-12-remediation` (from `main` @ 9e11819).

## Baseline (before any change, verified locally)

Toolchain: Node 24.23.0 / npm 11.21.0, PostgreSQL 16 (portable local server).

- backend `npm ci` OK, `typecheck` OK, `lint` OK, `build` OK, tests **94/94 pass**
- frontend `npm ci` OK, `typecheck` OK, `build` OK, `lint` **FAILS** (unused
  `readFileSync`, F-02)
- PR #20 head `npm ci` **FAILS** (`lock file's vite@7.3.7 does not satisfy
  vite@7.3.8`; `semver@6.3.1 does not satisfy 6.3.2`, F-01)

## Findings status (final, for this branch)

| # | Finding | Status on this branch | Work delivered |
|---|---------|----------------------|----------------|
| F-01 | Lockfile divergence | **Fixed + verified** | `package.json` pins carried; `frontend/package-lock.json` regenerated (vite 7.3.8, semver 6.3.2); clean-checkout `npm ci` for both apps passes; `npm audit` clean |
| F-02 | main lint red | **Fixed + verified** | Unused import removed; `npm run lint` green from clean install |
| F-03 | Unprotected main | **Code half done; ruleset = owner action** | `.github/CODEOWNERS` committed; exact ruleset steps in `OWNER_ACTIONS.md` §1 |
| F-04 | Scanner not provisioned | **Owner action (code correct)** | Fail-closed behaviour untouched and re-tested (`payables-scanner.test.ts` in the 107-test run); provisioning procedure cross-linked |
| F-05 | Hosted readiness unproven | **Owner action** | Smoke suite commands in `OWNER_ACTIONS.md` §4 |
| F-06 | Product truth | **Fixed + tested** | Capability label + note on every product page and preview window; AP page opens the payables journey; marketing browser tests assert it |
| F-07 | AI experience confusion | **Copy fixed; code boundary was already correct** | "FinAI Assistant walkthrough" with explicit demo/assistant distinction |
| F-08 | Finance scope breadth | **Deferred by design** | Capability labels carry the honest scope; no scope expansion |
| F-09 | No RLS | **Deferred with design** | `RLS_DESIGN.md` documents the migration path and why half-RLS is fake security |
| F-10 | No MFA | **Implemented + tested** | TOTP backend (migration, RFC-compliant verify, replay rejection, recovery codes, rate limits), login challenge for password and Google, `/workspace/security` enrollment UI, 13 unit tests + browser test |
| F-11 | Per-instance public-chat limit | **Owner action** | `OWNER_ACTIONS.md` §6 (Vercel WAF or shared bucket); in-memory limiter kept |
| F-12 | Privacy/ops evidence | **Owner action; outline drafted** | `PRIVACY_RETENTION_OUTLINE.md`; monitoring/backup steps in `OWNER_ACTIONS.md` §8–9 |
| F-13 | One-business-day SLA | **Fixed + tested** | Promise removed; test asserts its absence |
| F-14 | Dual Vercel config | **Guarded + fixed** | `frontend/vercel.json` now pins `npm ci`; drift-guard module + tests run in `test:repository`; dashboard reconciliation documented |
| F-15 | Credential rotation | **Code already fixed; rotation = owner action** | `OWNER_ACTIONS.md` §7 (rotate, review logs, decide on history rewrite) |

## Test evidence (executed on this branch)

| Suite | Command | Result |
|-------|---------|--------|
| Backend unit/integration (incl. MFA) | `npm test` (backend) | **107/107 pass** |
| Clean-checkout install + lint + build | manual clean copy | pass (vite 7.3.8, semver 6.3.2, audit 0 vulns) |
| Repository catalog + guards | `npm run check:repository`, `npm run test:repository` | pass (416 files; 28 tests) |
| Marketing suite (incl. new capability/SLA tests) | `npx playwright test tests/marketing.spec.ts` | **26/26 pass** |
| Workspace production (incl. MFA browser test) | `npm run test:workspace:production` | **3/3 pass** |

Additional CI suites run during the pass are recorded in the pull request
evidence; the container build/restore rehearsal requires Docker and runs in
CI.

## Phase log

### Phase 1 — Release reliability — DONE
- [x] Baseline reproduced
- [x] Dependency pins + lockfile regenerated (commit "Fix release reliability…")
- [x] Lint fix
- [x] CI database-cleanup steps conditional on a created local environment
- [x] Clean-checkout verification

### Phase 2 — Security and access control — DONE
- [x] Vercel config drift guard + `npm ci` pin in `frontend/vercel.json` (F-14)
- [x] CODEOWNERS + OWNER_ACTIONS/RLS_DESIGN/PRIVACY_RETENTION_OUTLINE docs
- [x] TOTP MFA end-to-end (F-10): backend, proxy allowlist, SessionGate
      challenge, `/workspace/security` enrollment, tests

### Phase 3 — Finance workflow integrity — VERIFIED, NO CHANGES
- [x] AP domain/scanner/export suites re-run green; no financial logic touched

### Phase 4 — Product truth — DONE
- [x] Capability labels on all 16 product pages + preview windows
- [x] AP payables preview journey
- [x] SLA copy removed; assistant walkthrough renamed
- [x] Browser tests for all of the above

### Phase 6 — Documentation — DONE
- [x] This tracker, implementation plan statuses, RELEASE.md MFA section,
      PRODUCTION_GAPS/TODO updated to match the implemented system

## Remaining owner actions before a customer pilot

See `docs/remediation/OWNER_ACTIONS.md` — branch protection, hosted smoke,
scanner provisioning, WAF rate limits, credential rotation, legal pack,
monitoring/backups.
