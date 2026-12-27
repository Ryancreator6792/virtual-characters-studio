# Owner Recovery Inspection Route

## Purpose

The authenticated Owner Companion can request a detailed, read-only inspection for one durable task by ID. This complements the bounded recovery candidate list and provides evidence, lease, approval, checkpoint, retry-policy, budget-reservation, and resolution-receipt context for owner review.

## Route

- Method: `GET`
- Path: `/api/companion/owner/recovery-inspections/{taskId}`
- Authentication: verified Cloudflare Access owner identity.
- Storage: existing D1 binding; read-only inspection statements only.
- Response caching: disabled.

Task IDs must be positive safe integers in canonical decimal form. The route does not accept caller-supplied task snapshots, policy decisions, evidence, or authorization data.

## Privacy and provenance

The route returns an explicit allowlisted view of the inspection report. It omits evidence fingerprint inputs, operation keys, request keys, reservation IDs, approval IDs, reconciliation actor IDs, lease credentials, task payloads, checkpoint bodies, and provider request/response data. Checkpoints are represented only by presence, validity, stage identity/version, and a SHA-256 digest.

The underlying inspection continues to report per-section source, observation timestamp, access status, and record count. Unavailable sections remain unavailable; they are never represented as empty or verified.

## Safety boundary

This endpoint is discovery only. It does not issue, consume, or revoke an authorization; mutate a task; claim or renew a lease; run eligibility evaluation; publish Queue work; invoke a coordinator, executor, or provider; or alter budgets. The response always declares `safeToResume: false` and `executionInvoked: false`.

A successful inspection is not approval or execution authority. Existing policy evaluation, distinct owner authorization, atomic commit fencing, outbox dispatch, and trusted executor boundaries remain separate.
