# Durable Executor Side-Effect Journal Runtime Boundary

## Scope

The allowlisted durable executor now exposes a narrow, lease-fenced effect journal API to its trusted server-side task handler. The executor remains disconnected from HTTP routes, Queue bindings, scheduled triggers, and Worker entrypoints.

## Handler contract

The handler receives `context.effects` with these operations:

- `prepare`: persist a stable logical operation identity and request fingerprint while the current execution lease is valid.
- `beginDispatch`: persist `prepared -> dispatching` before the handler calls an external system.
- `markApplied`: record an authoritative successful result and optional provider operation ID.
- `markNotApplied`: record an authoritative result proving the operation was not applied.
- `markUnknown`: record an ambiguous outcome requiring reconciliation.

Every operation is fenced by the executor's task ID, lease token, and lease generation. Lease credentials are held in the executor closure and are not exposed to the handler. Reconciliation transitions are deliberately not exposed through this API.

Handlers must check each transition result and must not call a provider unless `beginDispatch` reports `transitioned: true`. The provider must receive a stable idempotency key where supported. This interface does not claim exactly-once external effects.

## Failure and completion behavior

- Task completion is rejected while any effect remains `prepared`, `dispatching`, or `unknown`.
- If a handler throws or returns without resolving a dispatched effect, the executor attempts to convert its `dispatching` effects to `unknown` under the same lease fence before quarantining the task as `failed / awaiting_reconciliation`.
- If the execution lease has already been lost, the executor does not write through a stale lease; the unresolved journal evidence remains available to the existing recovery path.
- An `applied` effect is terminal for that logical operation and is not automatically repeated.
- A task already quarantined or completed is not re-executed on Queue redelivery.

## Verification

The file-backed SQLite executor integration tests cover:
- a dispatch intent followed by interruption, durable normalization to `unknown`, process restart, and refusal to replay the handler;
- successful effect confirmation before task completion;
- rejection of task completion when dispatch remains unresolved, followed by quarantine.

The tests use synthetic provider metadata only. They do not make provider calls, access remote D1, publish live Queue messages, activate triggers, modify secrets or flags, or deploy a Worker.

## Activation boundary

This is an executor API and local verification change only. It does not wire the API into production task handlers or activate any external side effect. Any provider-specific caller must separately define its stable operation key, canonical request fingerprint, provider idempotency behavior, budget/approval checks, and reconciliation evidence before use.
