# Deployment checklist — release candidate `fix/finai-production-hardening`

Agent-verifiable steps are done; operator steps need hosting/database
access. Work through in order.

## 1. Merge gate (agent — done)

- All CI checks on the release branch (the 8 repository checks run on the
  PR); backend 94/94; frontend matrix green (TEST_RESULTS.md); audits clean.

## 2. Pre-deploy (operator)

1. Rotate the exposed owner credential (F01): change the password of the
   exposed Gmail address wherever reused.
2. Decide MFA for privileged accounts (product decision).
3. Database: PostgreSQL reachable from serverless; `npx prisma migrate
   deploy` from `backend/` (11 migrations).

## 3. Deploy (operator — with Vercel access)

1. Redeploy current `main` from the repository-root project (Root Directory
   = repo root, "Include source files outside Root Directory" enabled).
2. Set environment variables on the Vercel project (Production):
   - `DATABASE_URL` (pooled serverless-reachable Postgres)
   - `FINAI_PUBLIC_ORIGIN` (exact HTTPS origin, e.g. `https://www.finai8.com`)
   - `OPENROUTER_API_KEY` (Assistant)
   - optional: `GOOGLE_CLIENT_ID`, `GOOGLE_NONCE_SECRET`,
     `AP_CLAMD_HOST`/`AP_CLAMD_PORT` (invoice PDF scanning)
3. The build prints `Production bundle credential guard passed: no real
   account verifiers shipped.` — if it does not, the deploy fails closed.

## 4. Post-deploy verification (operator)

1. **Headers:** `curl -I https://www.finai8.com/` must show CSP,
   X-Content-Type-Options, Referrer-Policy, Permissions-Policy, HSTS,
   X-Frame-Options (F07). Re-check login, PDF preview and the demo form
   load correctly (CSP regression watch).
2. **Auth/chat health:** `/auth/session` and `/api/chat/models` must return
   200-series (not 500 `FUNCTION_INVOCATION_FAILED`).
3. **Hosted smoke:** `cd frontend && SMOKE_BASE_URL=https://www.finai8.com
   SMOKE_EMAIL=… SMOKE_PASSWORD=… SMOKE_ORGANISATION_ID=… npm run
   smoke:hosted` — every endpoint PASS (read-only unless `SMOKE_WRITE=1`).
4. **Contact:** confirm `info@finai8.com` receives mail (owner test).
5. **Rate limiting (F05):** enable a deployment-wide mechanism for the
   public chat (Vercel WAF / attack challenge / shared bucket).

## 5. Repository hardening (owner — F08)

Protect `main` (required PR reviews + the 8 CI checks, restrict force
pushes); enable secret scanning/push protection and dependency alerts.

## 6. Rollback

If the deployment misbehaves: Vercel → Deployments → previous production
deployment → Promote to Production. The database schema is additive-only
(ordered Prisma migrations); rolling back the application does not require
rolling back migrations. The pre-fix behavior (owner-verifier login card)
returns with the older deployment; the credential guard is build-time only
and does not affect runtime.
