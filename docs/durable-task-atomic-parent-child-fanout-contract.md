# Durable Task Atomic Parent–Child Fan-out Contract

## Scope

This contract defines the next isolated implementation unit after the idempotency store and lease store. It does not change the runtime, schema, D1 databases, Worker bindings, feature flags, or deployment.

## Required invariants

1. A parent may publish a fan-out result only while its lease token, lease generation, processing status, and unexpired lease all match.
2. Every child has a deterministic identity derived from the parent task ID, stage key, assigned agent role, task type, and contract version.
3. Replaying the same fan-out request reuses the same child task and must not create a second child or second logical dispatch intent.
4. Reusing a child idempotency key with a different immutable request fingerprint is a hard conflict. It must not silently reuse or overwrite the child.
5. Child task insertion, append-only event insertion, outbox intent insertion, and the fenced parent stage transition must be one D1 atomic batch.
6. Every outbox row must have a matching event row with the same event ID and task ID. A child outbox event is not eligible for delivery or dead-letter exhaustion while its correlated parent is not completed. The dispatcher must resolve the correlation ID as a canonical positive integer and fail closed for missing, malformed, non-canonical, mismatched, or unknown identities.
7. If the parent lease is stale or expired, the batch must make no changes. The caller must treat this as a lost lease, not as a transient success.
8. Outbox delivery is at-least-once. Dispatchers and consumers must deduplicate by stable event/dedupe identity.
9. External side effects are never assumed safe to retry merely because task creation is idempotent. Unknown provider outcomes enter reconciliation.

## Transaction/batch design

- Use the D1 batch API as the transaction boundary; do not issue sequential independent writes and describe them as atomic.
- Child inserts use the migration 0006 partial unique index on (idempotency_scope, idempotency_key).
- Follow-up SQL statements resolve child IDs by the unique idempotency tuple inside SQL, rather than relying on application-side reads between writes.
- Event IDs and outbox dedupe keys must be deterministic and bounded. They must not contain prompts, credentials, or raw customer payloads.
- The parent UPDATE is lease-fenced and is included in the same batch. The implementation must inspect its result and reject the operation if exactly one parent row was not updated. A design that can commit child/outbox rows while a stale parent update affects zero rows is unacceptable; use a SQL-level guard/conditional statement strategy or redesign the batch so all writes are conditional on the valid parent lease.
- The implementation must prove the atomic-abort behavior against the D1-compatible SQLite runtime, not only a permissive fake.

## Proposed API boundary

A pure planner should first validate and normalize a bounded list of child descriptors and derive:
- child idempotency scope and key,
- immutable request fingerprint,
- stable event ID,
- stable outbox dedupe key,
- bounded event metadata.

A separate D1 store should accept the validated plan plus parent lease identity and execute the atomic batch. It must not perform model calls, publish external messages, or execute child tasks.

## Required tests

- first fan-out creates each child and one event/outbox intent per child;
- replay of the identical fan-out reuses all children and does not duplicate logical events or outbox intents;
- same child key with changed immutable input rejects the entire operation;
- stale token, stale generation, expired lease, wrong parent agent, and non-processing parent reject the entire operation;
- a forced failure in any statement rolls back every write in the batch;
- concurrent duplicate fan-out requests converge on the same child identities;
- bounded list size, payload size, identifiers, and metadata are enforced;
- no raw generated output, prompt, credential, or sensitive payload is copied into event/outbox metadata.

## Compatibility and rollout

- Keep this module isolated from the current runner until D1 integration tests pass.
- Do not make the legacy runner query migration 0006 columns while the feature flag is off.
- Do not apply migration 0006 to Production, create resources, activate a flag, or deploy a Worker as part of this implementation.
- Runtime integration, non-production rehearsal, Production migration, feature activation, and Worker deployment are separate review/approval gates.
