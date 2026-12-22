# Owner-Authorized Durable Reconciliation Boundary

## Status

Design contract only. This document does not add runtime code, routes, permission grants, approval records, schema, migrations, triggers, Queue/Cron wiring, or deployment changes.

## Purpose

The durable reconciliation storage primitives now support a separately fenced lease, lease lifecycle, read-only lease validation, atomic effect resolution, append-only audit receipts, and restart verification. Those primitives are intentionally not an authentication or authorization boundary.

The next integration stage must establish an explicit owner-controlled path without allowing an AI agent, task executor, Queue consumer, recovery coordinator, or caller-supplied identity to acquire reconciliation authority.

## Existing trusted identity source

The only accepted owner identity source is the existing `resolveOwnerAccessPrincipal` implementation in `src/companion/owner-access-identity.js`.

A future owner-facing reconciliation route must:

1. Obtain the Access object from the trusted Worker execution context and pass it to `resolveOwnerAccessPrincipal`.
2. Resolve identity using Cloudflare Access `access.getIdentity()` and the configured `OWNER_ACCESS_EMAIL` exact-match policy.
3. Accept only the resulting internal principal `{ authenticated: true, type: "owner", id: "owner" }`.
4. Fail closed on missing Access context, identity lookup errors, missing owner configuration, absent identity, or identity mismatch.
5. Never accept identity from request JSON, query parameters, cookies created by the application, or caller-controlled headers such as `X-Forwarded-Email` or `CF-Access-Authenticated-User-Email`.
6. Never persist or return the identity provider email. Use the stable internal owner ID for audit attribution.

The `actorId` parameter of the reconciliation storage primitives remains attribution only. It is not proof of authentication.

## Authorization is separate from authentication

A verified owner principal is necessary but is not, by itself, sufficient to perform a reconciliation operation.

Before any claim, renewal, release, validation-gated write, or resolution, the future service boundary must verify all of the following:

- The authenticated principal is the exact internal owner principal described above.
- The requested task and effect are loaded from trusted storage, not inferred from an agent-provided identity or unverified request metadata.
- The task is still `failed / awaiting_reconciliation`.
- The target effect is still `unknown`, and its operation key and request fingerprint match the evidence under review.
- The operation is within a narrowly scoped reconciliation action.
- A distinct, server-verifiable, single-use owner approval exists for the exact task, effect, proposed resolution, and material evidence reference.
- The approval is unexpired, has not been consumed or revoked, and cannot be replayed for another target or resolution.
- The action is recorded in append-only audit evidence.

No current Owner Companion permission grant or agent registry role implicitly grants this authority. All existing permission grants remain unchanged and disabled by default. The Owner Companion chat and AI agents must not approve or execute reconciliation on the owner's behalf.

## Proposed future approval record

Before runtime integration, design and review a dedicated approval record with at least:

- cryptographically random approval ID;
- stable owner actor ID;
- task ID and effect ID;
- exact proposed resolution (`applied` or `not_applied`);
- operation key and request fingerprint;
- a bounded evidence reference or digest (never raw secrets or provider credentials);
- creation and expiry timestamps;
- one-time consumption state and consumed event ID;
- revocation state and append-only audit linkage.

Approval must be bound to the complete action tuple. Any change to task, effect, resolution, operation identity, evidence digest, or relevant parameters invalidates the approval. A generic “reconciliation enabled” toggle is not sufficient.

This record is a proposed design, not an approved schema. Do not create a migration until uniqueness, concurrency, retention, and atomic consumption semantics have been reviewed.

## Lease and resolution handling

- The reconciliation lease remains a separate authority domain from the normal execution lease.
- Lease tokens are secrets. They must remain inside the trusted server-side orchestration boundary and must never be sent to a browser, AI model, Queue payload, logs, or audit rows.
- Every mutation must be fenced by task ID, stable owner actor ID, exact token, generation, and unexpired lease at commit time.
- Owner approval consumption, effect resolution, audit insertion, and lease release must ultimately be made atomic or protected by a recoverable, idempotent protocol. No partial success may authorize a second attempt.
- A lost response must be handled by querying durable approval and reconciliation receipts, not by repeating the resolution write blindly.
- `reconciled_applied` and `reconciled_not_applied` remain evidence outcomes only. Neither outcome resumes a task, schedules a retry, replays a provider request, or invokes a task handler.

## Required denial and adversarial tests

Before exposing any route or service:

1. Missing Access context is denied.
2. Access identity lookup failure is denied.
3. Missing `OWNER_ACCESS_EMAIL` fails closed.
4. A non-owner Access identity is denied.
5. Body, query, and spoofed-header owner identities cannot create a principal.
6. A fabricated `actorId: "owner"` without a verified principal is denied.
7. A verified owner without a matching single-use approval is denied.
8. Approval for a different task, effect, resolution, operation key, fingerprint, or evidence digest is denied.
9. Expired, revoked, consumed, or replayed approval is denied.
10. Stale, expired, mismatched, or superseded reconciliation lease credentials are denied.
11. A task no longer in `failed / awaiting_reconciliation` or an effect no longer `unknown` is denied.
12. Audit or approval-consumption failure leaves no partial resolution or lease-release state.
13. A lost response followed by a read-only status check cannot cause a duplicate resolution receipt.
14. No denial path calls a provider, task executor, Queue, Cron, recovery coordinator, or normal retry scheduler.

Tests must use synthetic identities and local SQLite/Miniflare fixtures. Never use a real owner email, Access token, production task, live provider, or production D1 for these tests.

## Delivery sequence

1. **Design (this document):** establish trusted identity, separate authorization, single-use approval semantics, secret handling, and denial tests.
2. **Pure policy and unit tests:** implement a small fail-closed policy adapter around the existing owner principal and exact action tuple; do not wire a route or mutate D1.
3. **Approval persistence design and tests:** prove single-use, expiry, revocation, replay resistance, and audit atomicity in isolated SQLite.
4. **Owner-only manual service:** only after separate review, add a protected route that is manual-only, read-only by default, and cannot trigger task execution.
5. **Controlled non-production proof:** only after explicit owner approval, use synthetic data in a dedicated Non-Production database.
6. **Production decision:** separate explicit owner approval required. No automatic activation.

## Explicit non-goals

This contract does not authorize new Owner Companion permissions, agent autonomy changes, automatic reconciliation, provider lookup or resubmission, task resume/retry, Queue or Cron triggers, Worker entrypoint integration, remote D1 migrations, credential changes, or Production deployment.
