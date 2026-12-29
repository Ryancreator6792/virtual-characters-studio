# Nonprod Duplicate Queue Delivery — Execution Runbook

## Scope and approval

This workflow performs one manually dispatched, bounded Nonprod experiment. The owner has explicitly approved exactly two publishes of one immutable message envelope for a single synthetic read-only task: `system_observer / agent_registry_snapshot`.

The workflow is restricted to `main` and the existing protected `vcs-agent-queue-smoke-nonprod` environment. Its approval gate and the exact confirmation phrase are both required. This approval does not authorize deploying or changing a Worker, attaching a Queue consumer, enabling a cron/outbox dispatcher, Production changes, paid providers, or external communications.

## Fixed resources

- Cloudflare account: `a1e4daaab4f7530b73066d440323d390`
- D1: `vcs-agent-queue-nonprod` / `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Queue: `vcs-agent-task-dispatch-nonprod` / `3cf20668c6ad4f439e8e245fc44b9d4e`
- Consumer: `vcs-agent-queue-consumer-nonprod`

No identifiers, agent roles, task types, payloads, or message counts are accepted from workflow inputs. The account ID is pinned in the runner and is used in every Cloudflare API path. D1, Queue, consumer, and zero-backlog identities are checked before writes.

## Execution

1. Dispatch `VCS Nonprod Duplicate Queue Delivery Smoke Test` from `main`.
2. Select the exact confirmation phrase `RUN_TWO_IDENTICAL_NONPROD_QUEUE_DELIVERIES`.
3. Approve the protected `vcs-agent-queue-smoke-nonprod` environment when GitHub requests it.
4. The runner verifies fixed resource identities, attached consumer, zero Queue backlog, schema, unique indexes, and four reviewed synthetic baseline rows before any D1 write.
5. It creates exactly one run-scoped task, event, and outbox row in one D1 batch. The outbox JSON payload is constructed from the persisted task and event identities and must contain exactly `version`, `taskId`, and `eventId`, matching the production Queue consumer contract.
6. Before publishing, it parses and validates the persisted payload identity. It claims the outbox once and publishes the same immutable, consumer-compatible envelope exactly twice, sequentially. There is no third publish and no automatic retry after an ambiguous result.
7. It acknowledges the outbox only after both publish requests return successfully, then polls only the exact task/event identity for a bounded period.
8. It requires one task, one event, one outbox row, one inbox row, task status `completed`, task `attempts = 1`, inbox `processed / executed`, and outbox `delivered`.

The workflow prints the two publish response summaries and final read-only counts. It never prints the API token or lease token.

## Stop / recovery rules

- Any preflight mismatch aborts before writes or publishes.
- A transport error, timeout, or lost acknowledgement after either publish is ambiguous. Do not rerun the workflow or resend to repair it; preserve the run logs and inspect the exact D1/Queue evidence first.
- If attempts exceed one, any durable identity count exceeds one, a terminal non-success state appears, or the bounded observation window expires, stop and preserve evidence. Do not reset or delete test rows.
- If the consumer is not attached, stop. Do not deploy it under this approval; consumer deployment requires separate explicit owner approval because it activates Queue consumption.

## What a pass proves

A pass demonstrates that this specific read-only observer task converges under two identical Queue deliveries to one task execution and one durable inbox identity. It does not prove general outage recovery, Worker interruption recovery, retry exhaustion, dead-letter operations, paid-provider reconciliation, or Production readiness. Queue delivery remains at-least-once; the design relies on durable idempotency, not a claim of exactly-once delivery.
