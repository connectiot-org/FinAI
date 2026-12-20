# Owner Actions — Manual Steps the Repository Cannot Perform

These steps require GitHub settings, Vercel account access, DNS, payment
authority or legal review. They are recorded here so a maintainer can execute
them exactly once; the code side of each is already done on this branch.
Each entry cites the DDR finding it closes.

## 1. Protect `main` and require green checks (F-03)

GitHub → Repository → Settings → Branches/Rulesets:

1. Create a ruleset targeting `main`:
   - Require a pull request before merging, with **at least one approval**
     from someone other than the author.
   - Require the release workflow jobs as required status checks
     (`guardrails`, `backend`, `contracts`, `frontend`, `browser-demo`,
     `browser-integration`, `container`, `invoice-journey`).
   - Require branches to be up to date before merging.
   - Dismiss stale approvals on new pushes.
   - Block force pushes and deletions.
2. `.github/CODEOWNERS` is already committed; it activates automatically once
   the ruleset requires reviews.

**Acceptance**: a direct push to `main` is rejected; a PR with a red required
check cannot merge; a PR with green checks and an approval can.

## 2. Close PR #20 in favour of the remediation PR (F-01)

The remediation branch carries the same dependency pins and the same lint fix
plus the regenerated lockfile. After merging the remediation PR, close PR #20
with a comment pointing at the merge commit, then delete the
`chore/remove-footer-github-link` branch.

## 3. Reconcile the Vercel project configuration (F-14)

Vercel dashboard → Project → Settings → Build & Output:

- **Root Directory**: repository root (leave as-is; the root `vercel.json`
  governs).
- **Framework Preset**: Vite (metadata has shown `nextjs`; the repository
  declares `vite` and the configs are drift-guarded).
- **Build Command**: `cd frontend && npm run build:vercel`.
- **Install Command**: `cd frontend && npm ci --no-audit --no-fund`.
- **Output Directory**: `frontend/dist`.

Do not switch the Root Directory to `frontend/` without re-running the full
hosted smoke suite; the two configs are kept equivalent by
`frontend/scripts/vercel-config-consistency.mjs` but the deployment still
needs verification.

## 4. Run the hosted smoke suite after the next deploy (F-05)

After the remediation branch merges and Vercel deploys it:

```
# From the repository root, against the production hostname:
node frontend/scripts/smoke-hosted.mjs https://www.finai8.com
```

Use a dedicated synthetic test tenant; never write production data during the
first check. Record deployment ID, commit SHA and request IDs in the release
evidence.

## 5. Provision the ClamAV scanner endpoint (F-04)

`backend/RELEASE.md` documents the fail-closed contract. Minimum production
shape:

1. Private-network ClamAV (sidecar/VM), not publicly reachable.
2. Signature update monitoring with an alert on stale signatures.
3. Memory/CPU bounds so scans cannot starve the backend.
4. Set `AP_CLAMD_HOST`/`AP_CLAMD_PORT` in the server runtime environment.
5. Acceptance: clean PDF returns a clean verdict; the EICAR test file is
   blocked; missing/stale scanner keeps documents quarantined; encrypted and
   malformed PDFs are rejected; timeout leaves quarantine.

Never use the synthetic fixture override in production.

## 6. Deployment-wide public-chat rate limiting (F-11)

The in-memory limiter in `frontend/server/public-chat.ts` is per instance.
Choose one:

- **Vercel WAF rate-limit rule** on `/api/chat/*` (or the public chat route)
  with per-IP limits and a daily request ceiling; or
- A shared token bucket (Redis/Postgres) with atomic updates, per-IP/per-day
  limits and an emergency kill switch for paid-model traffic.

Keep the zero-priced model eligibility and output/request limits. Load test
across multiple warm instances and confirm a global cap cannot be exceeded.

## 7. Rotate the historically exposed credential (F-15)

The current source only ships the synthetic demo account and the build guard
blocks the old address, but the password verifier remained in public Git
history since 17 November 2026:

1. Rotate the exposed password **wherever it was reused** (the verifier allows
   offline guessing; rotation is the only reliable remediation).
2. Review sign-in logs for the exposure window; revoke active sessions for
   that account.
3. Decide, with approval, whether to rewrite public Git history. A rewrite
   needs a coordinated clone/branch plan; never do it silently. Leaving the
   history is defensible **only after** rotation is complete.

## 8. Publish the legal and privacy pack (F-12)

`docs/remediation/PRIVACY_RETENTION_OUTLINE.md` lists what must be published:
privacy notice, terms, DPA, subprocessor list, retention/deletion schedule.
Complete it with counsel, publish on the site, and verify the support mailbox
(`info@finai8.com`) actually receives and routes mail (send a test email and
confirm internal notification).

## 9. Operational monitoring and backups (F-12)

- Uptime and error monitoring (e.g. external HTTP checks on the production
  hostname and error tracking with alerts routed to an on-call owner).
- Production database backups with PITR; run a real restore drill and record
  measured RPO/RTO (the local restore rehearsal does not prove this).
- Alert routes for scanner failure/signature age, database pool saturation,
  backup failure and unusual model spend.
