# Nonprod Durable Recovery Audit Schema Migration

## Fixed target

- Cloudflare account: VCS Non-Production Lab
- Account ID: a1e4daaab4f7530b73066d440323d390
- D1 database: vcs-agent-queue-nonprod
- D1 UUID: 436b1bbd-a360-40f4-9777-eb7c550e0c61
- Wrangler config: wrangler.agent-queue-nonprod.jsonc
- Protected GitHub Environment: vcs-agent-queue-smoke-nonprod

## Scope

This manual-only workflow applies exactly two additive migrations to the fixed Nonprod D1:

- 0010_durable_task_recovery_audit.sql
- 0011_atomic_recovery_audit_transition.sql

The migration files are byte-identical copies of the canonical main migration files 0009 and 0010, respectively. The migration adds an append-only recovery decision audit table, its indexes and update/delete blocking triggers, plus a nullable task recovery transition marker and unique partial index.

The preflight requires the exact known migration ledger, absence of every new schema object, and the unchanged four-row synthetic baseline. The postflight verifies both migration records, every schema object, an empty audit table, unchanged baseline rows with NULL transition markers, and foreign-key integrity.

## Run procedure

Only after this PR is merged:

1. Open https://github.com/Ryancreator6792/virtual-characters-studio/actions/workflows/agent-queue-nonprod-recovery-audit-migration.yml
2. Select branch main and run the workflow.
3. Approve the protected GitHub Environment deployment.
4. Confirm the validation, migration and postflight steps succeed.

## Safety boundary

- Only the pinned Nonprod D1 can be changed.
- No Worker deployment, Queue publish/consume, Cron, R2, AI, provider, publishing, or Production operation is performed.
- No existing task row is intentionally updated.
- The recovery audit table is empty after migration and remains append-only.
- A failed or ambiguous migration must be inspected read-only before any retry; do not manually replay SQL.
