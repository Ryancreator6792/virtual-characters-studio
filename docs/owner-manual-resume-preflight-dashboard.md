# Owner Manual Resume Policy Preflight Dashboard

## Purpose

The owner-only page presents the existing manual-resume preflight as a readable, bounded policy report. It does not implement a second evaluator or infer eligibility from task status.

## Page and data endpoint

- Page: `GET /api/companion/owner/manual-resume-preflight`
- Data: `GET /api/companion/owner/manual-resume-preflights/{taskId}`
- Authentication: verified Cloudflare Access owner identity on both routes.
- Caching: disabled.

The page accepts a positive safe integer task ID, calls only the existing GET preflight endpoint, and renders the returned policy result, observation timestamp, policy provenance, checkpoint metadata, attempt/effect counts, and explicit safety flags. It intentionally does not display the snapshot digest or internal effect, approval, lease, provider, or authorization identifiers.

## Authority boundary

A positive result is a policy candidate only. It does not issue or consume an authorization, mutate a task, create dispatch intent, publish Queue work, claim a lease, invoke a handler/provider, or spend a budget. Every response continues to require a separate owner authorization and a later atomic commit that rechecks mutable predicates.

The page is GET-only, owner-authenticated, no-store, framed-denied, and uses DOM `textContent` for dynamic values. A task ID supplied by the query string is validated before prefill.

## Validation

Run:

```sh
node --experimental-default-type=module tests/owner-manual-resume-preflight-page.test.mjs
node --experimental-default-type=module tests/owner-manual-resume-preflight-route.test.mjs
node --experimental-default-type=module tests/owner-manual-resume-eligibility-evaluator.test.mjs
```


## Owner navigation

When the task ID field contains a valid positive safe integer, the page exposes a contextual link to the matching authorization lifecycle history page. The link is hidden for empty or invalid input and uses the same validated task ID; it remains a GET-only navigation and does not grant authorization or execution authority.
