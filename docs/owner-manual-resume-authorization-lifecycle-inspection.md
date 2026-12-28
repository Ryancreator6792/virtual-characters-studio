# Owner Manual-Resume Authorization Lifecycle Inspection

## Endpoint

`GET /api/companion/owner/manual-resume-authorization-inspections/{taskId}`

The route is protected by the existing Cloudflare Access owner identity resolver. It reads authorization records and their append-only audit events for one task, with a bounded result window of 20 authorization records and a 101-row SQL look-ahead.

## Response contract

Each record reports a derived lifecycle state (`active`, `expired`, `revoked`, or `consumed`), issue/expiry/revocation/consumption timestamps, and the ordered audit event types and timestamps. The response includes an observation timestamp, source provenance, availability status, and explicit read-only safety flags.

Authorization identifiers, audit event identifiers, inspection digests, owner identifiers, task payloads, provider data, raw evidence, approval identifiers, and lease credentials are not returned. Malformed rows or unavailable storage fail closed with an unavailable response; no partial history is presented as complete.

## Safety boundary

This is a read-only audit view. It does not issue, consume, or revoke authorizations; mutate tasks; create dispatch intent; acquire leases; publish Queue messages; execute handlers; invoke providers; or change budgets. A consumed authorization means only that the one-time authorization was consumed by the separate owner-controlled atomic commit path. It does not prove that task execution or business completion occurred.

No schema migration, remote D1 operation, secret change, Queue/Cron activation, paid generation, or deployment is part of this feature.

## Validation

Run `node --experimental-default-type=module tests/owner-manual-resume-authorization-inspection-route.test.mjs` and the Companion contract workflow.
