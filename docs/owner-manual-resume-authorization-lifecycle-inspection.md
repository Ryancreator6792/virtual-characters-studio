# Owner Manual-Resume Authorization Lifecycle Inspection

## Endpoint

`GET /api/companion/owner/manual-resume-authorization-inspections/{taskId}`

The route is protected by the existing Cloudflare Access owner identity resolver. It first selects at most 21 authorization records for the requested task, ordered by issue time and authorization identity, then joins the immutable audit receipts for those records. The displayed page contains at most 20 authorizations.

The joined result is bounded to 64 rows. Migration 0017 limits each authorization to at most three receipt types, so a complete 21-record look-ahead can contain at most 63 rows. Reaching the 64-row guard is treated as incomplete evidence and fails closed. Pagination is based on authorization records, not joined receipt rows.

## Owner dashboard

The protected page `GET /api/companion/owner/manual-resume-history` provides a browser view for entering a task ID and loading this inspection endpoint. It displays lifecycle state, issue/expiry/revocation/consumption timestamps, ordered event receipts, observation time, and source provenance. The page is GET-only, uses the existing Cloudflare Access owner identity resolver, and renders server values through DOM `textContent` rather than HTML injection. It does not expose authorization identifiers, audit IDs, digests, or any mutation control.

## Response contract

Each record reports a derived lifecycle state (`active`, `expired`, `revoked`, or `consumed`), issue/expiry/revocation/consumption timestamps, and the ordered audit event types and timestamps. The response includes an observation timestamp, source provenance, availability status, and explicit read-only safety flags.

Before returning a record, the route verifies that the issued receipt exists exactly once and matches the persisted issue timestamp. Revocation/consumption receipts must exactly match their persisted lifecycle timestamps. Audit owner, task, and inspection digest must match the parent authorization. Duplicate, missing, contradictory, malformed, or over-bound receipt history makes the entire response unavailable; partial history is never presented as complete.

Authorization identifiers, audit event identifiers, inspection digests, owner identifiers, task payloads, provider data, raw evidence, approval identifiers, and lease credentials are not returned.

## Database invariants and validation

Migrations 0016 and 0017 establish the authorization lifecycle storage contract. The local SQLite integration suite applies both migrations and verifies that audit receipts cannot be updated or deleted, receipt types cannot be duplicated, lifecycle timestamps must remain strictly inside the authorization validity window, and audit receipts must exactly match persisted state. These checks exercise the database triggers and indexes rather than relying only on mocked route rows.

The Companion contract workflow is configured to run when either migration changes, on both pull requests and pushes to `main`. This keeps schema-level lifecycle guarantees covered by the same integration suite that exercises the read route.

## Safety boundary

This is a read-only audit view. It does not issue, consume, or revoke authorizations; mutate tasks; create dispatch intent; acquire leases; publish Queue messages; execute handlers; invoke providers; or change budgets. A consumed authorization means only that the one-time authorization was consumed by the separate owner-controlled atomic commit path. It does not prove that task execution or business completion occurred.

No schema migration, remote D1 operation, secret change, Queue/Cron activation, paid generation, or deployment is part of this feature.

## Validation

Run:

- `node --experimental-default-type=module tests/owner-manual-resume-authorization-inspection-route.test.mjs`
- `node --experimental-default-type=module tests/owner-manual-resume-authorization-inspection-sqlite.test.mjs`
- The Companion contract workflow


## Dashboard validation

Run `node --experimental-default-type=module tests/owner-companion-manual-resume-history-page.test.mjs` to verify owner authentication, GET-only behavior, security headers, read-only endpoint usage, and Worker routing.


## Owner operations navigation

The Owner Operations dashboard exposes a contextual **Resume history** link for each queued task with a valid positive safe-integer task ID. The link opens the Cloudflare Access-protected manual-resume history page and passes only the task ID as a query parameter. The page validates the value again in the browser, pre-fills the task field, and loads the existing GET-only inspection endpoint. Invalid query values are rejected without making a request.

The navigation link does not grant access. The destination independently resolves the authenticated Cloudflare Access owner identity and retains its read-only boundary.
