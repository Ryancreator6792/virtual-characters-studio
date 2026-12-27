# Visual Execution Plan Readiness Preflight

## Purpose

The authorized preflight endpoint reports whether the latest owner review approves the exact current serialized visual execution plan. It is a read-only readiness signal for the review gate only.

## Endpoint

`GET /api/visual-execution-plans/{taskId}/preflight`

The endpoint uses the existing visual execution plan review authorization boundary. It reads the completed execution-plan task and the latest review history, then fingerprints the exact stored `output_data` bytes.

## Decision rules

- No review: `owner_review_required`.
- Latest review fingerprint differs from the current plan: `owner_review_required` with `latest_review_is_stale`.
- Latest current-version review is rejected: `blocked`.
- Latest current-version review is approved: `review_gate_satisfied`.
- Invalid plan safety flags or malformed inputs fail closed.

Only the newest review is authoritative. An older approval is never reused after a newer stale or rejected review.

## Safety boundary

A satisfied review gate is not generation authorization. Every response explicitly reports:

- `generationAuthorized: false`
- `executionInvoked: false`
- `queuePublished: false`
- `providerInvocation: false`
- `separateGenerationAuthorizationRequired: true`

The endpoint does not mutate review history, task state, approvals, budgets, assets, or Queue records. It does not call AI/image providers, incur generation costs, publish content, or change Worker/Queue/Cron configuration.

## Provenance

The report records its observation timestamp and the SHA-256 fingerprint of the exact current plan serialization. Review metadata is minimized to decision, timestamp, and whether its fingerprint matches the current plan. Review notes and internal identifiers are not returned.

## Validation

Run:

```sh
node --experimental-default-type=module tests/visual-execution-plan-preflight.test.mjs
node --experimental-default-type=module tests/visual-execution-plan-review-route.test.mjs
```
