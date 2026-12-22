# Durable Reconciliation Lease Contract

## Status

Design-only proposal. This document does not add schema, runtime code, permissions, triggers, or migrations.

## Problem

Expired task execution leases and manual reconciliation leases represent different authorities.

The execution lease belongs to a worker attempt. It is fenced by `agent_tasks.lease_token`, `lease_generation`, and `lease_expires_at`, and is used by the normal task executor.

When an external side effect has an ambiguous outcome, recovery moves the task to `status='failed'` and `recovery_state='awaiting_reconciliation'`, clears the execution lease, and atomically normalizes `dispatching` journal rows to `unknown`. A reconciliation operator must be able to investigate and resolve that journal record without making the task look like ordinary executable work.

Reusing the execution lease or changing the task back to `processing` would blur those authorities and could expose the task to ordinary recovery/execution paths.

## Proposed invariants

1. A reconciliation lease is a separate lease domain; it never populates or reuses the normal execution lease fields.
2. Claiming reconciliation does not change task `status`, `recovery_state`, `attempts`, or `next_attempt_at`. The task remains failed and quarantined.
3. A claim is eligible only when the task is `failed / awaiting_reconciliation`, identity matches, and at least one effect is `unknown`.
4. Claim acquisition is a single conditional database mutation. It succeeds only if no unexpired reconciliation lease is held. Expired leases may be fenced by incrementing a dedicated reconciliation generation.
5. Lease tokens are cryptographically random, never caller-selected, and never returned in audit records or logs.
6. Every reconciliation write must match task ID, actor identity, reconciliation token, generation, and unexpired lease at commit time.
7. The only journal resolutions allowed under this lease are `unknown -> reconciled_applied` and `unknown -> reconciled_not_applied`. No transition may dispatch or resubmit an external operation.
8. A reconciliation result does not automatically resume or retry the task. A separate, explicitly authorized decision is required after evidence review.
9. A reconciliation lease cannot be used by the ordinary task executor, Queue consumer, recovery coordinator, or retry scheduler.
10. Claim, lease renewal/release, and resolution events require append-only, privacy-minimized audit evidence. Audit failure must roll back the associated state mutation.

## Proposed storage boundary

Prefer dedicated nullable columns on `agent_tasks` (or a dedicated one-row-per-task lease table if concurrency and retention review favors it):

- `reconciliation_lease_token`
- `reconciliation_lease_generation`
- `reconciliation_lease_expires_at`
- `reconciliation_actor_id`

Do not overload `lease_token`, `lease_generation`, or `lease_expires_at` for reconciliation. The exact schema is not approved by this design note and must be validated against current migrations and retention requirements before implementation.

## Authorization boundary

The actor must be an explicitly authenticated owner-authorized reconciliation principal, not merely an enabled AI agent. Existing agent registry membership and the System Observer read-only allowlist do not grant reconciliation authority.

The implementation must fail closed when actor authorization, task identity, journal evidence, or lease fencing cannot be verified. No new Owner Companion permission should be enabled implicitly.

## Atomic resolution contract

A future resolution operation should use one database transaction/batch to:

1. Verify the dedicated reconciliation lease and its generation.
2. Verify task state remains `failed / awaiting_reconciliation`.
3. Verify the target effect remains `unknown` and its operation identity/fingerprint match the evidence being reviewed.
4. Transition only to `reconciled_applied` or `reconciled_not_applied`.
5. Append immutable effect-event and reconciliation-audit evidence.
6. Release the dedicated reconciliation lease.

If any step fails, none of the journal, audit, or lease-release changes may persist. The task remains quarantined. In particular, `reconciled_not_applied` is evidence, not permission to retry.

## Required verification before runtime integration

- Two concurrent claimants: exactly one acquires the lease.
- Expired reconciliation lease: stale holder is fenced by generation.
- Stale token/generation and expired lease: all writes rejected.
- Task moved out of `awaiting_reconciliation`: claim and resolution rejected.
- No `unknown` effect: claim rejected.
- Multiple unknown effects: bounded, deterministic claim scope.
- Resolution event and audit insert are atomic.
- Audit failure rolls back resolution and lease release.
- Reconciliation never changes execution attempts or execution lease fields.
- Reconciliation does not invoke a provider, task handler, Queue, Cron, or Worker execution path.
- Normal executor and recovery coordinator continue to ignore quarantined tasks.

## Explicit non-goals

This design does not authorize automatic reconciliation, provider lookups, provider resubmission, retry scheduling, task resumption, Owner Companion permission changes, Queue/Cron triggers, remote D1 migrations, or Production deployment.
