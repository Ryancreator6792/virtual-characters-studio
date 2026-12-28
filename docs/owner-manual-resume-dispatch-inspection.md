# Owner Manual-Resume Dispatch Inspection

## Purpose and route

The Owner Companion exposes a task-scoped, read-only view of dispatch-outbox delivery history created by the atomic owner manual-resume commit.

- Method: `GET`
- Path: `/api/companion/owner/manual-resume-dispatch-inspections/{taskId}`
- Authentication: verified Cloudflare Access owner identity.
- Source: `agent_task_outbox`, joined to the matching `owner_manual_resume_committed` event and task record.
- Bound: at most 20 rows plus one look-ahead row.

Task IDs must be positive safe integers in canonical decimal form. The query is scoped to the exact task and manual-resume event type; unrelated outbox activity is excluded.

## Data minimization

The response contains delivery state, attempt count, availability/creation/delivery timestamps, and a minimal task classification. It omits event IDs, authorization IDs, outbox deduplication keys, payloads, request fingerprints, lease credentials, provider data, and internal correlation identifiers.

## Safety

This is an inspection endpoint only. It performs SELECT-only reads and never claims or renews an outbox lease, publishes Queue messages, retries delivery, changes task state, invokes an executor/provider, or changes budget state. A `delivered` status describes outbox delivery only; it does not prove task execution or successful business completion. Unavailable or malformed storage fails closed with an unavailable response.
