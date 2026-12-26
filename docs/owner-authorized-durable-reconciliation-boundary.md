# Owner-Authorized Durable Reconciliation Boundary

## Status

Stages 1–7 below are implemented as isolated primitives and local proofs. The read-only owner reconciliation preflight and owner-authenticated reconciliation commit are now exposed through separate owner-only Worker routes. The commit route was added in PR #345 (merge commit `4600af696b92c9e820fb996d9fcf067e8187a5c0`) and delegates to the existing coordinator; it requires a pre-existing exact approval and performs only the approved effect reconciliation. Route wiring and route-boundary tests do not establish that the live Cloudflare Access policy currently exposes the endpoint to an owner.

## Trusted identity and authorization

The only accepted owner identity source is `resolveOwnerAccessPrincipal` in `src/companion/owner-access-identity.js`. A future Worker route must pass the trusted execution-context Access object and configured `OWNER_ACCESS_EMAIL` exact-match policy. Only the resulting internal principal `{ authenticated: true, type: "owner", id: "owner" }` is accepted. Request body, query, cookies, and caller-controlled headers are never identity sources.

Authorization is separate from authentication. The task, effect, and approval must be loaded by a trusted server-side caller. The task must remain `failed / awaiting_reconciliation`; the effect must remain `unknown`; and approval must match the exact task, effect, resolution, operation key, request fingerprint, and evidence digest.

## Implemented isolated components

1. **Pure policy:** `evaluateOwnerReconciliationAuthorization` is fail-closed and does not mutate storage.
2. **Approval persistence:** migration `0014_owner_reconciliation_approval_consumption.sql` defines a dedicated approval table and append-only audit receipt. The approval tuple is immutable after issuance.
3. **Atomic consumption:** `consumeOwnerReconciliationApproval` conditionally consumes only the exact unexpired, unrevoked, unused tuple and records its receipt in the same D1 batch.
4. **Composed authorization boundary:** `authorizeAndConsumeOwnerReconciliationApproval` evaluates the pure policy first, then atomically consumes the exact approval. This remains an isolated primitive.
5. **Atomic commit protocol:** migration `0015_owner_reconciliation_atomic_commit.sql` adds a durable cross-record commit receipt and unique consumption event linkage. `commitOwnerReconciliationResolution` performs approval consumption, approval audit, effect transition, reconciliation audit, commit receipt insertion, and exact lease release in one D1 batch. Any partial outcome aborts the batch. A retry after a lost response can recover the prior committed result from the linked immutable receipt without the lease token. Local SQLite tests cover concurrent requests, process restart, audit failures, release failure, tuple mismatch, and no task resume/retry/provider call.

These are storage, authorization, and read-only preflight primitives only. The migrations are repository-only and have not been applied to remote D1 or Production.

6. **Read-only owner preflight:** `inspectOwnerReconciliationPreflight` resolves identity from the trusted Access execution context, verifies the current recovery evidence chain, computes its SHA-256 digest, loads the exact task/effect/approval records from D1, and applies the fail-closed authorization policy. It accepts no caller-supplied actor, operation key, request fingerprint, or evidence digest. A positive result is informational only (`commitAllowed: false`); it does not consume approval, acquire a lease, resolve an effect, or resume execution.

7. **Owner-authenticated manual commit coordinator:** `commitOwnerReconciliationForOwner` resolves identity only from the trusted Cloudflare Access context, verifies the current recovery evidence chain, reloads the exact task/effect/approval tuple, checks the fail-closed policy, and claims a short-lived owner reconciliation lease. It then delegates all mutations to the existing atomic commit primitive. A response-loss retry is resolved from the immutable commit receipt before policy re-evaluation; failed or denied attempts release only the exact lease they claimed. The coordinator is mounted only through `POST /api/companion/owner/reconciliation/commit`. The route validates the transport boundary and exact request schema, then delegates to the coordinator; the coordinator independently resolves trusted owner identity, re-verifies evidence, checks the exact approval tuple, claims its short-lived lease, and delegates writes to the atomic commit primitive. Neither route nor coordinator accepts a caller-supplied principal or lease token, and the path never resumes a task, schedules a retry, publishes Queue work, or invokes a provider. Coordinator-level tests cover owner identity denials, no-storage-access on denial, dependency isolation, a successful commit, replay from the original evidence receipt, and recovery after a durable commit response is lost. Separate SQLite suites cover the underlying atomic commit, lease lifecycle, concurrency, and replay primitives. The route suite covers transport/input denials, streaming body-size enforcement, coordinator delegation, and safe response behavior; its unavailable-evidence fixture is not a substitute for a live remote D1 proof.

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
6. **Read-only owner preflight:** isolated service and denial/read-only tests; no mutation authority.
7. **Owner-authenticated manual commit coordinator:** isolated orchestration and coordinator-level integration tests; no route or runtime exposure.
8. **Owner-only HTTP mutation surface:** implemented in repository code and wired in `src/entry.js`; live Access reachability, rate limiting, and operational monitoring remain separate verification items.
9. **Controlled Non-Production proof:** requires separate explicit approval before any remote D1 migration or operation.
10. **Production data decision:** any remote migration, data mutation, or manual operational action requires separate explicit owner approval.

## Explicit non-goals

No new Owner Companion UI permission, agent autonomy change, approval issuer, task resume/retry, provider lookup/resubmission, Queue/Cron trigger, remote D1 migration, credential change, or manually initiated Production operation is included. The owner-only HTTP route and Worker entrypoint integration are present in repository code. Any future UI action, live Access/rate-limit change, remote D1 operation, or manual deployment remains a separate owner-controlled decision.
