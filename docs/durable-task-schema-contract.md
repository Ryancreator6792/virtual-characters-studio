# VCS Durable Task Recovery — Stage A Schema and Contract Design

## Status and safety boundary

This document records the Stage A design derived from the current repository and the reviewed Production D1 schema snapshot. It is a proposal for review, not an executable migration.

- No runtime code or SQL migration is changed by this document.
- No D1 database, Cloudflare Queue, Worker binding, secret, feature flag, or production deployment is changed.
- The Production schema is legacy and differs from parts of the canonical migration history. Never run the canonical migration directory against Production as a shortcut.
- Any eventual Production schema change requires a separate migration review, isolated remote validation, backup/restore evidence, and explicit owner approval.

## Evidence reviewed

Repository state: `main` after PR #41.

Inspected implementation and records:

- `src/agents/agent-task-engine.js`
- `src/agents/agent-task-route.js`
- `src/agents/agent-task-runner.js`
- `src/agents/agent-task-store.js`
- `src/agents/agent-task-queue-store.js`
- `src/ai/image-job-store.js`
- `src/ai/image-job-lifecycle.js`
- `docs/production-d1-schema-baseline-manifest.json`
- `docs/production-d1-schema-reconciliation.md`
- Existing migrations 0001–0005 and related tests.

The reviewed Production baseline describes `agent_tasks` as:

```sql
CREATE TABLE agent_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  character_id INTEGER,
  content_id INTEGER,
  agent_role TEXT NOT NULL,
  task_type TEXT NOT NULL,
  input_data TEXT,
  output_data TEXT,
  status TEXT DEFAULT 'queued',
  priority INTEGER DEFAULT 5,
  attempts INTEGER DEFAULT 0,
  error_message TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  started_at DATETIME,
  completed_at DATETIME,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (character_id) REFERENCES characters(id),
  FOREIGN KEY (content_id) REFERENCES content(id)
)
```

The manifest is the reviewed snapshot, not a substitute for a fresh read-only schema preflight immediately before any future migration.

## Current behavior and failure windows

1. Task creation inserts a queued row but accepts no caller idempotency key. A client retry after a lost response can create another logical task.
2. Claiming is a conditional queued-to-processing update. It prevents two simultaneous claims of one queued row, but the row has no owner token, lease expiry, heartbeat, or fencing generation.
3. Completion and failure authorize by task ID, agent role, and processing status only. An old worker that resumes after a future reclaim would not be fenced from writing.
4. Stale processing detection is reporting-only. It does not reclaim or resume work.
5. The runner creates follow-up tasks from parent tasks. Several child-task inputs include the source task ID, but there is no unique parent/stage/child identity. A crash after child insertion but before parent completion can duplicate fan-out.
6. The task runner executes in the request path. A disconnected browser/client must not be treated as proof that the server-side task stopped safely.
7. Existing image jobs have a unique optional idempotency key and attempt counter. Their provider outcome can still be ambiguous after a timeout; blind paid retries are unsafe.
8. Budget reservation operations already have idempotency protections. Recovery must preserve those contracts and must not create a second charge or reservation for the same logical provider operation.

## Design principles

- D1 is the authoritative record for accepted work; the browser is not the execution owner.
- Use additive, backward-compatible schema changes first. Preserve the existing `agent_tasks.status` values and existing readers during the compatibility period.
- Treat queue delivery as at-least-once. Idempotency and fencing provide logical safety; do not claim exactly-once delivery.
- Persist state before acknowledging a queue message.
- A client disconnect is not cancellation. Cancellation must be an explicit, authorized task command.
- A timeout with an unknown external provider outcome is a reconciliation state, not an automatic retry.
- Fail closed: no automatic paid provider activation, publishing, external communication, budget changes, or Owner Companion permission changes.
- Never store raw credentials or sensitive provider payloads in task events/checkpoints.

## Proposed additive data model

Names and exact SQL remain subject to Stage A implementation review and D1 compatibility tests.

### 1. Additive columns on `agent_tasks`

| Proposed column | Purpose |
| --- | --- |
| `idempotency_key TEXT` | Nullable stable key for client requests and deterministic child tasks. Existing rows remain NULL. |
| `request_fingerprint TEXT` | Hash of canonical task identity and immutable request payload; detects reuse of a key with conflicting input. |
| `lease_token TEXT` | Opaque random ownership token for the current execution attempt. Never exposed to clients. |
| `lease_expires_at TEXT` | UTC expiry for the current lease. |
| `heartbeat_at TEXT` | Last successful worker heartbeat. |
| `lease_generation INTEGER NOT NULL DEFAULT 0` | Monotonically increasing fencing generation. |
| `next_attempt_at TEXT` | Earliest safe retry time for retryable failures. |
| `recovery_state TEXT NOT NULL DEFAULT 'ready'` | Recovery classification independent of legacy status: ready, retry_wait, awaiting_reconciliation, dead_letter, or cancelled. |
| `stage_key TEXT` | Stable identifier for the currently committed workflow stage. |
| `stage_version TEXT` | Version of the stage contract used to interpret checkpoint data. |
| `checkpoint_json TEXT` | Bounded, validated checkpoint data or references to durable R2 assets. |

A unique partial index on non-NULL `idempotency_key` is proposed. Do not use a blanket uniqueness constraint on existing nullable/legacy values beyond SQLite's normal NULL behavior. Key reuse with a different `request_fingerprint` must return a conflict, not the existing task.

Do not add a new CHECK constraint to the legacy `status` column in this migration. Existing application code, dashboards, tests, and stored values must be audited before any status vocabulary change.

### 2. Append-only `agent_task_events`

Proposed fields:

- `event_id TEXT PRIMARY KEY`
- `task_id INTEGER NOT NULL`
- `event_type TEXT NOT NULL`
- `lease_generation INTEGER`
- `stage_key TEXT`
- `correlation_id TEXT`
- `details_json TEXT` (strictly bounded and sanitized)
- `created_at TEXT NOT NULL`

Add an index by `(task_id, created_at)` and append-only UPDATE/DELETE blocking triggers, following the existing Owner Companion audit-log pattern. Events should cover accepted, claimed, heartbeat, checkpoint committed, retry scheduled, lease expired/reclaimed, reconciliation required/resolved, child enqueued, completed, failed, dead-lettered, and explicitly cancelled.

Events are operational metadata, not a place for prompts, secrets, full generated assets, or raw customer data.

### 3. Transactional `agent_task_outbox`

Proposed fields:

- `event_id TEXT PRIMARY KEY`
- `task_id INTEGER NOT NULL`
- `dedupe_key TEXT NOT NULL UNIQUE`
- `event_type TEXT NOT NULL`
- `payload_json TEXT NOT NULL` (minimal identifiers only)
- `delivery_state TEXT NOT NULL DEFAULT 'pending'`
- `attempt_count INTEGER NOT NULL DEFAULT 0`
- `available_at TEXT NOT NULL`
- `lease_token TEXT`
- `lease_expires_at TEXT`
- `created_at TEXT NOT NULL`
- `delivered_at TEXT`

Create the task row, its initial event, and its dispatch outbox record in one D1 batch/transaction boundary. Child task insertion and its outbox event must also be atomic. Queue publication itself cannot be made atomic with D1; the outbox dispatcher must tolerate duplicate publication and consumers must deduplicate by stable event/task identity.

### 4. Checkpoint strategy

For the first implementation, keep a single bounded `checkpoint_json` on the task row, containing a versioned stage marker and durable references. Each checkpoint commit must be conditional on the current lease token and generation. Large media or generated assets belong in R2 with attempt-specific keys, checksums, and explicit finalization—not inside D1 JSON.

If later requirements demand full checkpoint history, introduce a separate append-only checkpoint table in a separately reviewed migration rather than silently expanding the first schema.

## State and lease contract

### Compatibility mapping

- Keep legacy `status='queued'` for tasks waiting to run, including scheduled retry waits.
- Keep legacy `status='processing'` while a valid worker lease is active.
- Keep existing `status='completed'` and `status='failed'` for terminal outcomes.
- Use `recovery_state` to distinguish ready, retry_wait, awaiting_reconciliation, dead_letter, and cancelled during the compatibility period.
- Existing readers that only understand the legacy status continue to function; new recovery-aware readers use both fields.

A future status normalization, if needed, is a separate application/API compatibility project.

### Claim and fencing

1. A claim is a single conditional D1 update from eligible queued/expired state.
2. Generate a cryptographically random lease token and increment `lease_generation` atomically.
3. Set lease expiry and heartbeat in the same update.
4. Return the lease token only to the trusted internal worker execution path; never to the browser or public API.
5. Heartbeat, checkpoint, completion, failure, and child fan-out must match both the current lease token and generation.
6. Reclaim is allowed only after lease expiry and a recovery policy decision. A stale worker's old token/generation must no longer match and therefore cannot overwrite the new owner.
7. Lease expiry alone does not authorize resubmitting an ambiguous paid provider operation.

### Retry and reconciliation

- Retry only classified transient failures, with bounded exponential backoff and jitter.
- Permanent input/authorization errors fail without retry.
- Provider timeout or lost response after a possible charge moves to `awaiting_reconciliation` unless the provider adapter can prove the operation did not occur or supports a safe idempotent lookup/retry.
- Exhausted retryable work moves to `dead_letter` and remains inspectable.
- Explicit cancellation is distinct from browser closure and must invalidate the current lease.
- Budget reservation and settlement use the existing stable request identity; retries must not double reserve or settle.

## Deterministic child-task identity

For workflow fan-out, derive a child key from stable components such as:

`parent_task_id + stage_key + child_agent_role + child_task_type + child_contract_version`

Do not derive keys from volatile timestamps or generated output text. If a parent stage is retried, the same logical child must be returned rather than inserted again. A changed stage contract must use a deliberate version bump and explicit migration/replay policy.

The outline-to-screenplay stage, screenplay-to-shot-plan stage, screenplay-to-subtitles stage, shot-plan-to-visual-pack stage, and visual-pack-to-execution-plan stage must each be mapped to a deterministic child identity before implementation.

## Migration and rollout plan

### Stage A1 — finalize contract

- Confirm exact live schema with a fresh read-only D1 schema audit and verify the exact database UUID.
- Confirm all task creation and completion call sites, status readers, retry limits, budget references, and visual-plan approval paths.
- Finalize column names, bounds, event types, unique indexes, and transaction boundaries.
- Define canonical request fingerprint encoding and key namespace/version rules.
- Define retention/cleanup policy for events and delivered outbox rows.

### Stage A2 — isolated migration validation

- Author one new additive migration only after A1 is signed off.
- Apply it to a dedicated isolated D1 database with a known empty schema matching the reviewed Production `agent_tasks` baseline, then run integration tests.
- Also test upgrade against a copy/fixture representing the exact Production schema, including the already-populated `d1_migrations` ledger.
- Verify all pre-existing rows remain byte-for-byte logically unchanged; new columns receive safe defaults; all indexes/triggers are correct.
- Test rollback/forward recovery. Prefer a forward-fix strategy for additive columns; do not assume SQLite DDL can be safely rolled back after data is written.

### Stage A3 — application compatibility

- Add tests for old rows, old status readers, missing optional fields, duplicate idempotency keys, conflicting fingerprints, and legacy API clients.
- Confirm existing budget reservations and image-job semantics remain unchanged.
- Do not enable automatic task execution or Queue dispatch during this stage.

### Stage B gate

Stage B may begin only after the schema contract is reviewed and the isolated migration and integration tests pass. Production migration, production Queue creation/binding, secret creation, feature-flag activation, and Worker deployment each require separate explicit owner approval.

## Required Stage A acceptance evidence

- Exact current Production schema identity and read-only fingerprint refreshed.
- All `agent_tasks` creation, claim, completion, failure, and child fan-out call sites inventoried.
- All consumers of `agent_tasks.status` and `attempts` inventoried.
- Proposed schema is additive and does not rewrite legacy task rows.
- Unique idempotency behavior and canonical fingerprint rules are unambiguous.
- Lease fencing prevents stale completion and stale checkpoint writes.
- Event/outbox writes are atomic with task creation and child creation.
- Ambiguous provider outcomes cannot trigger duplicate paid operations.
- No production write or deployment is part of Stage A.

## Fresh Production D1 schema audit — 2026-12-18

A fresh read-only audit was completed after this contract was first drafted.

- Workflow: `VCS Production D1 Read-only Schema Audit`
- Workflow run: `50161610447` (run number 4), conclusion: success.
- Database identity verified before SQL: `virtual-characters-db`, UUID `5ca631c3-ce1e-4b7d-82d5-1d64b18c113a`.
- Query: fixed `SELECT` against `sqlite_schema` for tables, indexes, and triggers.
- Reported rows written: `0`.
- Catalog: 14 tables, 22 indexes, 2 triggers.
- `d1_migrations` is present.
- The audit issued no INSERT, UPDATE, DELETE, DDL, migration, or schema mutation.

The 14 table count includes Cloudflare's `_cf_KV` and the migration ledger. The application tables include `agent_tasks`, `ai_budget_reservations`, `ai_budgets`, `ai_usage`, `character_profiles`, `characters`, `content`, `image_jobs`, `owner_companion_audit_log`, `owner_companion_permission_grants`, `projects`, and `visual_execution_plan_reviews`.

### Confirmed live `agent_tasks` baseline

The Production catalog confirms the current table has only the legacy columns:

```sql
CREATE TABLE agent_tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  character_id INTEGER,
  content_id INTEGER,
  agent_role TEXT NOT NULL,
  task_type TEXT NOT NULL,
  input_data TEXT,
  output_data TEXT,
  status TEXT DEFAULT 'queued',
  priority INTEGER DEFAULT 5,
  attempts INTEGER DEFAULT 0,
  error_message TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  started_at DATETIME,
  completed_at DATETIME,
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (character_id) REFERENCES characters(id),
  FOREIGN KEY (content_id) REFERENCES content(id)
)
```

No lease, heartbeat, checkpoint, idempotency, or recovery-state columns currently exist on Production `agent_tasks`. This confirms that the proposed recovery additions are genuinely additive relative to the live schema.

### Migration design implications

1. The migration must be additive against this exact legacy table, not against an assumed schema reconstructed from migration filenames.
2. The existing `d1_migrations` table already contains the established baseline entries. A new migration must use a new, unique filename and must be validated against this ledger behavior.
3. The existing 22 indexes and 2 append-only audit triggers must remain intact. The audit result is a catalog baseline; future preflight must compare exact SQL definitions, not only counts.
4. Existing `agent_tasks.status`, `attempts`, and timestamps must remain readable and semantically compatible during rollout.
5. The audit confirms schema structure only. It does not inspect task-row contents, active processing tasks, budget reservations, or provider-side operations; those require separate, narrowly scoped read-only checks before implementation/rollout.
6. This snapshot is evidence for Stage A1, not permission to run a migration. A fresh preflight and explicit owner approval remain mandatory before any Production write.
