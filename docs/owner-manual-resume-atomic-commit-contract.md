# Owner Manual Resume: Atomic Commit Contract

## Status and scope

This document defines the safety boundary for the next manual-resume implementation stage. The existing owner-only issuance, consumption, and revocation flows manage a short-lived authorization receipt. Consumption is not task resumption: it does not change task state, create dispatch intent, acquire a lease, publish a Queue message, or invoke a provider.

This is an architecture contract only. It adds no runtime route, permission, migration, task mutation, queue publication, or provider execution.

## Required atomic commit boundary

A future manual-resume operation must commit all of the following in one D1 batch/transaction:

1. Conditionally consume the exact owner authorization, checking owner, task, scope, expiry, revocation, unused state, and the persisted inspection digest.
2. Conditionally transition the exact inspected task snapshot. The commit-time predicate must recheck task ID, status, recovery state, lease generation, update timestamp, and recovery transition identity; no caller-supplied snapshot is trusted.
3. Append one immutable task lifecycle event that identifies the manual-resume transition and correlates it to the authorization.
4. Insert one dispatch outbox row linked to that event, with a deterministic deduplication identity derived from the authorization/task transition.
5. Append the immutable authorization-consumption audit receipt.

The batch must be all-or-nothing. A lost response after a committed batch must be recoverable by querying the durable transition receipt; replay must not create a second transition or dispatch intent. If any required row count or post-commit identity check is inconsistent, fail closed and do not report success.

## Queue and execution boundary

- Queue publication must remain outside the D1 transaction and be performed only by the existing outbox relay.
- Outbox delivery is at-least-once. The stable outbox dedupe key/event identity must be forwarded to the Queue consumer.
- The existing durable inbox must deduplicate duplicate delivery before task execution.
- The manual-resume route must never directly claim a task lease, invoke the durable executor, call a model/provider, or publish a Queue message.
- The normal durable executor remains responsible for its allowlist, agent authorization, budget checks, lease acquisition, fencing generation, and execution.
- The transition response must not expose lease tokens, task payloads, provider data, or sensitive evidence.

## Commit-time safety predicates

The eventual implementation must prove, inside the same atomic transaction, that:

- The owner authorization is still active, unexpired, unrevoked, unused, and bound to the exact task and inspection digest.
- The task still matches the inspected snapshot and has no active execution lease. A stale lease token must never be revived.
- Recovery evidence remains valid at commit time, not only during an earlier read.
- No effect remains in an ambiguous or unsafe state: prepared, dispatching, unknown, applied, or reconciled_applied. An effect may be considered retry-safe only when its durable evidence proves it was not applied, including a valid reconciled_not_applied resolution where reconciliation was required.
- No active reconciliation lease or unconsumed/unrevoked approval can race the transition.
- The task type and assigned agent remain eligible for the durable executor.
- Attempt limits and checkpoint/stage semantics are explicitly enforced; manual authorization must not silently reset retry counters or bypass executor limits.

These checks must be repeated in SQL predicates or equivalent transactionally fenced statements wherever a concurrent write could invalidate a prior read.

## Policy decisions required before runtime implementation

The repository currently has multiple task states and recovery classifications. A generic failed-to-queued update is unsafe. Before implementing the atomic transition, the policy and tests must explicitly define:

1. Which exact task status/recovery-state combinations may be manually resumed.
2. Whether a task with no side effects is eligible, and how a task with one or more reconciled_not_applied effects is distinguished from one with any applied/ambiguous effect.
3. How retry budget exhaustion is handled without resetting attempts or bypassing agent retry policy.
4. Whether a checkpoint may be resumed, must be discarded, or must match an explicitly versioned stage contract.
5. Whether the transition is rejected when an approval, reconciliation lease, task lease, or recovery transition changes concurrently.

No eligibility may be inferred merely from a verified digest, a consumed authorization, a task being failed, or an inspection being fresh.

## Required verification before merge

- Local SQLite integration test runs the real D1 batch statements and proves all-or-nothing behavior when each individual statement fails.
- Concurrent consume/revoke/resume races produce exactly one terminal authorization outcome and at most one task transition/event/outbox intent.
- A crash/response-loss replay returns the original durable receipt without duplicate event or outbox rows.
- Duplicate Queue delivery is deduplicated by the existing inbox and cannot increment task attempts twice.
- Unsafe effect states, active leases, pending approvals, stale snapshots, exhausted attempts, invalid executor allowlist, and checkpoint-version drift all fail closed.
- No remote D1 migration, Worker deployment, Queue/Cron trigger, or paid provider call is part of these tests.

## Relationship to existing architecture

The design reuses the existing append-only agent_task_events, deduplicated agent_task_outbox, outbox relay, Queue inbox, lease fencing, side-effect journal, reconciliation commits, and owner manual-resume authorization records. It does not create a parallel dispatch mechanism or reinterpret reconciliation approvals as resume authorization.

## Rollout boundary

The implementation must be developed and validated locally first. Any remote D1 migration, Cloudflare runtime configuration change, Worker deployment, Queue/Cron activation, or provider execution remains a separate owner-controlled step.
