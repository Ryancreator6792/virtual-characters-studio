# Stage A1 — Migration 0006 review record

Status: proposed additive migration; isolated local SQLite fixture tests only. This is not authorization to apply the migration to any remote D1 database.

## Evidence reconciliation

The Production schema manifest is a read-only snapshot captured on 2026-12-16 and correctly records that `d1_migrations` was absent at that time. The later reconciliation record documents a separately approved, guarded comment-only ledger baseline completed on 2026-12-17. It recorded the five existing migration filenames without executing their application SQL. These records describe different dates and are not contradictory.

The current Production ledger therefore has the five historical names recorded, while the live application schema remains the separately audited legacy schema. A fresh read-only preflight must confirm that migration 0006 is the next expected pending migration before any future execution; this PR does not assume that no intervening migration exists. Never replay migrations 0001–0005 against Production; in particular, migration 0003 rebuilds the budget reservation table and does not match the reviewed live DDL.

## Migration scope

`0006_durable_agent_task_recovery.sql` is additive and targets the reviewed legacy `agent_tasks` table. It adds:

- Scoped idempotency identity and request fingerprint columns.
- Lease token, expiry, heartbeat, and monotonically increasing lease generation.
- Retry scheduling, recovery classification, stage identity/version, and bounded checkpoint storage.
- Append-only `agent_task_events` journal.
- Deduplicated `agent_task_outbox` with delivery lease and state metadata.

No legacy task status is renamed or rewritten. Existing task rows receive `recovery_state='legacy'` and `lease_generation=0`. This is intentional: a pre-existing `processing` task has no trustworthy lease and must not be automatically reclaimed or retried by the new recovery path. Existing `queued`, `processing`, `completed`, and `failed` values remain unchanged.

The idempotency uniqueness boundary is explicitly represented by `(idempotency_scope, idempotency_key)`; the runtime implementation must define and validate the canonical scope before accepting caller-supplied keys. Reusing a key with a different fingerprint must become an application-level conflict. This migration does not implement that runtime behavior.

The outbox row references its event row so a future writer can insert task state, event, and dispatch intent in one D1 batch. Queue publication itself remains at-least-once; the schema does not claim exactly-once delivery.

## Validation performed

The new Node.js test suite builds an in-memory SQLite fixture using the exact reviewed legacy `agent_tasks` column definition and representative rows for all four legacy statuses, then applies only migration 0006. It verifies:

1. All pre-existing task columns and values remain unchanged.
2. Legacy statuses remain unchanged and new recovery metadata is conservative.
3. Null idempotency fields remain valid; the same key can exist in distinct scopes but cannot repeat in one scope.
4. Task events reject UPDATE and DELETE and enforce task foreign keys.
5. Outbox dedupe keys are unique and delivery states are constrained.
6. Foreign-key checks remain clean.

The fixture is intentionally a legacy-upgrade fixture. The checked-in migration directory does not constitute a complete fresh-install schema for every pre-existing application table; do not describe this test as a full fresh-install test.

## Explicit safety boundaries

- No remote D1 query, migration, write, or database creation is performed by this PR.
- No Production D1 access or mutation is included.
- No Worker binding, Queue, secret, feature flag, or deployment is changed.
- No task runner or API behavior is changed; the new columns/tables are not yet consumed by runtime code.
- No paid provider, publishing, or external side effect is invoked.
- A future remote non-production rehearsal must use a dedicated D1 fixture matching the reviewed legacy schema, verify exact database name and UUID before writing, and verify schema/data invariants afterward.
- Production requires a fresh read-only schema fingerprint, backup/restore evidence, a separate reviewed execution workflow, and fresh explicit owner approval. The old one-time ledger-baseline workflow must never be rerun.


## Non-production rehearsal preflight finding — 2026-12-21

The first manually dispatched rehearsal (GitHub Actions run `50787766153`) passed local migration tests and exact D1 identity verification, then stopped at the remote preflight before any write. The dedicated database already contained the four legacy application tables plus all 12 Migration 0006 recovery columns and all 11 supporting tables/indexes/triggers. The original preflight incorrectly required an empty schema, which did not match the documented legacy-upgrade fixture.

The remote-check script now requires the reviewed legacy-only schema, explicitly detects a fully applied or partially present Stage A1 schema, and refuses to seed synthetic rows or replay Migration 0006 in either case. It performs read-only schema inspection only. This is a fail-closed guard correction, not evidence that the migration was freshly applied by this run.

Because the target D1 already appears to contain the complete Stage A1 schema, do not rerun the write rehearsal against it. A fresh migration-application proof requires a separately provisioned dedicated D1 containing only the reviewed legacy schema, followed by a new explicit owner approval for that database. No database deletion, reset, recreation, or repair is authorized by this record.
