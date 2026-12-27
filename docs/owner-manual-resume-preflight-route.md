# Owner Manual Resume Read-Only Preflight

## Purpose

The owner-authenticated preflight exposes the existing deny-by-default manual-resume eligibility evaluator as a bounded read-only report. It helps the owner distinguish a policy candidate from a task that still requires investigation.

## Endpoint

- Method: `GET`
- Path: `/api/companion/owner/manual-resume-preflights/{taskId}`
- Authentication: verified Cloudflare Access owner identity.
- Storage: existing D1 binding; the route delegates to the read-only recovery inspector and pure eligibility evaluator.
- Caching: disabled.

## Response contract

The response exposes only task identity, observation time, policy result/reason, task type, agent role, attempt counts, and effect count. It does not expose effect IDs, operation keys, request fingerprints, evidence inputs, approval IDs, reservation IDs, checkpoint bodies, lease credentials, or provider data.

A positive `policyEligible` result means only that the inspected snapshot passed the current read-only policy evaluator. It is not authorization, lease ownership, or execution authority. Every response keeps:

- `resumeAuthorized: false`
- `authorizationRequired: true`
- `executionInvoked: false`
- `atomicCommitRequired: true`

## Safety boundary

The endpoint is GET-only and performs no database writes. It does not issue, consume, or revoke authorization; change task state; create dispatch intent; claim a lease; publish Queue work; invoke a task handler or provider; spend a budget; or deploy infrastructure. A later atomic commit must recheck all mutable predicates and consume a separate owner authorization.

## Validation

Run:

```sh
node --experimental-default-type=module tests/owner-manual-resume-preflight-route.test.mjs
node --experimental-default-type=module tests/owner-manual-resume-eligibility-evaluator.test.mjs
```
