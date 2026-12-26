# Durable Outbox Process-Restart Contract

## Delivery guarantee

The durable outbox provides **at-least-once delivery**, not exactly-once external side effects. A publisher can successfully hand an event to a receiver and then lose its lease or process before the delivery acknowledgement is committed. After the lease expires, another dispatcher may publish the same logical event again.

The stable `dedupe_key` is therefore part of the receiver-facing contract. A transport adapter must forward it unchanged as the downstream idempotency key, and the receiver must durably deduplicate repeated requests for the same logical operation.

## Restart and redelivery invariants

- The outbox row and its stable event and deduplication identities survive process termination.
- A delivery lease is temporary ownership, not proof that the receiver did or did not accept the event.
- A new dispatcher may reclaim an expired delivery lease and increment the attempt count.
- Redelivery preserves the original event ID, payload, event type, and deduplication key.
- A stale publisher cannot acknowledge or release a lease after ownership has moved to a later attempt.
- A successful acknowledgement clears the lease and records the delivery timestamp.
- An ambiguous publish outcome must not be described as a confirmed failure; duplicate delivery is handled by downstream idempotency.

## Validation boundary

`tests/agent-task-outbox-process-restart-sqlite.test.mjs` proves isolated outbox lease recovery, stable redelivery identity, stale-ack rejection, and terminal delivery state across a file-backed SQLite reopen.

`tests/trusted-agent-task-outbox-process-restart-e2e.test.mjs` exercises the complete root-task creation, outbox publisher, process restart, retry, trusted Queue consumer, and inbox deduplication path against the same reopened file-backed SQLite database. It verifies that two accepted deliveries of one logical event produce one completed task execution.

Both tests are local repository proofs using synthetic Queue producers. They do not contact a live Queue or external receiver, prove a provider's idempotency implementation, activate a scheduled dispatcher, alter Cloudflare resources, or authorize deployment.


## Consumer process-restart recovery

`tests/trusted-agent-task-outbox-process-restart-e2e.test.mjs` also simulates a consumer process stopping after the durable task completion commits but before the inbox acknowledgement is persisted. The test closes and reopens the same file-backed SQLite database, waits for the inbox lease to expire, and redelivers the same message.

The restarted consumer reclaims the inbox reservation, observes that the durable task is already terminal, and completes the inbox without invoking the task handler a second time. The task attempt count remains one while the inbox reservation attempt count advances to two.

This proves the local executor/inbox crash boundary and its recovery behavior. It does not prove live Queue delivery, provider-side idempotency, external side-effect reconciliation, or remote deployment.


## Consumer crash before task execution

The end-to-end restart test also covers process loss immediately after the Queue consumer has durably reserved its inbox lease but before it claims or executes the durable task. The test closes and reopens the same file-backed SQLite database, advances beyond the inbox lease expiry, and redelivers the original message.

The restarted consumer reclaims the inbox reservation and executes the still-queued task once. The assertions require the task attempt count and handler execution count to remain exactly one, while the inbox reservation attempt count advances to two and reaches the processed state.

This is a local crash-boundary proof. It does not exercise a live Queue, remote D1, Worker deployment, scheduled trigger, or external provider side effect.


## Inbox lease loss during active task execution

The end-to-end restart test also covers loss of the Queue inbox lease while the durable task handler is already running. A failed inbox heartbeat aborts the consumer signal, which is propagated into the fenced durable executor. If the handler outcome is interrupted or ambiguous, the executor moves the task to `failed / awaiting_reconciliation` rather than scheduling an automatic retry.

After reopening the same file-backed SQLite database and allowing the inbox lease to expire, redelivery may reclaim and settle the inbox. It must observe the quarantined task as terminal for Queue acknowledgement purposes and must not invoke the handler again. The task attempt and handler invocation counts remain one; the inbox attempt count advances to two.

This local proof validates the interaction between inbox lease fencing, cancellation propagation, durable task quarantine, and restart redelivery. It does not resolve an external provider outcome, prove exactly-once side effects, contact a live Queue, access remote D1, or authorize automatic reconciliation or deployment.
