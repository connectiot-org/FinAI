# Test results — production hardening run (2026-12-14)

All numbers below are actual counts from this run on branch
`fix/finai-production-hardening` (baseline `bb45258` + this run's fixes).

## Backend

| Suite / check | Result |
| --- | --- |
| `npm run typecheck` / `lint` / `build` | clean |
| `npm test` (unit matrix) | **94 / 94 pass** (93 baseline + 1 new strict-framing scanner case) |
| `npm audit` (prod + dev) | 0 vulnerabilities |
| `journey:payables` (API acceptance, live local API) | **20 / 20 PASS** — capabilities, supplier lifecycle, invoice registration, upload guard, cleared-document gate, policy publish, review routing, separation of duties (403), optimistic locking (409), reason-required rejections (422), export gate, cross-entity isolation |
| Scanner regression (new) | unterminated "stream: OK" → quarantined; partial reply → quarantined; unterminated VERSION → quarantined; recovery scan → clean |

## Frontend

| Suite / check | Result |
| --- | --- |
| typecheck (browser + server tsconfigs) / lint / build | clean |
| `check:repository` | **PASS — 397 file purposes; 114 modules respect literal-import boundaries** |
| `test:repository` | **24 / 24** (18 catalog/guardrails + 6 new bundle-credential-guard tests: clean bundle passes; previously exposed real account fails; unexpected @finai8.com address fails; missing demo sign-in fails; nested/binary handled; other-domain fixtures ignored) |
| `build:vercel` | packages 129 MiB backend + session-mode assets; **"Production bundle credential guard passed"** |
| Default browser suite (`npm test`) | **80 / 80 pass** (incl. new contact-experience case + updated login cases) |
| `test:vercel` (embedded serverless runtime) | 6 / 6 |
| `test:session` / `test:workspace` / `test:workspace:production` | 2/2, 18/18, 2/2 |
| `test:checklist` (real backend journey, restart, isolation) | 14 / 14 |
| `test:payables` (UI) / `test:payables-transport` / `test:payables:integration` | 28/28, 12/12, 9/9 |
| `test:receivables` / `test:receivables:production` | 5/5, 1/1 |
| `test:subscriptions` | 3 / 3 |
| `test:assistant` / `test:assistant:production` | 20/20, 1/1 |
| `test:public-chat` | 22 / 22 |
| `test:invoice-demo` | 18 / 18 |
| `npm audit` | 0 vulnerabilities |

## Live production (read-only probes, unchanged by this run)

`https://www.finai8.com/` → 200; `/auth/session` and `/api/chat/models` →
500 `FUNCTION_INVOCATION_FAILED` (stale/unconfigured deployment — see
F06/DEPLOYMENT_CHECKLIST; the same code passes the embedded-runtime suite
locally 6/6).

## Skipped / not executed here (with reasons)

- Hosted smoke suite (`smoke:hosted`): requires approved hosted credentials
  and a healthy deployment; the live site is in the 500 state, so it would
  only re-confirm F06.
- Container build/restore rehearsal: executed by CI ("Container build and
  restore rehearsal" check) on the PR.
- Firefox/WebKit engines: the repo's supported matrix is Chromium
  (Playwright uses system Chromium per AGENTS instructions); other engines
  are not installed in this sandbox.
