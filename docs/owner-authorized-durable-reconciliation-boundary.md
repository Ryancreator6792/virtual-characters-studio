# Owner-Authorized Durable Reconciliation Boundary

## Status

Stages 1–4 below are implemented as isolated primitives and local SQLite proofs. The composed owner authorization + approval-consumption boundary is not exposed through a route or runtime entrypoint. No owner-facing reconciliation service is active.

## Trusted identity and authorization

The only accepted owner identity source is `resolveOwnerAccessPrincipal` in `src/companion/owner-access-identity.js`. A future Worker route must pass the trusted execution-context Access object and configured `OWNER_ACCESS_EMAIL` exact-match policy. Only the resulting internal principal `{ authenticated: true, type: "owner", id: "owner" }` is accepted. Request body, query, cookies, and caller-controlled headers are never identity sources.

Authorization is separate from authentication. The task, effect, and approval must be loaded by a trusted server-side caller. The task must remain `failed / awaiting_reconciliation`; the effect must remain `unknown`; and approval must match the exact task, effect, resolution, operation key, request fingerprint, and evidence digest.

## Implemented isolated components

1. **Pure policy:** `evaluateOwnerReconciliationAuthorization` is fail-closed and does not mutate storage.
2. **Approval persistence:** migration `0014_owner_reconciliation_approval_consumption.sql` defines a dedicated approval table and append-only audit receipt. The approval tuple is immutable after issuance.
3. **Atomic consumption:** `consumeOwnerReconciliationApproval` conditionally consumes only the exact unexpired, unrevoked, unused tuple and records its receipt in the same D1 batch.
4. **Composed authorization boundary:** `authorizeAndConsumeOwnerReconciliationApproval` evaluates the pure policy first, then atomically consumes the exact approval. This remains an isolated primitive.
5. **Atomic commit protocol:** migration `0015_owner_reconciliation_atomic_commit.sql` adds a durable cross-record commit receipt and unique consumption event linkage. `commitOwnerReconciliationResolution` performs approval consumption, approval audit, effect transition, reconciliation audit, commit receipt insertion, and exact lease release in one D1 batch. Any partial outcome aborts the batch. A retry after a lost response can recover the prior committed result from the linked immutable receipt without the lease token. Local SQLite tests cover concurrent requests, process restart, audit failures, release failure, tuple mismatch, and no task resume/retry/provider call.

These are storage and authorization primitives only. The migration is repository-only and has not been applied to remote D1 or Production.

## Lease, resolution, and execution remain separate

The reconciliation lease remains a separate authority domain. Lease tokens must remain server-side and must never be returned to a browser, AI model, Queue payload, logs, or audit rows. The atomic commit primitive requires an already-held exact lease and releases it only in the same transaction as approval consumption, effect resolution, and both audit receipts.

No reconciliation outcome resumes a task, schedules a retry, replays a provider request, or invokes a task handler. The atomic commit receipt proves only the evidence-based state transition; it is not authorization to resume task execution.

## Required denial and adversarial tests

Before exposing any route or service, test:
- missing Access context, Access lookup failure, missing owner configuration, and non-owner identity;
- body/query/spoofed-header identity and fabricated `actorId`;
- verified owner without a matching single-use approval;
- task/effect/resolution/operation/fingerprint/evidence mismatch;
- expired, revoked, consumed, or replayed approval;
- stale or expired reconciliation lease;
- audit failure and process restart;
- no provider, task executor, Queue, Cron, recovery coordinator, or retry scheduler invocation on denial.

Tests use synthetic identities and local SQLite fixtures only.

## Delivery sequence

1. **Design contract:** trusted identity, approval tuple, single-use and audit requirements.
2. **Pure policy:** fail-closed policy and unit tests.
3. **Approval persistence:** isolated migration and SQLite atomic-consumption proof.
4. **Composed boundary:** policy evaluation followed by atomic approval consumption; local integration tests only.
5. **Atomic commit protocol:** approval consumption, effect transition, audit receipts, durable cross-link, and lease release in one transaction; process-restart recovery proof.
6. **Future manual-only service:** requires a separate review and explicit owner approval; not part of the current implementation.
7. **Controlled Non-Production proof:** requires separate explicit approval before any remote D1 migration or operation.
8. **Production decision:** separate explicit owner approval required.

## Explicit non-goals

No route, Owner Companion permission, agent autonomy change, approval issuer, lease claim, task resume/retry, provider lookup/resubmission, Queue/Cron trigger, Worker entrypoint integration, remote D1 migration, credential change, or Production deployment is included. The new atomic commit module remains an isolated callable primitive pending separate review.
