# Owner Manual Resume: Atomic Commit Contract

## Status and scope

The owner-only authorization issuance, revocation, and atomic commit paths are implemented. Authorization is short-lived and bound to a fresh, trusted recovery inspection. The commit path consumes that exact authorization and transitions only the eligible task to queued state while appending its lifecycle event, dispatch outbox row, and immutable audit receipt.

This is a persistence boundary only. The commit route does not claim a task lease, publish Queue messages, invoke a task handler, or call a provider. Queue publication remains the responsibility of the existing outbox relay, and execution remains the responsibility of the trusted durable executor.

## Atomic commit boundary

The commit persists all of the following in one D1 batch/transaction:

1. Conditionally consume the exact owner authorization, checking owner, task, scope, expiry, revocation, unused state, and persisted inspection digest.
2. Conditionally transition the exact inspected task snapshot, including task ID, agent role, task type, status, recovery state, lease generation, attempt count, update timestamp, recovery transition identity, lease state, and checkpoint absence.
3. Recheck effect identities/states/generations/timestamps and exact resolution-receipt identities in SQL predicates.
4. Reject active reconciliation leases and unresolved approvals in the same conditional task predicates.
5. Append one immutable task lifecycle event correlated to the authorization.
6. Insert one dispatch outbox row linked to that event, with deterministic deduplication identity.
7. Append the immutable authorization-consumption audit receipt.

The batch is all-or-nothing. A lost response after a committed batch is recovered by querying the durable transition receipt; replay must not create a second transition or dispatch intent. Inconsistent row counts or post-commit identity checks fail closed.

## Fingerprint and authorization binding

The versioned owner manual-resume inspection fingerprint is included in the canonical inspection digest persisted with the authorization. Issuance computes the digest from a fresh server-side D1 inspection. Commit reloads the inspection and recomputes the same digest before attempting the atomic batch.

Observation-time-only changes are excluded from snapshot identity; freshness remains a separate policy check. Any relevant snapshot change changes the fingerprint/digest and prevents the prior authorization from being consumed. The fingerprint is not accepted from the client and is not authorization by itself.

The fingerprint/digest comparison is complemented by SQL-level conditional predicates for mutable database state. A preflight or earlier read is advisory and cannot replace the commit-time predicates.

## Queue and execution boundary

- Queue publication remains outside the D1 transaction and is performed only by the existing outbox relay.
- Outbox delivery is at-least-once. The stable outbox dedupe key/event identity is forwarded to the Queue consumer.
- The existing durable inbox deduplicates duplicate delivery before task execution.
- The manual-resume commit route never directly claims a task lease, invokes the durable executor, calls a model/provider, or publishes a Queue message.
- The normal durable executor remains responsible for its allowlist, agent authorization, budget checks, lease acquisition, fencing generation, and execution.
- The transition response does not expose lease tokens, task payloads, provider data, or sensitive evidence.

## Fail-closed policy

The policy allows only explicitly registered task/agent combinations with remaining attempt budget, no checkpoint continuation requirement, complete verified effect evidence, safe effect states, exact resolution receipts, no active task or reconciliation lease, and no unresolved approval. Unknown task states, effect states, incomplete evidence, stale snapshots, and unavailable policy configuration deny.

The task attempt count is not reset or incremented by the manual-resume transition. A checkpoint is not resumed by this path; task types requiring checkpoint continuation remain denied until their own versioned continuation contract is implemented.

## Required verification

- Local D1 integration tests run the real batch statements and prove all-or-nothing behavior.
- Concurrent commits produce exactly one terminal authorization outcome and at most one task transition/event/outbox intent.
- Response-loss replay returns the original durable receipt without duplicate event or outbox rows.
- Duplicate Queue delivery is deduplicated by the existing inbox.
- Stale task snapshots and audit insertion failures roll back authorization consumption and all other writes.
- Unsafe effect states, active leases, pending approvals, exhausted attempts, invalid executor allowlist, and checkpoint drift fail closed.
- No remote D1 migration, Worker deployment, Queue/Cron activation, or paid provider call is part of these tests.

## Relationship to existing architecture

The implementation reuses append-only agent_task_events, deduplicated agent_task_outbox, the outbox relay, Queue inbox, lease fencing, side-effect journal, reconciliation commits, and owner manual-resume authorization records. It does not create a parallel dispatch mechanism or reinterpret reconciliation approvals as resume authorization.

## Rollout boundary

The code and local integration tests may be merged independently of runtime rollout. Any remote D1 migration, Cloudflare runtime configuration change, Worker deployment, Queue/Cron activation, or provider execution remains a separate owner-controlled action.
