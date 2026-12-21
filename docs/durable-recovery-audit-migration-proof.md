# Durable Recovery Audit — Migration 0009 Proof

## Scope

This proof validates the additive Migration 0009 schema for `agent_task_recovery_audit`.
It is deliberately separate from the persistence-adapter tests and does not connect to a
Worker, Queue, Cron trigger, or recovery pass.

## Local validation

The SQLite-backed test suite verifies:

- Existing `agent_tasks` rows and values remain unchanged.
- The audit table and both expected indexes are created.
- Foreign-key integrity is clean.
- Task references, event ID format, stage, decision, and reason-code allowlists are enforced.
- Audit rows cannot be updated or deleted.
- Referenced tasks cannot be deleted while audit rows exist.

## Remote Non-Production proof — pending

A fresh, dedicated Cloudflare D1 database must be provisioned specifically for this proof.
It must not reuse the Stage A1 migration-proof database, the Stage A1 rehearsal database,
the archived Wrangler ledger test database, or any Production database.

Before any remote write, a separate proof workflow must verify the exact account ID,
database name, and UUID, then inspect the target schema read-only and require an empty
application schema. Only then may it apply Migration 0009 once and verify the resulting
table, indexes, triggers, and foreign-key behavior.

The target UUID and name must be pinned in the reviewed workflow after the database is
provisioned. Do not accept arbitrary database IDs as workflow inputs. The workflow must
use a protected Non-Production GitHub Environment and a narrowly scoped, temporary
D1 token. No automatic retries are permitted after an ambiguous write outcome.

## Explicit exclusions

- No Production database access or schema change.
- No application Worker deployment or binding change.
- No Queue publish, consumer activation, Cron, or scheduled recovery.
- No runtime wiring of audit persistence.
- No synthetic rows in any shared or pre-existing D1 database.

The remote proof remains pending until the new dedicated D1 identity is verified and
the protected workflow has been reviewed and explicitly approved.
