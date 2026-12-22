# Journal-Derived Atomic Recovery Integration

## Scope

This standalone adapter joins the existing durable side-effect journal, agent-registry retry policy, and atomic task-transition plus audit primitive.

It is deliberately not wired to the recovery coordinator, HTTP routes, Queue, Cron, Worker entrypoints, or Production. It does not call providers, execute tasks, or schedule work.

## Decision flow

1. Read the task identity and current processing lease.
2. Read the task's effect journal from D1; never accept a caller-supplied side-effect outcome.
3. Apply the registered agent's `maxRetries` policy and the existing expired-lease classifier.
4. Map safe outcomes to a bounded retry wait, ambiguous outcomes to `awaiting_reconciliation`, and exhausted attempts to `dead_letter`.
5. Commit the lease-fenced task transition, any required ambiguous-effect normalization, and the privacy-minimized recovery audit row through one D1 atomic batch.

The commit is fenced by task ID, agent role, lease token, lease generation, exact expiry timestamp, and attempt count. For `awaiting_reconciliation`, every `dispatching` effect is changed to `unknown` in the same transaction, after the task fence succeeds. The journal transition trigger appends the corresponding immutable effect event. A concurrent lease change produces no task/effect transition and no audit row. An audit insert failure rolls back task fencing, effect normalization, and audit persistence together.

## Safety boundary

- `prepared` is treated as not dispatched; `dispatching` and `unknown` require reconciliation.
- Any ambiguous journal record takes precedence over safe records.
- Expired `dispatching` effects are explicitly normalized to `unknown` atomically with task quarantine and audit persistence; they are never converted into retryable work.
- Retry count comes from the agent registry, not the caller.
- The adapter does not execute a retry; it only moves a safe task to `retry_wait`.
- No automatic trigger, runtime wiring, remote migration, or Production change is included.

## Verification

SQLite integration and process-restart tests cover safe prepared-state retry, forged caller-outcome rejection, atomic `dispatching` → `unknown` normalization with append-only event evidence, registry retry exhaustion, stale-lease fencing, and rollback of both task and journal changes when audit persistence fails.
