# Durable Root Task Creation — Atomic Idempotency and Outbox Contract

## Status

Implementation is introduced behind the trusted server-side flags:
- `DURABLE_AGENT_EXECUTOR_ENABLED=true`
- `DURABLE_AGENT_ROOT_CREATE_ENABLED=true`

Neither flag is enabled by this change in Wrangler or Production. The legacy creation path remains unchanged while durable execution is disabled. When durable execution is enabled without the root-create capability flag, root creation fails closed with HTTP 409.

## Request contract

The owner-admin `POST /api/agent-tasks` route requires an `Idempotency-Key` header while both flags are enabled. The key is scoped to `owner-admin-api-v1`; it is not a cross-tenant identity contract. A future multi-tenant API must derive the scope from authenticated tenant/client identity rather than trusting a request-body value.

- Same scope, key, and immutable task request: return the existing task without creating another task, event, or outbox row.
- Same scope and key with a different immutable request fingerprint: return HTTP 409.
- Missing, blank, or oversized key: return HTTP 400.
- `taskType` must be present in the server-side `DURABLE_AGENT_TASK_ALLOWLIST`, and `agentId` must exactly match the agent assigned to that task type. Unsupported task types and agent mismatches return HTTP 400 before any database write.
- The allowlist is the durable executor boundary, not a general task catalog. Restricted paid-generation task types remain excluded; execution-time authorization and owner-approval checks still run independently.
- Task creation, initial `task_created` event, and `agent_task_dispatch` outbox row are written in one D1 batch.
- The event ID and outbox dedupe key are deterministic hashes of the scoped idempotency identity.
- Outbox payload contains only version, task ID, and event ID.
- Post-batch reads verify the task, event, and outbox tuple before returning success.

## Delivery and safety

Queue/outbox delivery remains at-least-once. This contract does not claim exactly-once network delivery; consumers must deduplicate by the stable event identity. No queue publication, task execution, AI call, paid provider call, migration, Worker deployment, or production flag activation is performed by root task creation.

The existing legacy path remains available only when durable execution mode is disabled. The atomic root path is separately gated so the implementation can be validated before any rollout activation.

## Validation requirements

- SQLite/D1-compatible tests verify atomic task/event/outbox creation.
- Repeated identical requests create one logical task and one event/outbox pair.
- Fingerprint conflicts are rejected.
- Event identity collisions do not create a root task.
- The route requires the idempotency header and returns a stable replay response.
- No test invokes AI or paid providers.
