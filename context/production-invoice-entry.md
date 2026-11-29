# Production invoice entry — 29 November 2026 (Asia/Dhaka)

Base: merged main `5cebc45` (PR #11). Branch `feat/production-invoice-entry`, working tree clean at task start.

Founder direction: the hosted invoice section is no longer a demo. On session deployments (`VITE_AUTH_MODE=session`, the Vercel build) the public `/demo/payables/*` deep links — including the shared `https://www.finai8.com/demo/payables/invoices` entry — must open the real company invoice workflow backed by the authoritative backend, with production naming, no UI redesign, and no new API/schema/dependency. The browser-only labelled sample stays available only where it already ships (the standalone invoice-demo artifact and plain local dev).

## Implemented

- `frontend/src/app/router.tsx`: a compile-time session discriminator (`import.meta.env.VITE_AUTH_MODE === "session"`, foldable at build time — not the shared runtime helper) gives the five `/demo/payables/*` routes a `ProductionPayablesRedirect` that maps the deep link onto the existing authenticated `/workspace/payables/*` route, preserving the subpath, the real-company `entityId` query and the hash. `/invoices` and `/invoice-approvals` target the production entry on session deployments and the sample entry otherwise. Because the sample `lazy()` declaration is itself conditional, the session bundle drops the `DevelopmentPayables` chunk entirely: a session-mode `vite build` emits no `DevelopmentPayables-*.js` chunk and no `"Sample data stays in this browser"` marker anywhere in `dist/`, while the demo-mode build still emits it.
- `frontend/src/app/navigation.ts`: the dashboard "Supplier invoices" entry links to `/workspace/payables/invoices` on session deployments; the sample entry otherwise.
- `frontend/scripts/smoke-hosted.mjs`: `checkDemoSampleRoute` is now the `invoice-entry` check — the compatibility route must serve the 200 HTML app shell and the served assets must NOT carry the browser-only sample-store marker (a hosted build that ships the sample store now FAILs). `SMOKE_SAMPLE_MARKER` remains the documented override.
- `frontend/tests/payables-ui.spec.ts`: a new session-mode regression proves `/demo/payables/invoices`, `/invoices` and `/invoice-approvals` land on `/workspace/payables/invoices`, a deep link preserves subpath and `entityId`, and the sample notice does not render.
- Documents updated: root `README.md` entry table, `backend/PAYABLES.md` opening section, `frontend/README.md` runtime boundaries, `docs/repository-guide.md` (router/navigation/smoke rows, latest-report links, this file's catalog entry), `context/README.md` latest-verification link.

No UI component, API payload, schema, migration, dependency, backend source or runtime configuration was changed. `/workspace/payables/*`, its `SessionGate`/`WorkspaceContext` authority, the session/CSRF/scanner/export journeys and the standalone sample bundle are untouched.

## Fresh verification (frontend/, Node 24.19/24.22, npm ci frozen installs)

| Command | Result | Checks | Notes |
| --- | --- | --- | --- |
| `npm run typecheck` | PASS | — | tsc -b + NodeNext server project (backend deps installed) |
| `npm run lint` | PASS | — | |
| `npm run build` | PASS | — | tsc -b && vite build (default demo build) |
| Session-mode `npx vite build` | PASS | — | no `DevelopmentPayables` chunk, no sample marker in `dist/` |
| `npm run build:invoice-demo` | PASS | — | sample chunk + marker present in the standalone artifact |
| `npm run test:payables` | PASS | 28 | 27 prior controlled-UI cases + the new production-entry regression |
| `npm run test` | PASS | 79 | default demo-mode suite: marketing sidebar/sample entry, sign-in, workflows unchanged |
| `npm run test:invoice-demo` | PASS | 18 | standalone sample artifact, published sign-in, full sample workflow |
| `npm run test:workspace` | PASS | 18 | session-mode workspace suites |
| `npm run test:payables-transport` | PASS | 12 | real HTTP/session/PDF/CSRF transport checks |
| `npm run test:repository` | PASS | 18 | catalog/import guardrails |
| `npm run test:smoke-hosted` | PASS | 15 | smoke script pure logic |

**188 automated checks pass, 0 fail, 0 skipped** in this scope. Not run here and unchanged-identical on clean main (verified by stash/re-run): `test:workspace:production` (2), `test:vercel`, `test:session`'s HTTPS production spec — each requires the documented Prisma native query-engine environment/real PostgreSQL runtime; the same failures occur on unmodified main, so they are environment gates, not regressions of this change. `test:payables:integration` (real local PostgreSQL) was not attempted in this sandbox.

## Live hosted probe (read-only, before merge/deploy)

`SMOKE_BASE_URL=https://www.finai8.com npm run smoke:hosted` (read-only): workspace-unauthenticated PASS; health PASS (SPA shell); security headers 4 missing on document and API (csp/xcto/referrer/frame — pre-existing hardening gap); sign-in checks SKIP without credentials. Two FAILs document the **current live state, not this branch**:

1. `invoice-entry` — the live deployment still serves the browser-only sample store; expected until this branch is merged and redeployed.
2. `api-unauthenticated-401` — **every live `/api/*` and `/auth/*` invocation returns 500 `FUNCTION_INVOCATION_FAILED`**, including `/api/chat/models`, which requires no database and runs before private backend initialization. The deployed Vercel function is crashing at invocation level, so the live backend is down for all sessions and the sign-in service cannot answer; until the function is repaired, even valid provisioned/paid credentials cannot log in through the API. Follow `frontend/docs/vercel.md` (Vercel project Root Directory must match the committed root-layout override; `.finai-server` tracing, 250 MiB function budget, `DATABASE_URL`, `FINAI_PUBLIC_ORIGIN=https://www.finai8.com`, applied migrations) and inspect the Vercel deployment logs; `/api/chat/models` answering 200 is the no-database canary. No Vercel account, environment variable or deployment was accessed/changed from this workspace.

## Delivery limits

Source, tests and docs are committed on `feat/production-invoice-entry` for review. Merging and redeploying remains an operator step; the hosted production entry and the repaired API function must then be re-verified with the real credentials, and the authenticated smoke checks (`SMOKE_EMAIL/SMOKE_PASSWORD/SMOKE_ORGANISATION_ID`) plus a sign-in round-trip on the deployed origin are the release gate. Local results do not certify hosted availability, scanner/provider health, or absence of undiscovered defects.
