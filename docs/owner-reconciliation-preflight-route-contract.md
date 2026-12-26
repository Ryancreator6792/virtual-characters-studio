# Owner Reconciliation Preflight Route Contract

## Scope

The Owner Companion exposes a manual, read-only preflight endpoint at
`POST /api/companion/owner/reconciliation/preflight`. The endpoint is authenticated
through the trusted Cloudflare Access execution context and the configured
`OWNER_ACCESS_EMAIL`.

The request must be same-origin and use `application/json` with an optional
UTF-8 charset. The UTF-8 encoded body is limited to 1024 bytes. The body accepts
exactly four fields: `taskId`, `effectId`, `approvalId`, and `resolution`.
IDs must be positive safe integers, the approval ID must be non-empty and
bounded, and resolution must be `applied` or `not_applied`.

The route rejects caller-supplied owner identities, operation keys, request
fingerprints, and evidence digests. The service loads those values from the
authoritative D1 records and verifies the current recovery evidence chain.

## Safety properties

- The route is Owner Access protected and returns `Cache-Control: no-store`.
- Only POST is accepted; authentication occurs before request-body processing.
- Cross-origin requests and non-JSON content types are rejected.
- The request body is bounded before JSON parsing.
- The preflight is read-only and uses SELECT statements only.
- A successful preflight remains informational: `commitAllowed` is always false.
- It does not consume approvals, acquire leases, mutate effects, resume tasks,
  schedule retries, enqueue work, or invoke providers.
- The eventual atomic commit must independently revalidate all mutable predicates.
- Remote D1 migrations, deployment, and production activation are outside this change.

## Failure behavior

Authentication, origin, content-type, malformed input, oversized body,
missing evidence, unavailable cryptographic support, and inconsistent
approval/evidence all fail closed. The route does not reveal raw owner email,
request fingerprints, or evidence digests.
