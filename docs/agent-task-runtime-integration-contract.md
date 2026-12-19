# VCS Agent Task Runtime Integration Contract

## Status and scope

This is the integration contract for connecting the durable task persistence primitives to the existing Agent Task Runtime. It is a design-only change: it does not alter task execution, migrations, Cloudflare bindings, feature flags, secrets, D1 data, or Production deployment.

The contract is based on the repository state at main commit `3f34f368583cc1a63532338eda0a5d75f93f2893`.

## Verified current-state findings

1. `src/agents/agent-task-runner.js` currently claims tasks through `claimAgentTask` from `agent-task-engine.js`, then completes or fails them through the corresponding legacy functions. It does not call the durable lease store.
2. The current runner executes a handler inside the HTTP request path. `src/agents/agent-task-run-route.js` invokes `runAgentTask` directly.
3. Workflow follow-up tasks are currently enqueued through `createAgentTask` in the runner. Child creation and parent completion are separate operations.
4. The durable lease, idempotency, atomic fan-out, and outbox modules exist as standalone persistence primitives; the current runner does not import them.
5. The outbox store implements at-least-once claim/ack/retry/dead-letter behavior. It does not itself deliver to Cloudflare Queues or execute tasks.
6. The checked-in `wrangler.jsonc` declares D1, R2, and Workers AI, but no Queue producer/consumer binding and no scheduled trigger.
7. Migration 0006 adds durable-task columns and indexes. Existing rows are classified as `legacy`; that state must not be interpreted as permission to retry or reclaim them.
8. The existing runtime has authorization and approval checks. Durable execution must preserve them; a valid lease is ownership of a task, not authorization to perform a sensitive capability.

## Non-negotiable invariants

### Ownership and fencing

- A durable execution attempt must begin with `claimAgentTaskWithLease`.
- The executor must retain the returned lease token and generation only in server-side execution state. They must never be returned by an API, logged, or included in client-visible task data.
- Every heartbeat, checkpoint, fan-out commit, completion, and failure write must be fenced by task ID, agent role, lease token, lease generation, and a non-expired lease.
- A stale executor must never overwrite a newer executor's state. A failed fenced write is a lost-ownership outcome, not permission to fall back to a legacy write.
- Lease expiry alone does not prove that an external provider operation did not happen.

### Recovery and retry

- Retry only failures classified as safe to retry by `classifyTaskFailure`.
- Ambiguous external side effects must transition to `awaiting_reconciliation`; do not blindly repeat paid generation, publishing, messaging, or other external effects.
- Retry delay must be bounded and use the existing jitter policy. Attempt caps must be enforced by persistence, not only by in-memory checks.
- Rows with `recovery_state = 'legacy'` remain excluded from automatic reclaim until individually reviewed and explicitly transitioned through a separately approved process.
- A checkpoint represents a committed stage boundary. Never infer that an uncheckpointed stage completed.

### Idempotent workflow fan-out

- Every child task must have a deterministic identity derived from parent task, stage, child agent, child task type, and contract version.
- The request fingerprint must bind the idempotency identity to the immutable child request. Reusing a key with a different fingerprint is a hard conflict.
- Parent stage transition, child task inserts, event rows, and outbox rows must be committed through `commitAtomicAgentTaskFanOut` as one D1 batch.
- Do not create a child with legacy `createAgentTask` and then separately complete the parent for workflows moved to durable execution.
- The outbox's `dedupe_key` must be propagated as the downstream delivery idempotency key. Delivery is at-least-once, not exactly-once.

### Authorization and budgets

- Existing agent identity, enabled-state, task-type, and `authorizeAgentTaskExecution` checks remain mandatory before claim and before any sensitive handler action.
- Durable ownership does not grant permission to use paid providers, publish, communicate externally, alter budgets, or bypass owner approval.
- Every paid provider operation must retain its existing budget reservation/settlement protections and have an explicit outcome classification for recovery.
- The rollout must fail closed when the durable-runtime flag or required binding is absent.

## Target execution lifecycle

1. **Validate:** load the task; validate agent, handler, task type, policy, and owner approval using existing authorization logic.
2. **Claim:** atomically claim with a fresh lease. If the claim fails, return a conflict without running the handler.
3. **Resume:** load the committed checkpoint and select the next incomplete, versioned stage. Do not restart completed stages.
4. **Execute bounded stage:** run one bounded unit of work. Long-running operations must either have a proven lease-renewal strategy compatible with the Worker lifetime model or be split into smaller resumable stages. A handler must not continue to commit after lease ownership is lost.
5. **Persist checkpoint:** write stage output/reference and the next stage marker using the current lease fence.
6. **Fan out:** when a stage creates children, build a deterministic fan-out plan and atomically commit parent-stage progress plus child/event/outbox rows.
7. **Complete:** write final output with `completeAgentTaskWithLease`. If the fence rejects the write, stop; never call the legacy completion method as a fallback.
8. **Classify failure:** use `classifyTaskFailure`; persist a fenced retry/reconciliation/dead-letter outcome. Preserve safe error details only; never expose provider secrets or sensitive payloads.
9. **Dispatch:** a separate dispatcher claims outbox rows, delivers using the downstream idempotency key, then fenced-acks. Failures release with bounded retry timing or dead-letter at the configured cap.

## Integration sequence

### Integration 0 — contract and adapter tests

- Keep the current HTTP runner unchanged.
- Add tests for the orchestration contract using the existing D1 migration fixture and transaction-backed adapter.
- Prove stale-lease rejection, duplicate child planning, fingerprint conflicts, parent/child atomicity, outbox redelivery, and ambiguous-side-effect reconciliation.
- Confirm the existing authorization checks cannot be skipped by selecting the durable path.

### Integration 1 — durable executor, no production cutover

- Introduce a separate durable executor module rather than replacing legacy behavior in-place.
- Reuse existing task handlers only through a narrow adapter that accepts a task plus a server-only execution context.
- The execution context carries the lease fence and exposes only fenced checkpoint/fan-out/finish operations.
- Initially support a small, explicitly allowlisted set of deterministic or otherwise safely resumable task types.
- Keep the durable executor unreachable from public routes and disabled unless an explicit server-side flag is set.

### Integration 2 — workflow fan-out migration

- Migrate one workflow at a time from legacy child enqueue helpers to deterministic atomic fan-out.
- For each workflow, specify stage key/version, child request schema, idempotency scope/key, and fingerprint inputs.
- Do not migrate a workflow until crash-window tests prove that replay creates no duplicate logical children and a stale parent cannot commit.

### Integration 3 — outbox delivery infrastructure

- Design and test a dedicated dispatcher/consumer contract before adding a Queue binding.
- Verify duplicate delivery, delayed delivery, consumer crash before ack, consumer crash after downstream acceptance, retry exhaustion, and dead-letter inspection.
- Add Queue bindings and scheduled recovery only in a separate infrastructure change with isolated non-production validation and explicit owner approval.
- Never treat an outbox claim as proof that a child task has executed.

### Integration 4 — controlled cutover

- Compare legacy and durable task behavior in isolated non-production.
- Reconcile the actual target D1 schema before any migration; do not assume migration files fully describe Production because schema drift has previously been documented.
- Require explicit owner approval for any Production D1 migration, Worker binding change, Queue activation, feature activation, or deployment.
- Keep legacy execution available as a deliberate rollback path only until durable execution is proven. Never let both paths claim the same task concurrently.

## Required test matrix

| Scenario | Required result |
|---|---|
| Two workers claim the same queued task | Exactly one obtains a valid lease |
| Worker A lease expires; worker B reclaims | A's heartbeat, checkpoint, fan-out, completion, and failure writes are rejected |
| Worker crashes before first checkpoint | Task follows safe retry/reconciliation policy; no assumed progress |
| Worker crashes after checkpoint | Resume begins at the next incomplete stage |
| Child fan-out is submitted twice | One logical child per deterministic identity |
| Same idempotency key, changed request | Hard conflict; no mutation |
| Parent lease expires during fan-out | No child/event/outbox rows are committed |
| Outbox delivery repeats | Consumer deduplicates using the provided idempotency key |
| Provider result is ambiguous | Task enters reconciliation; no blind paid retry |
| Legacy row is encountered | No automatic reclaim or retry |
| Durable flag or required binding is absent | Durable path remains disabled and fails closed |
| Authorization or owner approval denies execution | No handler side effect occurs |

## Explicitly out of scope

- Enabling Cloudflare Queues or Cron Triggers.
- Adding or applying a database migration.
- Modifying Production D1, Worker configuration, secrets, or feature flags.
- Enabling paid AI providers or external communications.
- Claiming exactly-once external side effects.
- Automatically recovering legacy `processing` rows.
- Replacing the current runner before the durable executor passes isolated integration tests.

## Exit criteria

The first runtime integration PR may proceed only when the adapter contract is testable without touching Production, the lease fence is enforced on every write path, and a crash-window test demonstrates atomic parent/child behavior. Queue delivery and Production cutover remain separate approval-gated phases.
