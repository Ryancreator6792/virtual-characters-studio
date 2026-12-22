# Migration 0016 — gated Stage A1 Non-Production application

## Exact target

This workflow is pinned to one dedicated Non-Production D1 database:

- Cloudflare account: `a1e4daaab4f7530b73066d440323d390`
- Database name: `vcs-durable-task-stage-a1-nonprod`
- Database UUID: `4ff159ed-76cb-4d52-91dd-db882132db37`
- Protected GitHub environment: `vcs-durable-task-stage-a1-nonprod`

The isolated Wrangler config contains only this D1 binding. It does not use the production Worker configuration or production D1 binding.

## Safety gates

The remote job runs only for a manual `workflow_dispatch` from `main`, after local SQLite-backed tests pass, and inside the protected Non-Production environment.

Immediately before the migration, the job runs the existing read-only schema verifier. It proceeds only if the exact target reports all of the following:

- Migration status is `not_applied`.
- Zero of the eight expected Migration 0016 schema objects are present.
- The database name and UUID match the pinned target.
- The verifier confirms no writes and no Worker deployment.

An already-applied, partial, inconsistent, or mismatched schema fails closed. After the migration, the same read-only verifier must report the complete expected schema, columns, foreign keys, and trigger definitions.

## Scope

This operation applies only `migrations/0016_manual_resume_authorization.sql` to the dedicated Stage A1 Non-Production D1.

It does not deploy a Worker, modify production D1, dispatch a queue message, issue or consume an authorization, resume or retry a task, acquire or release a task lease, or invoke an external provider.

The migration itself creates the single-use authorization and append-only audit schema. Authorization consumption and task execution remain separate future steps.
