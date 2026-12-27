# Visual Execution Plan Dashboard Preflight

## Purpose

The visual plan review dashboard displays the read-only preflight result for the exact current execution-plan version. This gives the owner an explicit view of whether the latest review matches the plan currently being inspected.

## Data flow

After loading a completed visual execution plan and its review history, the dashboard requests:

`GET /api/visual-execution-plans/{taskId}/preflight`

The dashboard renders the returned status, observation timestamp, and SHA-256 plan fingerprint. It refreshes the preflight after a new owner review is recorded.

A failed or malformed request is displayed as unavailable. The dashboard must never infer approval from a missing response, stale result, or network failure.

## Safety boundary

The preflight status is a review-readiness signal only. The dashboard treats any response with missing or unsafe safety flags as blocked. It does not create generation authorization, resume tasks, publish Queue messages, call providers, spend generation budget, or publish content.

The following values must remain false in a valid preflight response:

- `generationAuthorized`
- `executionInvoked`
- `queuePublished`
- `providerInvocation`

The response must state `separateGenerationAuthorizationRequired: true`.

## Privacy and provenance

Only the task ID, status, observation timestamp, and validated SHA-256 fingerprint are rendered from the preflight result. The dashboard does not display internal approval IDs, credentials, provider data, review notes, or task payloads.

## Validation

Run:

```sh
node --experimental-default-type=module tests/visual-execution-plan-review-dashboard-page.test.mjs
node --experimental-default-type=module tests/visual-execution-plan-preflight.test.mjs
node --experimental-default-type=module tests/visual-execution-plan-review-route.test.mjs
```
