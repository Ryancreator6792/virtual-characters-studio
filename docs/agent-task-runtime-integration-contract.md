# VCS Durable Agent Task Runtime Integration Contract

## Status and scope

This document records the current integration boundary between the legacy Agent Task Runtime and the durable task infrastructure. It is an engineering contract, not authorization to enable production execution, Queue infrastructure, scheduled recovery, or database changes.

The current baseline is the main branch at the commit from which this document is created. Revalidate every source-level finding before implementing a later integration phase.

## Verified current-state baseline

1. The legacy runner in `src/agents/agent-task-runner.js` still supports the existing claim/complete/fail path through `agent-task-engine.js`. Existing production workflows and child-task creation must not be assumed to have migrated to durable execution.
2. The same runner has a server-side opt-in branch controlled by `DURABLE_AGENT_EXECUTOR_ENABLED === "true"`. It dispatches to the durable executor before the legacy claim, preventing the same task from being claimed by both paths.
3. `agent-task-durable-executor.js` implements a fenced D1 lease lifecycle, heartbeat renewal, checkpoint context, and fenced completion/failure. Lease credentials remain server-side and are removed from task objects exposed to handlers/results.
4. The current durable allowlist contains eight narrowly scoped task types: the three read-only System Observer tasks (`system_health_check`, `agent_registry_snapshot`, and `task_queue_summary`), deterministic Scriptwriter stages (`episode_outline_draft` and `episode_screenplay_template_draft`), the deterministic Production Manager shot-plan stage (`episode_shot_plan_create`), and deterministic Visual Director stages (`episode_visual_pack_create` and `episode_visual_execution_plan_create`). This is a bounded allowlist, not general durable execution for all agent workflows. Paid screenplay generation and subtitle translation remain excluded.
5. `agent-task-lease-store.js` provides lease claim, heartbeat, checkpoint, completion, and failure operations. Writes are conditioned on task identity, lease token, generation, and lease expiry.
6. `agent-task-atomic-fanout-store.js` provides a fenced atomic D1 batch for parent-stage progress and child task/event/outbox records. Its existence does not prove that current production workflows use it.
7. `agent-task-outbox-dispatcher.js` claims and settles outbox events through an injected publisher. It provides at-least-once delivery semantics and a downstream idempotency key; it does not itself provide a configured transport.
8. Queue-related contracts and adapters exist, including message validation, inbox deduplication/lease handling, batch ack/retry semantics, and a Cloudflare Queue publisher adapter. The checked-in `wrangler.jsonc` currently has no Queue producer/consumer binding or scheduled trigger. Do not infer live Queue delivery from the presence of adapters.
9. The current Wrangler configuration declares D1, R2, and Workers AI. Durable task schema primitives are present in the repository migrations; existing rows marked `legacy` must not be automatically reclaimed or retried.
10. Existing agent authorization, owner approval, provider-budget, and sensitive-action controls remain independent requirements. A valid durable lease is execution ownership, not authorization.
11. Atomic root task creation is implemented in `agent-task-root-create-store.js` and exposed through the owner-admin route only when both trusted flags `DURABLE_AGENT_EXECUTOR_ENABLED` and `DURABLE_AGENT_ROOT_CREATE_ENABLED` are exactly `"true"`. It requires a scoped idempotency key, validates the task type against the durable allowlist and its assigned-agent mapping, and atomically persists the task, initial event, and dispatch outbox. This capability flag does not activate Queue delivery or durable execution by itself.

## Non-negotiable invariants

### Lease ownership and fencing

- Every durable attempt begins with `claimAgentTaskWithLease`.
- Lease tokens and generations remain in trusted server-side execution state. Never return them from APIs, expose them to task handlers, or write them to ordinary logs.
- Every heartbeat, checkpoint, fan-out, completion, and failure mutation must be fenced by task ID, agent role, lease token, lease generation, and a non-expired lease.
- Heartbeat and checkpoint timestamps must be monotonic within a lease generation. A delayed or out-of-order request with a timestamp older than the persisted heartbeat is rejected rather than moving the lease's observed progress backward.
- A heartbeat renewal must never shorten the currently persisted lease expiry. If the proposed expiry is earlier than the live expiry, the renewal is rejected without changing heartbeat or lease state; callers may retry with a duration that preserves or extends the lease.
- A stale executor must never overwrite a newer executor's state. A rejected fenced write is a lost-ownership outcome; never fall back to an unfenced legacy write.
- Lease expiry does not prove that an external provider operation did not happen.
- Automatic and handler-requested heartbeat renewals share the same fenced renewal path. A renewal that returns `renewed: false` or throws immediately aborts the handler signal; a handler cannot treat a failed manual renewal as a recoverable success.
- Heartbeat failure or caller cancellation must stop further handler work and prevent completion under a lost lease. Caller cancellation with a still-valid lease is recorded as an uncertain execution requiring reconciliation; it is not silently marked completed.

### Checkpoints and recovery

- A checkpoint is a committed stage boundary with an explicit stage key and version. Never infer that an uncheckpointed stage completed.
- Resume only from validated persisted checkpoint data and a version-compatible handler.
- Retry only outcomes explicitly classified as safe to retry. Ambiguous external effects move to reconciliation; do not blindly repeat paid generation, publishing, messaging, payment, or other external operations.
- Attempt limits and retry eligibility must be enforced by durable persistence, not only by in-memory checks.
- Rows in `recovery_state = 'legacy'` remain excluded from automatic reclaim until individually reviewed and transitioned through a separately approved process.
- Recovery scans and manual reconciliation must be auditable, bounded, and fail closed when identity, schema, or authorization is uncertain.

### Idempotency and atomic fan-out

- Every child task needs a deterministic identity scoped to its parent, workflow stage, child role/type, and contract version.
- Bind each idempotency identity to an immutable request fingerprint. Reusing an identity with a different request is a hard conflict and must not mutate state.
- Parent stage transition, child inserts, event rows, and outbox rows must commit atomically through the fenced fan-out store.
- Every outbox row must retain matching event/task provenance. Child outbox delivery and dead-letter exhaustion must remain blocked until the exact correlated parent task is completed. Missing, malformed, or mismatched parent correlation identities fail closed.
- A workflow must not create children through legacy `createAgentTask` and separately complete its parent after it has migrated to durable fan-out.
- Propagate the outbox deduplication key as the downstream delivery idempotency key. Delivery is at-least-once, never claim exactly-once external side effects.
- Outbox delivery leases must be bounded between 1 second and 5 minutes. Sub-second leases are rejected before any row can be claimed, preventing accidental rapid lease expiry and unnecessary duplicate publication.
- A duplicate queue message must be deduplicated by a durable inbox record before task execution.

### Authorization, budgets, and isolation

- Preserve agent identity, enabled-state, task-type, permission, `authorizeAgentTaskExecution`, and owner-approval checks before claim and before sensitive handler actions.
- Durable ownership never grants permission to publish, communicate externally, spend money, activate paid providers, alter budgets, or bypass owner approval.
- Paid provider operations retain budget reservation/settlement protections and must define an explicit recovery outcome for uncertain provider responses.
- The durable path remains disabled unless explicitly enabled by trusted server-side configuration. Request-body and task-input values are never owner approval.
- Keep durable handlers behind a fixed server-side allowlist. Never accept caller-supplied handler functions or expand the allowlist implicitly.

## Target execution lifecycle

1. **Validate:** load the task and validate agent, task type, handler, permissions, policy, and owner approval.
2. **Claim:** atomically acquire a fresh lease. If claim fails, do not invoke the handler.
3. **Resume:** validate the persisted checkpoint and select the next incomplete versioned stage.
4. **Execute bounded work:** run one bounded stage with a cancellation signal. Long-running work must be split into resumable stages or use a lease-renewal strategy proven compatible with the Worker lifetime.
5. **Checkpoint:** persist stage output/reference and the next stage marker using the current lease fence.
6. **Fan out:** create a deterministic plan and atomically commit parent progress plus child/event/outbox records.
7. **Complete:** persist final output with the fenced completion operation. Never fall back to legacy completion after a fence rejection.
8. **Classify failure:** persist a fenced retry, reconciliation, or dead-letter outcome. Store only safe diagnostic details.
9. **Dispatch:** claim outbox events, publish with the downstream idempotency key, then acknowledge using the current outbox lease. Retry or dead-letter within bounded policy.
10. **Consume:** validate the dispatch envelope, load trusted dispatch identity from durable state, reserve/renew the inbox lease, execute the trusted task, and acknowledge only a verified terminal outcome.

## Integration sequence

### Integration 0 — maintain the current narrow slice

- Keep the durable allowlist restricted to the eight reviewed task types listed in the current-state baseline; any further expansion requires a task-specific handler, checkpoint, authorization, and crash-window review.
- Keep the legacy path as the default unless trusted server-side configuration explicitly selects the durable path.
- Prove that the durable and legacy paths cannot claim the same task concurrently.
- Document the precise runtime flag, allowlist, supported task types, and rollback behavior without exposing secrets.

### Integration 1 — isolated adapter and crash-window tests

- Exercise the durable executor against the repository's D1 migration fixture and transaction-backed test adapter.
- Prove single-winner claims, heartbeat renewal, stale-lease rejection for every write operation, checkpoint validation, cancellation, and lease-loss behavior.
- Prove duplicate fan-out, request-fingerprint conflicts, parent/child atomicity, and rollback when the parent fence is invalid.
- Prove outbox redelivery, inbox deduplication, duplicate queue messages, consumer crash before/after downstream acceptance, and retry exhaustion.
- Prove that authorization denial and missing owner approval produce no handler side effect.
- Prove that legacy rows are never automatically reclaimed.

### Integration 2 — further expand the durable task allowlist

- The current eight-task allowlist is a bounded initial slice, not approval to migrate every production workflow.
- Add one task type or a tightly related group only after its handler is deterministic or safely resumable and has a versioned checkpoint contract.
- Define its agent role, task schema, handler behavior, stage keys/versions, external side effects, budget reservation, and recovery classification.
- Keep paid generation, publishing, external communication, and other sensitive operations excluded until their specific reconciliation and approval behavior is tested.
- Do not route the full production workflow through the durable executor merely because the current deterministic stages pass their tests.

### Integration 3 — migrate workflow fan-out

- Migrate one workflow at a time from legacy child creation to deterministic atomic fan-out.
- Specify the child request schema, idempotency scope/key, fingerprint inputs, event identity, and outbox deduplication identity.
- Prove replay cannot create duplicate logical children and a stale parent cannot commit any child/event/outbox record.
- Retain a single authoritative execution path per task; never run legacy and durable claims concurrently.

### Integration 4 — activate Queue and recovery infrastructure

- Keep Queue bindings, consumer deployment, scheduled recovery, and dispatcher scheduling as separate infrastructure changes.
- Before activation, validate the target non-production D1 schema, Queue configuration, message retention/retry behavior, inbox/outbox leases, observability, and dead-letter inspection.
- Require explicit owner approval before adding or changing Cloudflare Queue bindings, scheduled triggers, feature activation, remote D1 migrations, or deployment.
- Test duplicate delivery, delayed delivery, consumer restart, publisher timeout after downstream acceptance, and acknowledgement loss.
- Do not treat an outbox claim or Queue acknowledgement as proof that the task's business operation completed.

### Integration 5 — controlled cutover

- Compare legacy and durable behavior in isolated non-production using representative tasks and failure injection.
- Reconcile the actual target D1 schema before any migration; do not assume checked-in migration files fully describe Production.
- Require explicit owner approval for Production D1 migration, Worker binding changes, Queue activation, feature activation, or deployment.
- Define rollback and task ownership rules before cutover. Never allow both execution paths to claim the same task.
- Keep ambiguous external outcomes in reconciliation rather than retrying them automatically.

## Required test matrix

| Scenario | Required result |
|---|---|
| Two workers claim one queued task | Exactly one obtains a valid lease |
| Lease expires and another worker reclaims | All stale-worker writes are rejected |
| Heartbeat fails during handler execution | Handler is aborted; no completion is committed |
| Worker crashes before first checkpoint | No progress is inferred; policy decides retry or reconciliation |
| Worker crashes after checkpoint | Resume starts at the next incomplete compatible stage |
| Checkpoint schema/version is invalid | Fail closed and require reconciliation |
| Fan-out request is submitted twice | One logical child per deterministic identity |
| Same idempotency key with changed request | Hard conflict; no mutation |
| Parent lease expires during fan-out | No child/event/outbox rows are committed |
| Outbox publish times out after downstream acceptance | Retry remains deduplicated downstream |
| Duplicate Queue message arrives | Inbox deduplication prevents duplicate execution |
| Consumer crashes before inbox completion | Message remains retryable; lease recovery is safe |
| Provider result is ambiguous | Reconciliation; no blind paid retry |
| Legacy row is encountered | No automatic reclaim or retry |
| Authorization or owner approval denies execution | No handler side effect occurs |
| Durable flag or required binding is absent | Durable path remains disabled/fails closed |

## Explicitly out of scope

- Broad migration of all existing agent task types.
- Automatic recovery of legacy `processing` rows.
- Exactly-once external side effects.
- Enabling Queue bindings, scheduled recovery, or production dispatcher schedules in this documentation change.
- Adding or applying database migrations.
- Modifying Production D1, Worker configuration, secrets, or feature flags.
- Enabling paid AI providers, publishing, or external communications.
- Production cutover before isolated integration and crash-window tests pass.

## Exit criteria

The next runtime integration change may proceed only when the exact target task type has a testable adapter contract, every state mutation is fenced, crash-window tests prove safe resume and atomic fan-out where applicable, duplicate delivery is deduplicated, and authorization/budget protections are preserved. Queue activation and Production cutover remain separately approval-gated.


## Monotonic Queue inbox lease renewal

- A live inbox reservation may be renewed only when the proposed expiry is equal to or later than its currently persisted expiry.
- A shorter renewal is rejected without changing the lease token, expiry, or reservation attempt count.
- The SQL update checks the existing expiry and proposed expiry atomically with the event, task, idempotency, state, token, and unexpired-lease fences.
- This prevents delayed or inconsistent heartbeat calculations from shortening a consumer's live reservation and allowing premature duplicate processing.
- The local SQLite inbox-store test proves shorter renewals are rejected and a subsequent valid extension succeeds.


### Outbox retry scheduling boundary

- The dispatcher independently validates the retry timestamp returned by its injected policy.
- A retry must be scheduled at least one second after the observed transport-failure settlement time and no more than fifteen minutes after it.
- Past, immediate, invalid, or overlong retry timestamps are rejected; the current outbox lease remains fenced until its normal expiry rather than releasing work into an uncontrolled retry loop.
- The 15-minute ceiling matches the current bounded Nonprod exponential-backoff policy and is enforced at the shared dispatcher boundary, not only by a caller.


### Monotonic Queue inbox heartbeat timestamps

- Every active inbox reservation persists its latest accepted heartbeat timestamp.
- A renewal is accepted only when its observed timestamp is equal to or later than the persisted heartbeat timestamp, and its proposed expiry does not shorten the current live expiry.
- The timestamp comparison and lease update occur in one SQL statement under the event, task, idempotency, state, token, and unexpired-lease fences.
- The additive migration backfills active reservations from their original receipt timestamp; completed inbox records clear the heartbeat field.
- A clock rollback or delayed out-of-order heartbeat is rejected without changing lease expiry, heartbeat, token, or attempt count.


### Queue acknowledgement requires persisted terminal task state

- A Queue consumer may complete its durable inbox reservation only after the executor reports successful execution or returns a task whose persisted status is `completed` or `failed`.
- An execution reason alone is not terminal evidence. Authorization denials, missing owner approval, disabled agents, unavailable capabilities, handler gaps, and task-type mismatches can leave the durable task in `queued`.
- When the task remains non-terminal, the consumer must leave the inbox reservation uncompleted and the Queue message retryable. It must not silently acknowledge the dispatch and strand a queued task.
- The consumer test matrix covers every known pre-claim denial reason against a queued task and separately verifies that completed/failed task states are acknowledged.
