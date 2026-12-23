# Durable Outbox Dead-Letter Audit Contract

## Scope

Terminal outbox transitions are recorded in the append-only `agent_task_events` ledger. This covers both paths:

- Scheduled cleanup of pending rows that have already reached the configured attempt cap, including expired final-attempt leases.
- A currently leased delivery that fails on its final permitted attempt.

## Atomicity and identity

The audit event insert and `agent_task_outbox.delivery_state = 'dead_letter'` update execute in one D1 batch. A partial commit is not accepted: if the audit insert fails (including a primary-key collision), the state transition is rolled back with it.

Each audit event uses a deterministic SHA-256-derived identifier scoped to the original outbox event:

`outbox_dlq_v1_<sha256("vcs-agent-task-outbox-dead-letter-v1:" + outboxEventId)>`

This keeps the audit ID within the existing 128-character event ID limit and gives a stable identity for the same outbox event. The original outbox event ID is also stored as `correlation_id`.

## Event payload

- `event_type`: `outbox_dead_lettered`
- `correlation_id`: original outbox event ID
- `details_json`: original outbox event ID, exact attempt count, and terminal reason `max_attempts_exhausted`
- `created_at`: timestamp supplied by the trusted dispatcher clock

No lease token or other secret is written to the audit event.

## Concurrency and bounded work

The cleanup path processes at most 10 exhausted rows per claim pass. Each row is rechecked inside the atomic batch using its current state and expiry fence. Concurrent cleanup passes therefore cannot create duplicate terminal audit events or retire a row based on stale eligibility. Remaining rows are handled by subsequent dispatcher passes.

A digest source and D1 atomic batch support are required when a terminal transition is actually due. If either is unavailable, the operation fails closed and the outbox row is not moved to `dead_letter`.

## Validation

Local SQLite/D1-adapter tests cover pending and expired-lease exhaustion, final-attempt transport failure, exact attempt-count recording, duplicate/concurrent cleanup, and audit-ID collision rollback. No live Queue publication, scheduled trigger, remote migration, Worker deployment, or production activation is part of this change.
