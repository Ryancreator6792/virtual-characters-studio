# Durable Task Recovery — Stage A1 Source Inventory

## Status and safety boundary

This is a source-level implementation inventory supporting the approved durable-task schema contract. It is documentation only.

- No application code, SQL migration, D1 database, Queue, Worker binding, secret, feature flag, or deployment is changed.
- The Production database remains untouched.
- The single old queued image job remains quarantined for investigation; this work does not retry, cancel, or mutate it.
- This inventory is based on the current `main` source reviewed on 2026-12-18. It does not claim that every endpoint has been live-tested.

## Task lifecycle call sites

### Creation

- `src/agents/agent-task-engine.js — createAgentTask()`
  - Inserts one `agent_tasks` row with `status='queued'`.
  - No caller idempotency key, request fingerprint, stage identity, initial event, or outbox row.
  - The insert and subsequent row read are separate operations.
- `src/agents/agent-task-route.js — POST /api/agent-tasks`
  - Authenticated administrative task creation.
  - Passes task identity, input, optional project/character/content IDs, and priority.
  - Does not accept or validate an idempotency key.
- `src/agents/agent-task-runner.js`
  - Creates deterministic-workflow descendants through `createAgentTask()`; current child creation is not idempotent.

### Claim, completion, and failure

- `claimAgentTask()` conditionally updates queued -> processing and increments `attempts`; no lease token, expiry, heartbeat, or fencing generation.
- `completeAgentTask()` and `failAgentTask()` authorize by task ID, agent role, and `status='processing'`; a future reclaim would require fencing before it is safe.
- `runAgentTask()` performs the handler in the request execution path. It claims, runs the handler, creates descendants, then completes the parent. A client disconnect is not a durable execution guarantee.
- A caught execution error marks the task failed. There is no durable retry schedule, reconciliation state, or dead-letter state.

## Workflow fan-out inventory

The following child creation stages currently call `createAgentTask()`:

| Parent task stage | Child task type | Assigned agent |
| --- | --- | --- |
| `episode_outline_draft` | `episode_screenplay_template_draft` or `episode_screenplay_generate` | `scriptwriter` |
| screenplay generation/template | `episode_shot_plan_create` | `production_manager` |
| screenplay generation/template | `episode_subtitles_create` | `localization_manager` |
| `episode_shot_plan_create` | `episode_visual_pack_create` | `visual_director` |
| `episode_visual_pack_create` | `episode_visual_execution_plan_create` | `visual_director` |

The current parent flow inserts descendants before completing the parent. A crash between these operations can leave a child inserted while the parent remains processing. A safe implementation must atomically record a deterministic child identity and its outbox intent, and must fence the parent stage transition.

## Read and compatibility surfaces

- `src/agents/agent-task-store.js` reads status, attempts, created/started/completed timestamps and calculates stale thresholds. Current stale detection is reporting-only.
- `src/agents/agent-task-queue-store.js` lists rows with `status='queued'`, ordered by priority, creation time, and ID. It does not execute work.
- `src/agents/agent-task-route.js` exposes authenticated read operations for summary, history, and individual task reads, plus claim/complete/fail actions.
- `src/agents/agent-task-engine.js` normalizes the legacy task fields and is the central lifecycle store.
- `src/agents/agent-task-runner.js` reads legacy status and task type to dispatch handlers.
- The existing compatibility plan must preserve legacy `status` values during the additive rollout. New recovery-aware readers must tolerate legacy rows with NULL idempotency, lease, stage, and checkpoint fields.

This inventory is not a complete repository-wide static analysis of every arbitrary SQL string. Before implementation, run a targeted repository search for `agent_tasks`, `status = 'queued'`, `status = 'processing'`, `attempts`, and task lifecycle function imports, then review every result.

## Image jobs and budget boundary

- `src/ai/image-job-store.js` already supports an optional unique `idempotency_key` for image job creation.
- Image job idempotency does not prove that a provider operation is safe to repeat after an ambiguous timeout. Provider reconciliation remains a separate requirement.
- Existing AI budget reservation and settlement semantics must not be altered by the agent-task schema migration.
- The read-only Production audit found four terminal budget reservations with NULL task IDs and no dangling non-NULL task references. This matches the current image-budget path, which does not associate those reservations with agent task IDs.
- Do not repurpose image-job idempotency keys as agent-task idempotency keys; they have separate namespaces and operation lifecycles.

## Migration design decisions to finalize before SQL is authored

1. **Idempotency namespace:** define key length, allowed characters, namespace/version prefix, caller ownership, and fingerprint canonicalization. A reused key with a different fingerprint must return a conflict.
2. **Legacy uniqueness:** use a partial unique index for non-NULL task keys. Existing rows remain NULL and are not backfilled with guessed keys.
3. **Lease representation:** use UTC ISO-8601 text consistently. Lease tokens must be cryptographically random and never returned to browser/API callers.
4. **Fencing:** every heartbeat, checkpoint, completion, failure, and child fan-out write must compare task ID, lease token, and lease generation.
5. **Events:** append-only event rows contain bounded operational metadata only. No prompts, credentials, raw customer payloads, or full generated output.
6. **Outbox:** initial task creation and its dispatch intent must share one D1 atomic batch. Queue publication is at-least-once; dispatcher and consumer must be idempotent.
7. **Foreign keys:** decide explicit delete behavior for task event/outbox rows. Prefer preserving auditability; task deletion should not silently erase operational history.
8. **Retention:** define a bounded retention/archive policy for delivered outbox rows and task events before enabling high-volume operation.
9. **SQLite/D1 constraints:** validate all CHECK, partial-index, trigger, and batch semantics against the exact D1-compatible SQLite runtime used by the project.
10. **Rollback:** additive schema rollback is not assumed safe after writes. Define forward-fix and backup/restore procedures instead of destructive down-migrations.

## Stage A1 exit criteria still required

- Repository-wide search results for all task schema/status readers and writers reviewed.
- Agent registry retry limits and task allocation/approval paths mapped to the durable state machine.
- Exact Production schema fingerprint rechecked immediately before any future migration.
- Isolated D1 validation database provisioned with a fixture matching the exact Production `agent_tasks` shape and populated migration ledger.
- A migration rehearsal verifies pre-existing rows are unchanged and all new defaults/indexes/triggers are correct.
- Local D1 integration tests cover uniqueness races, fingerprint conflicts, atomic outbox writes, lease fencing, stale-worker rejection, duplicate child fan-out, retry scheduling, and ambiguous provider outcomes.

Only after these criteria are satisfied should the additive migration be authored and tested. Production migration, Queue provisioning/binding, secrets, activation flags, and Worker deployment each remain separate owner-approval gates.
