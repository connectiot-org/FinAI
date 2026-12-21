# PostgreSQL Row-Level Security — Design and Migration Path (F-09)

Status: **deferred by design.** The DDR sequences RLS *after* the pilot, and a
half-enabled RLS is worse than none: PostgreSQL does not apply row-level
policies to the table owner or superusers, so policies added without a
dedicated non-superuser runtime role would create a false sense of security
while changing nothing.

Current state (verified): tenant isolation is enforced by application
predicates — `PayablesService` re-checks the active account, membership and
entity grants inside the same transaction as every read/write, and the
94-test backend suite includes cross-tenant negative tests. This is the
primary boundary today.

## Target architecture

1. **Runtime role.** A non-superuser, non-`BYPASSRLS` role
   (e.g. `finai_runtime`) owns nothing and is used exclusively by the
   application connection string. Migration/administration uses a separate
   privileged role; backups a third.
2. **Tenant context.** Every request transaction begins with
   `SET LOCAL app.tenant_organisation = '<uuid>'` (and, where relevant,
   `app.tenant_user`). `SET LOCAL` is transaction-scoped, so pooled
   connections cannot leak context between requests. A connection-pool hook
   or an explicit Prisma `$transaction` wrapper sets it; no query path may run
   outside a tenant-scoped transaction.
3. **Policies.** For every tenant table, e.g. `ApInvoice`:
   `CREATE POLICY tenant_isolation ON "ApInvoice" USING ("organisationId" = current_setting('app.tenant_organisation', true)::uuid) WITH CHECK (...)`.
   The runtime role gets `GRANT SELECT/INSERT/UPDATE/DELETE` on tables but the
   policies constrain rows.
4. **Test proof.** Automated negative tests must attempt cross-tenant
   read/insert/update/export through both raw SQL (with a tenant context for
   organisation A) and the application API (as organisation B's user), and be
   denied by RLS even when an application query omits the organisation
   predicate. Pool context-reset tests must confirm no leakage.

## Why it was not enabled in this pass

- The application currently connects as the database owner (local dev) or the
  provisioned cloud user (production); policies would be silently bypassed.
- Setting transaction-local GUCs requires touching every query path
  (`PayablesService`, receivables, workspace, checklist, assistant, session
  management) — a large, migration-sensitive change the DDR schedules after
  pilot validation.
- The existing app-level negative tests must be kept green throughout; RLS
  is defence-in-depth, not a replacement for the application checks.

## Migration plan sketch (for the follow-up PR)

1. Add a migration creating the runtime role and grants (no policies yet);
   switch the production connection string (owner action).
2. Add policies to all tenant tables (`Organisation`-scoped: payables,
   receivables snapshots/imports, checklist tasks, subscriptions, workspace
   memberships, assistant preferences; user-scoped: sessions, rate limits).
3. Wrap every request transaction with the `SET LOCAL` tenant context.
4. Extend the backend suite with the raw-SQL and API negative tests above.
5. Re-run the full suite plus a staging restore rehearsal before enabling on
   production.
