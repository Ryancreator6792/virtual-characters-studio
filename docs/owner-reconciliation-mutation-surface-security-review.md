# Owner Reconciliation Mutation Surface: Security Review and Design

## Status

This document records the security review and the implemented repository contract for the owner-only reconciliation mutation route.

Implementation status (PR #345, merge commit `4600af696b92c9e820fb996d9fcf067e8187a5c0`): `POST /api/companion/owner/reconciliation/commit` is implemented in `src/companion/owner-reconciliation-commit-route.js` and wired into `src/entry.js`. It delegates to the existing owner reconciliation coordinator. The route does not create approvals, resume tasks, enqueue work, or invoke providers. The merge's Cloudflare Workers Build check succeeded; this repository evidence does not independently verify live Access policy reachability, rate limiting, remote D1 migration state, or a manually initiated deployment.

## Review scope and evidence

Reviewed the current `main` implementation at commit `eff714ef45ba3a4ff04bbc78a3118363eae6d7ff`, including:

- `src/agents/owner-reconciliation-commit-coordinator.js`
- `src/agents/owner-reconciliation-preflight.js`
- `src/agents/owner-reconciliation-atomic-commit.js`
- `src/agents/owner-reconciliation-authorization-policy.js`
- `src/agents/agent-task-reconciliation-lease-store.js`
- `src/companion/owner-reconciliation-preflight-route.js`
- `src/companion/owner-access-identity.js`
- `src/entry.js`
- `docs/owner-authorized-durable-reconciliation-boundary.md`
- Existing reconciliation policy, coordinator, route, lease, and SQLite tests.

This is a focused source review, not a production penetration test or a claim that the live Cloudflare configuration has been verified.

## Findings

### F-1: The owner-only reconciliation commit route is implemented and Worker-wired

The owner reconciliation preflight route remains read-only and explicitly returns `commitAllowed: false`. The separate commit route is now imported and invoked by `src/entry.js` at `POST /api/companion/owner/reconciliation/commit`.

The route performs transport and exact-schema validation, then delegates to `commitOwnerReconciliationForOwner`. The coordinator independently resolves owner identity from the trusted Access execution context, verifies recovery evidence, reloads the task/effect/approval tuple, claims a short-lived reconciliation lease, and delegates mutations to the atomic commit primitive.

Route tests cover non-owner denial before storage access, method/origin/content-type checks, malformed and oversized input, streamed-body cancellation at the byte limit, generic responses, and delegation. A dedicated HTTP-to-SQLite integration test now drives the actual route through the coordinator and atomic commit using synthetic owner identity and a local migration-backed database. It verifies approval consumption, the exact effect transition, unchanged failed task state, absence of task outbox work, and idempotent replay without duplicate receipts or audit events. Coordinator and SQLite tests separately cover approval/evidence binding, atomicity, concurrency, replay, and response-loss recovery.

**Assessment:** The repository implementation and local HTTP-to-SQLite commit path have automated coverage. This is not a production penetration test or proof that live Cloudflare Access and rate-limit configuration currently exposes or protects the endpoint as intended. The SQLite fixture is synthetic and local; it does not verify remote D1 migration state, live Worker routing, production data, or deployment health.

### F-2: A distinct manual-resume mutation route is already wired into the Worker

The repository also contains a separate capability that must not be confused with effect reconciliation:

- `POST /api/companion/owner/manual-resume-authorizations` issues a short-lived authorization receipt.
- `POST /api/companion/owner/manual-resume-authorizations/consume` records authorization consumption only.
- `POST /api/companion/owner/manual-resume-authorizations/commit` calls `commitOwnerManualResume`.

The commit primitive atomically consumes the authorization, transitions the task from `failed / awaiting_reconciliation` to `queued / ready`, appends a lifecycle event, inserts a dispatch outbox row, and records an audit receipt. Queue publication is not performed in that transaction; the existing outbox relay owns later delivery.

The commit handler is imported and invoked by `src/entry.js`. Therefore, this is an existing Worker-wired mutation surface in repository code, even though it does not directly invoke a Queue, executor, or provider.

**Assessment:** Treat this route as a separate execution-resumption capability with its own approval, rollout, and operational review. Do not reuse its authorization records or outbox behavior for reconciliation. Repository wiring alone does not prove that the route is reachable in the current production Access configuration; that requires a separate live configuration check.

### F-3: Reconciliation approval and manual-resume authorization are separate authority domains

Reconciliation approvals authorize one exact effect-resolution decision. Manual-resume authorizations bind an owner and task to an inspection digest and authorize a later task transition.

**Assessment:** The future reconciliation route must accept only the pre-existing reconciliation approval tuple. It must never accept or consume a manual-resume authorization, and it must not create an approval on demand.

### F-4: Existing route protections provide a useful baseline, not a substitute for coordinator checks

The current preflight route uses the trusted Access execution context, exact configured owner identity, POST-only handling, same-origin validation, JSON content-type validation, a bounded request body, and an exact input schema. The coordinator independently resolves owner identity and loads its trusted records.

**Assessment:** Preserve both layers of protection. The route should validate transport and input shape; the coordinator must remain the final authority for identity, evidence, approval, lease, and commit decisions.

## Implemented route contract

### Endpoint and inputs

Proposed endpoint:

`POST /api/companion/owner/reconciliation/commit`

The request body contains exactly these fields:

- `taskId`: positive safe integer.
- `effectId`: positive safe integer.
- `approvalId`: non-empty bounded string.
- `resolution`: exactly `applied` or `not_applied`.

Reject unknown, missing, malformed, oversized, or incorrectly typed fields before any database access. The route must not accept an actor, owner ID, operation key, request fingerprint, evidence digest, lease token, lease generation, or caller-supplied principal.

### Identity and trust boundary

- Resolve owner identity only from the Cloudflare Access object supplied by the Worker execution context.
- Use the existing `resolveOwnerAccessPrincipal` policy and exact `OWNER_ACCESS_EMAIL` match.
- Never derive identity from request body, query parameters, cookies, or caller-controlled headers.
- Missing or malformed identity data, a failed Access lookup, and a throwing identity email accessor must fail closed before database access. The shared resolver converts an unreadable email accessor into a controlled `identity_missing` denial instead of propagating the exception.
- Regression tests prove that caller-controlled identity headers, cookies, and query parameters cannot override the trusted Access principal.
- The route must not construct or pass an owner principal. The coordinator must independently resolve identity from the trusted Access context.
- Missing Access context, failed identity lookup, missing owner configuration, and non-owner identity must fail closed before database access.

### Authorization and evidence

- Approval expiry must be a canonical UTC ISO-8601 timestamp with millisecond precision (`YYYY-MM-DDTHH:mm:ss.sssZ`). The policy rejects offsets, date-only values, missing or excessive fractional precision, impossible calendar dates, and other non-canonical forms. This keeps application-time expiry checks consistent with the database's canonical UTC timestamp comparisons.

- An additive migration installs insert/update guards on approval expiry values, independently enforcing the same exact timestamp shape and SQLite date round-trip without rewriting the already-existing migration 0014. The atomic consumption UPDATE repeats that canonical-format and calendar-validity guard before applying its lexicographic expiry comparison. This protects the persistence boundary even when an older or externally populated database contains malformed rows; policy validation alone is not treated as the storage invariant. The atomic-commit SQLite regression fixture deliberately omits migration 0018, injects malformed legacy expiry values, and proves that none can consume an approval or mutate reconciliation state.

- The route calls `commitOwnerReconciliationForOwner` and does not implement a second authorization path.
- The coordinator loads the task, effect, approval, and recovery evidence from trusted storage.
- The approval must already exist and match the exact task, effect, resolution, operation key, request fingerprint, and evidence digest required by the existing policy.
- The approval must be unused, unrevoked, unexpired, and single-use.
- Evidence must be reverified immediately before commit. A stale or incomplete evidence chain denies.
- The task must remain in the exact reconciliation state; the target effect must remain `unknown`.
- The coordinator must claim and fence its own short-lived reconciliation lease. Lease credentials remain server-side and must never appear in responses, logs, model context, or audit rows.
- Any concurrent task, effect, approval, evidence, or lease change must deny or abort the atomic commit.

### Allowed mutation and forbidden effects

The only permitted successful outcome is the exact approved effect transition:

- `unknown` to `reconciled_applied`, or
- `unknown` to `reconciled_not_applied`.

The atomic commit must preserve the existing all-or-nothing boundary for approval consumption, append-only approval audit, effect transition, reconciliation audit, durable commit receipt, and exact lease release.

The route and coordinator must never:

- Resume, requeue, or retry the task.
- Change task attempt counts or task execution leases.
- Create a task lifecycle dispatch event or task outbox row.
- Publish Queue work or invoke an outbox relay.
- Invoke a task handler, executor, recovery coordinator, retry scheduler, Cron job, model, or provider.
- Issue, renew, or broaden an approval.
- Convert a reconciliation result into permission to resume execution.

A later task-resumption decision remains a separate capability and approval boundary.

### HTTP and response behavior

- Require POST, exact same-origin Origin, JSON content type, and a small bounded body.
- Return `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: no-referrer`.
- Return generic failure messages. Do not disclose owner email, approval contents, evidence payloads, operation keys, request fingerprints, lease tokens, or raw database errors.
- A success response may expose only the minimal durable receipt identifiers and the committed/replayed outcome.
- A replay after a lost response must return the original immutable commit receipt and must not create another effect transition or audit event.
- Consider an edge-level rate limit for this sensitive endpoint before rollout; it must not replace single-use approval or lease fencing.

## Security test coverage and remaining rollout gates

1. Missing Access context, Access lookup failure, absent owner configuration, and non-owner identity deny before any D1 call.
2. Spoofed body identity, query identity, cookies, and caller-controlled identity headers have no effect.
3. Cross-origin requests, non-POST methods, unsupported content types, malformed JSON, oversized bodies, unknown keys, and invalid identifiers deny before storage access.
4. Missing, mismatched, expired, revoked, consumed, replayed, or non-canonical legacy approval expiry values deny at policy and every approval-consumption storage boundary, including the isolated approval-store primitive and atomic reconciliation commit. Legacy-row SQLite tests seed malformed values before the additive invariant triggers exist and prove that no approval consumption or audit receipt occurs.
5. Task, effect, resolution, operation key, request fingerprint, evidence digest, or evidence-chain mismatch denies.
6. Stale, expired, replaced, or concurrently claimed reconciliation lease denies safely.
7. Concurrent commits produce one durable resolution and one immutable receipt only.
8. Process restart or response loss returns the original receipt without a duplicate mutation.
9. Audit insertion or lease-release failure aborts the entire D1 batch.
10. Denied and successful reconciliation requests never resume/requeue tasks, write task outbox rows, publish Queue work, or invoke executors, retry schedulers, Cron, or providers.
11. Tests use local SQLite/D1-compatible fixtures and synthetic identities only.

## Rollout gates

The following remain separate decisions and are not authorized by the repository implementation or its successful build:

1. Adding an Owner Companion UI action or permission that invokes reconciliation.
2. Applying any repository migration to Non-Production or Production D1.
3. Changing live Cloudflare Access, rate-limit, Worker, Queue, or Cron configuration.
4. Manually deploying the Worker or enabling Queue delivery.
5. Invoking a real task, model, or provider.
6. Performing any remote D1 mutation or production data operation.

Each gate requires its own evidence and explicit owner approval. The repository route implementation is already present; these rollout gates remain outside this PR.

## Acceptance criteria for this design

- The reconciliation mutation route is clearly distinguished from the already Worker-wired manual-resume commit route.
- The route is wired into the Worker entrypoint and delegates to the existing owner reconciliation coordinator and atomic commit primitive.
- Oversized request bodies are rejected while streaming, with the request reader cancelled immediately after the configured byte limit is crossed.
- Owner identity and all authorization/evidence decisions remain server-side and fail closed.
- Reconciliation approval cannot grant task-resume authority.
- No task resume, retry, dispatch, Queue publication, or provider call can occur in the reconciliation path.
- The implementation and rollout gates are explicit, testable, and separately approved.


### Additional automated concurrency evidence

The HTTP-to-SQLite route fixture also submits two identical, owner-authenticated reconciliation requests concurrently against the same synthetic approval. The test requires exactly one non-replayed durable commit, permits only a replay of that same immutable receipt or a fail-closed conflict for the competing request, and verifies one lease claim, one resolution audit event, one commit receipt, one consumed approval, no task resumption, and no dispatch outbox work. This is local SQLite concurrency evidence; it is not a live D1 contention or Cloudflare Worker load test.

The dedicated route workflow watches every migration used by this SQLite fixture. A change to the baseline, durable task/effect, reconciliation lease, approval, or atomic-commit schema therefore reruns the HTTP-to-SQLite proof instead of silently bypassing its validation.
