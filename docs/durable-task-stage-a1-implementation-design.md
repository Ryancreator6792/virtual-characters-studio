# Durable Task Recovery — Stage A1 Implementation Design

Status: proposed design; no runtime or database changes in this document.

Baseline:
- Main commit: `da523c367e514781fc24040ee5c7625f7bf1ebd7`
- PR #55 and PR #56 establish the repository-search/source-audit baseline.
- Existing consumers depend on legacy task states: `queued`, `processing`, `completed`, `failed`.
- Production D1, Worker bindings, Queues, secrets, and feature flags remain untouched until separately reviewed and explicitly approved.

## Goals and invariants

1. Survive browser, network, Worker, and process interruption without losing the durable task record.
2. Prevent duplicate task creation and duplicate child fan-out when callers or queue deliveries are repeated.
3. Prevent an expired or superseded worker from committing a result after a newer worker has reclaimed the task.
4. Revalidate agent capability, task type, owner approval, budget, and provider policy on every attempt.
5. Never blindly repeat an external side effect whose outcome is unknown.
6. Preserve existing task readers and status vocabulary during an additive compatibility rollout.
7. Keep Production migration and activation separate from implementation and non-production validation.

## Proposed additive data model

Extend `agent_tasks` additively (exact SQL and backfill to be validated against the checked-in migration conventions):
- `idempotency_key` nullable initially; unique within a documented caller/tenant scope.
- `request_fingerprint` for detecting key reuse with a different payload.
- `lease_owner`, `lease_expires_at`, `heartbeat_at`.
- `fencing_token` monotonically increased on each successful claim/reclaim.
- `next_attempt_at`, `last_error_class`, `recovery_state`.
- `checkpoint_json` or a normalized checkpoint reference, size-bounded and versioned.

Add durable supporting tables:
- `agent_task_events`: append-only lifecycle and recovery events with correlation IDs.
- `agent_task_outbox`: task-ready / task-transition messages committed in the same D1 batch as state changes.
- `agent_task_inbox` or equivalent delivery-deduplication ledger for consumer idempotency.
- `agent_task_effects`: per-stage external-effect intent/result records, keyed by stable operation identity.
- A dead-letter/quarantine representation with reason, retry classification, and operator disposition.

All new tables and columns are additive. Do not rename/drop legacy columns or reinterpret legacy statuses in the first rollout.

## Lifecycle and concurrency

- Creation: validate authorization and payload, compute canonical fingerprint, then atomically insert task + initial event + outbox record. Same key/same fingerprint returns the existing task; same key/different fingerprint returns conflict.
- Claim: conditional update only when queued/due or lease expired; increment fencing token and attempts, set owner/expiry/heartbeat, and emit event/outbox atomically.
- Heartbeat: update only when task ID, lease owner, and fencing token match and the lease has not been superseded.
- Checkpoint: persist versioned checkpoint only under the current fencing token.
- Complete/fail/retry: require matching current fencing token. A stale worker must receive a conflict and must not mutate task state or publish outputs.
- Reconcile: a scheduled/queue-driven bounded worker finds expired leases and due retries, revalidates policy, then safely requeues or quarantines.
- Child fan-out: stable child idempotency keys derived from parent + stage + child identity; parent checkpoint and child/outbox creation committed atomically where D1 permits.

## Retry and external side effects

Classify failures as transient, permanent, policy-blocked, budget-blocked, and outcome-unknown.
- Transient: bounded exponential backoff with jitter and a maximum attempt/deadline.
- Permanent: terminal failure with a structured reason.
- Policy/budget blocked: pause for owner/operator action; never bypass approval.
- Outcome unknown: reconcile provider state using provider operation IDs where available; otherwise quarantine for explicit review instead of blindly retrying.
- For generation, publishing, messaging, purchases, and other side effects, require a stable effect key and persist intent before invocation. Only claim exactly-once behavior when the downstream provider supports an idempotency contract.

## Compatibility rollout

1. Build migration and store helpers behind disabled-by-default capability flags.
2. Add dual-write of legacy state plus new event/outbox records in non-production only.
3. Adapt readers to tolerate optional new fields while continuing to read legacy states.
4. Enable idempotent creation and fenced claim/complete paths in isolated tests.
5. Add recovery dispatcher and queue delivery only after at-least-once and duplicate-delivery tests pass.
6. Production rollout requires separate migration rehearsal, data backup/rollback plan, owner approval, and explicit deployment approval.

## Required tests

- Same idempotency key + same payload returns one task; different payload conflicts.
- Concurrent duplicate creation yields one logical task.
- Two workers race to claim; only one valid lease/fencing token wins.
- Expired lease is reclaimable; old worker cannot heartbeat, checkpoint, complete, fail, or emit outputs.
- Worker/process interruption at every boundary (create, claim, checkpoint, provider call, child creation, completion) is recoverable.
- Duplicate queue/outbox delivery is harmless.
- Parent/child fan-out retry creates no duplicate descendants.
- Backoff, max attempts, deadlines, permanent failures, and quarantine work deterministically.
- Owner approval remains default-deny and is revalidated on every attempt.
- Budget reservations and provider usage cannot be double-charged by duplicate delivery.
- Existing task history, queue, dashboards, allocation, Observer, and budget audit readers remain compatible.
- No test writes to Production D1 or invokes paid providers.

## Explicit non-goals for this stage

- No Production D1 migration or data mutation.
- No Queue provisioning or binding changes.
- No Worker deployment, secret changes, or enabling paid providers.
- No automatic retry of the existing legacy image job until it is independently diagnosed.
- No claim that browser-side retry alone provides durability.

## Open design decisions before implementation

- Confirm the canonical caller scope for idempotency keys (owner, project, agent, or API client).
- Choose normalized checkpoint table vs bounded JSON based on real workflow checkpoint shapes.
- Determine whether Cloudflare Queues are the first dispatcher or whether a D1-polled dispatcher is required for the initial non-production proof.
- Define provider-specific reconciliation contracts and outcome-unknown handling per effect type.
- Confirm migration naming/order and D1 batch/transaction guarantees against current repository conventions.
