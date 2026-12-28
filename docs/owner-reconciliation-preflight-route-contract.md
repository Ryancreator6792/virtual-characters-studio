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

## Read-only dependency boundary

The route may depend only on trusted owner identity resolution and the
read-only preflight service. The preflight service may depend only on owner
identity resolution, recovery-evidence verification, and the pure
authorization policy.

Neither layer may import or invoke approval-consumption, reconciliation
lease mutation, atomic-commit, task execution, retry, Queue, Cron, or provider
dispatch components. The preflight service's database statements must remain
SELECT-only. These dependencies are intentionally narrower than the
separately isolated mutation primitives.

A dedicated architecture test enforces the import allowlists, rejects dynamic
imports and direct database mutation APIs, and verifies the preflight SQL
statements are SELECT queries. The focused workflow also runs when the isolated
atomic-commit or approval-consumption modules change, so changes to those
sensitive primitives re-check the route boundary.

## Safety properties

- The route is Owner Access protected and returns `Cache-Control: no-store`.
- Only POST is accepted; authentication occurs before request-body processing.
- Cross-origin requests and non-JSON content types are rejected.
- The request body is bounded during streaming and before JSON parsing. The reader cancels immediately when accumulated bytes exceed 1024; it does not first materialize an unbounded request string and then measure it.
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
