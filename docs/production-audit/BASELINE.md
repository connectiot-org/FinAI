# Production hardening baseline

| | |
|---|---|
| Starting commit | `bb45258ac69c4b6c2740622e26e01df304e3b677` (main, CI 8/8 green) |
| Release branch | `fix/finai-production-hardening` |
| Date | 2026-12-14 |
| Environment | Node 24.23 / npm 11, disposable local PostgreSQL 17.12 @ 127.0.0.1:55432, Playwright chromium |

## Baseline commands executed (fresh on the release branch before changes)

| Command | Result |
| --- | --- |
| `backend: npm ci` | clean install |
| `backend: npm run db:migrate` | 11 migrations, schema up to date |
| `backend: npm run typecheck / lint / build` | all clean |
| `backend: npm test` | **93/93 pass** |
| `backend: npm audit` (prod+dev) | 0 vulnerabilities |
| `backend: journey:payables` | 20/20 PASS |
| `frontend: npm ci` | clean install |
| `frontend: typecheck (both tsconfigs) / lint / build` | all clean |
| `frontend: check:repository` | PASS (393 files) |
| `frontend: npm test` (default browser suite) | **80/80 pass** (after this run's changes) |
| `frontend: test:repository` | 24/24 (18 layout + 6 new credential-guard tests) |
| `frontend: test:vercel` (exact embedded serverless runtime) | 6/6 pass |
| `frontend: test:payables / payables-transport / payables:integration` | 28/28, 12/12, 9/9 |
| `frontend: test:checklist / session / workspace / workspace:production` | 14/14, 2/2, 18/18, 2/2 |
| `frontend: test:receivables / receivables:production / subscriptions` | 5/5, 1/1, 3/3 |
| `frontend: test:assistant / assistant:production / public-chat / invoice-demo` | 20/20, 1/1, 22/22, 18/18 |

Environment caveat (recorded, not a product defect): this sandbox injects
`DATABASE_URL=file:…` into every process; database-backed suites require
`env -u DATABASE_URL -u POSTGRES_PASSWORD`. GitHub CI is unaffected.
