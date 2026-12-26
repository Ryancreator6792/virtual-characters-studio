# Owner Reconciliation Preflight Route Contract

## Scope

The Owner Companion exposes a manual, read-only preflight endpoint at
`POST /api/companion/owner/reconciliation/preflight`. The endpoint is authenticated
through the trusted Cloudflare Access execution context and the configured
`OWNER_ACCESS_EMAIL`.

The request accepts exactly four fields: `taskId`, `effectId`, `approvalId`,
and `resolution`. It rejects caller-supplied owner identities, operation keys,
request fingerprints, and evidence digests. The service loads those values from
the authoritative D1 records and verifies the current recovery evidence chain.

## Safety properties

- The route is Owner Access protected and returns `Cache-Control: no-store`.
- Only POST is accepted; request bodies are not processed before authentication.
- The preflight is read-only and uses SELECT statements only.
- A successful preflight remains informational: `commitAllowed` is always false.
- It does not consume approvals, acquire leases, mutate effects, resume tasks,
  schedule retries, enqueue work, or invoke providers.
- The eventual atomic commit must independently revalidate all mutable predicates.
- Remote D1 migrations, deployment, and production activation are outside this change.

## Failure behavior

Authentication, configuration, malformed input, missing evidence, unavailable
cryptographic support, and inconsistent approval/evidence all fail closed. The
route does not reveal raw owner email, request fingerprints, or evidence digests.
