# Durable Recovery Audit — isolated remote D1 proof

## Scope and fixed target

This workflow is pinned to one dedicated Cloudflare Non-Production D1 database:

- Cloudflare account: `VCS Non-Production Lab`
- Account ID: `a1e4daaab4f7530b73066d440323d390`
- Database name: `vcs-durable-recovery-audit-proof-nonprod`
- Database UUID: `f0c1976f-c4ac-4fc9-bd74-20450c85b465`

The target is hard-coded in both the Wrangler config and the read-only preflight checker. No workflow input accepts an arbitrary database ID. The workflow has no Worker entrypoint, route, Queue binding, Cron trigger, R2 binding, AI binding, deployment step, or Production resource reference.

## Migration chain

The isolated migration directory contains:
1. `0000_create_agent_task_legacy_baseline.sql` — synthetic legacy-shaped `projects`, `characters`, `content`, and `agent_tasks` schema plus four synthetic task rows.
2. `0006_durable_agent_task_recovery.sql`
3. `0007_durable_agent_task_queue_inbox.sql`
4. `0008_durable_agent_task_effect_journal.sql`
5. `0009_durable_task_recovery_audit.sql`
6. `0010_atomic_recovery_audit_transition.sql` — adds the nullable recovery transaction marker and its unique partial index.
7. `0011_monotonic_queue_inbox_heartbeats.sql` — adds monotonic heartbeat evidence for active Queue inbox reservations.

Migrations 0006–0011 are copied byte-for-byte from the canonical migration files. Local SQLite tests enforce byte equality and exercise the complete migration chain, defaults, expected schema objects, foreign keys, and append-only audit triggers.

The remote postflight checks the exact database identity, migration ledger through 0011, four synthetic task rows, expected tables/indexes/triggers/columns including `recovery_transition_id` and Queue inbox `heartbeat_at`, preserved NULL markers on all four legacy fixtures, empty recovery-audit table, and foreign-key integrity.

## Required one-time GitHub setup

Open:
https://github.com/Ryancreator6792/virtual-characters-studio/settings/environments

1. Create Environment named exactly `vcs-durable-recovery-audit-proof-nonprod`.
2. Add the repository owner as a required reviewer. Do not enable administrator bypass.
3. Add Environment Secret named exactly `CLOUDFLARE_DURABLE_RECOVERY_AUDIT_PROOF_TOKEN`.

## Cloudflare token

Create a temporary custom API token scoped to the `VCS Non-Production Lab` account with only Account → D1 → Edit permission. This is the narrowest available D1 permission group but is broader than a single database/SQL statement. Keep it short-lived, never paste it into chat or source code, and revoke it after the run. Remove the GitHub Environment secret after successful verification.

## Run procedure

Only after this PR is merged and the protected Environment and secret are configured:

1. Open:
   https://github.com/Ryancreator6792/virtual-characters-studio/actions/workflows/durable-recovery-audit-remote-proof-nonprod.yml
2. Select branch `main` and choose `Run workflow`.
3. Approve the protected GitHub Environment deployment.
4. Confirm both remote migration and postflight verification jobs succeed.
5. Revoke the temporary Cloudflare token and remove the Environment secret.

The workflow fails closed if the exact D1 identity does not match or if any application schema object already exists. It does not retry migrations after an ambiguous failure. Inspect the remote migration ledger and schema read-only before any manual retry.

## Explicit boundaries

- Only the dedicated Non-Production D1 above may be changed.
- The four baseline task rows are synthetic fixtures.
- No Production D1, live Worker, Queue consumer, Cron, provider, paid action, publishing flow, feature flag, or runtime wiring is changed.
- This is a schema proof only; it does not activate durable recovery processing.
