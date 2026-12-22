# Owner manual-resume authorization route

## Endpoint

`POST /api/companion/owner/manual-resume-authorizations`

The route is mounted in the Worker entrypoint and protected by the existing Cloudflare Access execution-context identity resolver. It accepts only a same-origin JSON request with one field: a positive integer `taskId`.

## Trust and request controls

- Owner identity is resolved from `ctx.access.getIdentity()` and matched against `OWNER_ACCESS_EMAIL`; request headers and body cannot supply a principal.
- The route requires an exact same-origin `Origin`, JSON content type, a body no larger than 1 KiB, and an exact one-key schema.
- Task state, recovery evidence, and authorization digest are loaded and composed server-side.
- Responses omit owner email, task payloads, lease credentials, and inspection digest.

## Effect boundary

A successful response is a short-lived authorization receipt only. It does not consume the receipt, change task state, acquire or release a lease, dispatch a queue message, resume or retry a task, or invoke a provider.

The route requires the repository migration `0016_manual_resume_authorization.sql` to have been applied to the target D1 database. If the schema is absent or any inspection/persistence step fails, the endpoint fails closed with a generic service-unavailable response. This change does not apply migrations to remote D1 and does not deploy the Worker.

## Verification

Run `node --test tests/owner-manual-resume-authorization-route.test.mjs` together with the existing manual-resume issuance and policy tests.
