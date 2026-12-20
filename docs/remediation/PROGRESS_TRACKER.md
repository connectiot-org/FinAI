# DDR Remediation — Progress Tracker

Branch: `fix/ddr-2026-12-remediation` (from `main` @ 9e11819).
Baseline before any change (verified locally, Node 24.23.0 / npm 11.21.0,
PostgreSQL 16 via portable server):

- backend `npm ci` OK, `typecheck` OK, `lint` OK, `build` OK, tests **94/94 pass**
- frontend `npm ci` OK, `typecheck` OK, `build` OK, `lint` **FAILS** (unused
  `readFileSync`, F-02)
- PR #20 head `npm ci` **FAILS** (vite 7.3.7 / semver 6.3.1 lockfile, F-01)

| # | Finding | Status | Work items | Verified by |
|---|---------|--------|-----------|------------|
| F-01 | Lockfile divergence | In progress | Regenerate `frontend/package-lock.json` for Vite 7.3.8 + semver 6.3.2 | Clean-checkout `npm ci`, `npm ls`, audit, build |
| F-02 | main lint red | In progress | Remove unused import in `vercel-build.mjs` | `npm run lint` |
| F-03 | Unprotected main | Owner action | CODEOWNERS added; ruleset steps documented | GitHub settings evidence |
| F-04 | Scanner not provisioned | Owner action (code correct) | None (fail-closed verified) | `payables-scanner.test.ts` |
| F-05 | Hosted readiness unproven | Owner action | Smoke suite commands documented | Hosted smoke report |
| F-06 | Product truth | In progress | Capability labels, AP preview view, badge UI | Browser tests |
| F-07 | AI experience confusion | In progress | Copy changes only | Browser test |
| F-08 | Finance scope breadth | Deferred (labels carry scope) | None | — |
| F-09 | No RLS | Deferred with design | `RLS_DESIGN.md` | — |
| F-10 | No MFA | In progress | TOTP backend + UI + tests | Unit + browser tests |
| F-11 | Per-instance rate limit | Owner action | Documented WAF/shared-store options | — |
| F-12 | Privacy/ops evidence | Owner action (outline drafted) | `PRIVACY_RETENTION_OUTLINE.md` | Counsel review |
| F-13 | One-business-day SLA | In progress | Copy change | Browser test |
| F-14 | Dual Vercel config | In progress | Drift guard test + canonical doc | Repository test |
| F-15 | Credential rotation | Owner action (code fixed) | Steps documented | Rotation records |

## Phase log

### Phase 1 — Release reliability
- [x] Baseline reproduced (see above)
- [ ] Dependency pins + lockfile regenerated
- [ ] Lint fix
- [ ] CI database-cleanup steps made conditional
- [ ] Clean checkout verification
