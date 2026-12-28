# Owner Durable Recovery Workspace

## Route

`GET /api/companion/owner/recovery-workspace`

The page is protected by the shared Cloudflare Access owner identity resolver. It is GET-only, no-store, frame-denied, and uses a restrictive Content Security Policy. It does not accept credentials in the page or persist browser tokens.

## Data sources

The workspace composes existing read-only sources without creating a second evaluator:

- `GET /api/companion/owner/overview` supplies independently statused recovery-candidate and manual-resume outbox sections. Each section retains its own source and observation timestamp.
- `GET /api/companion/owner/recovery-inspections/{taskId}` supplies a privacy-minimized inspection for one selected task.
- Existing manual-resume policy preflight and authorization-history pages remain separate destinations and independently enforce owner identity.

Unavailable sections are shown as unavailable, never as zero or healthy. The page displays only bounded candidate/outbox rows and safe inspection metadata. It does not render task payloads, lease credentials, authorization identifiers, audit IDs, approval IDs, raw effect evidence, or fingerprint digests.

## Authority boundary

This workspace is an operational inspection surface only. It does not issue, consume, or revoke authorizations; mutate tasks; create dispatch intent; publish Queue work; claim leases; invoke handlers or providers; or change budgets. A candidate classification or policy preflight result is not execution authority. Existing atomic owner authorization and commit controls remain independently enforced.

## Validation

Run:

```sh
node --test tests/owner-recovery-workspace-page.test.mjs
```

The dedicated GitHub Actions workflow runs the page contract test on relevant pull requests and pushes to `main`.


## Client-side integrity

The inspection panel is the element with ID \`inspection\`. The page contract test verifies that every literal \`byId(...)\` reference resolves to an element declared in the rendered document and that the embedded client script parses as JavaScript. This catches broken inspection-panel wiring before merge.
