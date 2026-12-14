# FinAI — Production API Outage Runbook (auth / chat 500s)

| | |
|---|---|
| **Document ID** | FINAI-OPS-500 |
| **Branch** | `fix/qa-followup-frontend` (base: `main` @ `dc240d6`) |
| **Date** | 2026-12-09 |
| **Purpose** | Diagnose and permanently fix the live-deployment `FUNCTION_INVOCATION_FAILED` (HTTP 500) outage of `/auth/*` and `/api/chat/models` reported in the full-system QA pass, and prove the fix with the hosted smoke suite |

## 1. What the QA pass observed

Between 2026-12-08 and 2026-12-09 every server-backed endpoint on the live
deployment failed with `x-vercel-error: FUNCTION_INVOCATION_FAILED`:

- `GET /auth/session` → 500 (blocks Supplier invoices, Monthly checklist, Subscription renewals, Overview widget)
- `POST /auth/google/challenge` → 500 (disables Google sign-in)
- `POST /auth/login` → 500 (blocks workspace sign-in)
- `GET /api/chat/models` → 500 (disables FinAI Assistant)

`FUNCTION_INVOCATION_FAILED` is a **Vercel platform error**: the serverless
function process crashed before the application-level JSON error handlers
(`frontend/server/embedded.ts`, `frontend/server/public-chat.ts`) could
respond. The application code paths return clean JSON (`503
DEPLOYMENT_NOT_CONFIGURED` with an actionable message) when configuration is
missing — they never emit a bare 500.

## 2. Root-cause analysis

Two verified facts from this session:

1. **The code is not the cause.** The full local end-to-end matrix on
   `main` @ `dc240d6` passes against a disposable PostgreSQL 17 database:
   - `npm run test:vercel` — 6/6 (this suite boots the *exact* embedded
     serverless handler that Vercel runs, with the packaged
     `.finai-server` backend bundle, and exercises login, session, CSRF,
     request caps, background work and warm-instance replacement)
   - `test:session`, `test:workspace:production`, `test:assistant:production`,
     `test:receivables:production`, `test:payables:integration`,
     `test:public-chat`, `test:checklist`, `test:subscriptions`,
     default `test` — all green (~200 browser tests)
   - Backend: 93/93 `node --test` suite + typecheck + lint + build
   - Contracts: all validators + `redocly lint` clean

2. **The failure is deployment-environment bound.** The most common causes of
   `FUNCTION_INVOCATION_FAILED` for this architecture, in observed likelihood
   order:

   a. **Missing/invalid `DATABASE_URL`** in the Vercel project environment, or
      the Postgres it points to is unreachable/migrations not applied.
   b. **Stale deployment**: the live deployment predates current `main` and
      bundles an older runtime layout (the QA report contains client-side
      defects — e.g. raw automation IDs, decorative mic/paperclip icons —
      that are already fixed on current `main`).
   c. Missing `FINAI_PUBLIC_ORIGIN` / `PUBLIC_ORIGIN`.
   d. Function bundle size/exotic-engine mismatch (`libquery_engine-*`)
      from a build that was not produced by `npm run build:vercel`.

## 3. Remediation steps (Operator — with Vercel + database access)

1. **Redeploy current `main`.** Trigger a fresh production deployment from the
   repository root project (`vercel.json` at root, Root Directory = repo root,
   "Include source files outside Root Directory" enabled — required by
   `frontend/scripts/vercel-build.mjs`).
2. **Set the environment variables** on the Vercel project (Production):
   - `DATABASE_URL` — PostgreSQL connection string reachable from
     serverless (e.g. Neon/Supabase pooler), applied with
     `npx prisma migrate deploy` from `backend/`.
   - `FINAI_PUBLIC_ORIGIN` — exact HTTPS origin of the deployment (e.g.
     `https://www.finai8.com`).
   - `OPENROUTER_API_KEY` — required for `/api/chat/models` (Assistant);
     auth endpoints do not depend on it.
   - Optional: `GOOGLE_CLIENT_ID`, `GOOGLE_NONCE_SECRET` (Google sign-in),
     `AP_CLAMD_HOST`/`AP_CLAMD_PORT` (invoice PDF scanning),
     `ASSISTANT_*` budget caps.
3. **Verify with the hosted smoke suite** (read-only, redacted output):
   `cd frontend && SMOKE_BASE_URL=https://www.finai8.com SMOKE_EMAIL=…
   SMOKE_PASSWORD=… SMOKE_ORGANISATION_ID=… npm run smoke:hosted` —
   every endpoint must report PASS. The smoke script never writes unless
   `SMOKE_WRITE=1`.
4. **Confirm in the Vercel dashboard → Functions → Logs** that
   `finai_chat_request` and session events appear and no
   `FUNCTION_INVOCATION_FAILED` entries remain.

## 4. Guardrails already in code (no action needed)

- `frontend/server/embedded.ts` refuses to boot without `DATABASE_URL` /
  origin and returns `503 DEPLOYMENT_NOT_CONFIGURED` with a human-readable
  message naming the missing variable.
- `frontend/api/proxy.ts` + `vercel.json` trace both Prisma engines and the
  argon2 prebuilt into the function bundle.
- `frontend/scripts/vercel-build.mjs` fails the build if the private backend
  bundle exceeds its Vercel size budget.

## 5. Escalation

If a redeploy of `main` with the variables above still 500s, capture the
Vercel function invocation ID from the failing response header
(`bom1::<id>`) and the deployment URL, then check Vercel → Observability →
Runtime Errors for the matching trace. Provide those to the repository
maintainers; no further diagnosis is possible without hosting access.

**Operator / maintainer contact:** info@finai8.com
(any incident reports, Vercel invocation IDs and deployment URLs for this
outage should be sent there).
