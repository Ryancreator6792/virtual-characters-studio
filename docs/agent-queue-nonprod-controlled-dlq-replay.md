# Controlled Nonprod Dead-Letter Queue Replay

## Purpose

Replay the two preserved messages from the exact Nonprod dead-letter Queue created by duplicate-delivery run `52557183093`. The replay reuses the original task, event, idempotency key, and payload. It does not create a new task.

## Fixed scope

- Account: `a1e4daaab4f7530b73066d440323d390`
- D1: `vcs-agent-queue-nonprod` (`436b1bbd-a360-40f4-9777-eb7c550e0c61`)
- Source Queue: `vcs-agent-task-dispatch-nonprod` (`3cf20668c6ad4f439e8e245fc44b9d4e`)
- DLQ: `vcs-agent-task-dispatch-nonprod-dlq`
- Consumer: `vcs-agent-queue-consumer-nonprod`
- Original run: `52557183093`
- Task: `108`
- Event: `evt_vcs_duplicate_52557183093`
- Idempotency key: `vcs-agent-queue-duplicate-delivery:52557183093`

## Required preflight

The runner fails closed unless all conditions hold:

1. Exact Nonprod D1 and source Queue identities match the fixed allowlist.
2. The expected consumer Worker is attached to the source Queue.
3. Source Queue backlog is zero and DLQ backlog is exactly two.
4. Migration `0008_monotonic_queue_inbox_heartbeats.sql` is recorded and `heartbeat_at` exists.
5. Task 108 is still queued, has zero attempts, and is in recovery state `ready`.
6. Its original dispatch event and delivered outbox row match the exact event and idempotency identities.
7. No inbox record exists.
8. A read-only Queue peek returns exactly two distinct message references whose JSON envelopes are identical and match the original D1 payload.

## One-time replay protocol

1. The runner peeks the DLQ without leasing, acknowledging, purging, or changing its messages.
2. Before any publication, it inserts an append-only `queue_dlq_replay_started` event into the existing task event ledger. The deterministic event ID is a permanent one-time fence. A second workflow attempt is refused.
3. The exact original envelope is pushed twice to the source Queue, sequentially. The runner never retries an ambiguous HTTP publish.
4. Each accepted publish is recorded as a separate append-only audit event.
5. The runner polls D1 and succeeds only when Task 108 is completed with exactly one task attempt, one processed inbox identity, outcome `executed`, and the original outbox still delivered.
6. A final append-only completion event records the verified result.

## Safety boundaries

- Manual `workflow_dispatch` only, on `main`, behind `vcs-agent-queue-smoke-nonprod`.
- Exact confirmation: `REPLAY_TWO_PRESERVED_NONPROD_DLQ_MESSAGES`.
- Nonprod only. No Production D1, Queue, Worker, or secrets are accessed.
- The original two DLQ messages are preserved; no purge, ack, or retry is performed against the DLQ.
- No Worker deployment, D1 migration, new task creation, paid provider, publishing, or external communication.
- The replay fence is append-only and cannot be reset by rerunning the workflow.
- If a publish response or later step is ambiguous, stop and preserve evidence. Do not rerun or resend; reconcile using the audit events, Queue metrics, and D1 inbox/task state.

## Expected success evidence

- Two accepted source Queue publish responses for the same immutable envelope.
- Task 108: `completed`, `attempts = 1`.
- One inbox row: `processed`, `outcome = executed`.
- Original outbox: `delivered`.
- Two original DLQ messages remain preserved.
- Audit events: replay started, publish 1, publish 2, replay completed.
