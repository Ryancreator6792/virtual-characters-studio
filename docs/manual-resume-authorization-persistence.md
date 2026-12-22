# Manual Resume Authorization Persistence

## Purpose
Stage B9 adds durable storage for a narrowly scoped, owner-only manual-resume authorization. It is a governance and persistence primitive, not a task executor.

Each record binds the verified owner principal, one task ID, the fixed manual_resume scope, a SHA-256 digest of inspected recovery evidence, issue time, and an expiry no more than 15 minutes later. It is single-use and may be revoked before consumption. Issuance, revocation, and consumption append immutable audit events in the same D1 batch as the corresponding state change.

## Security boundary
- The caller must resolve owner identity from trusted Cloudflare Access/Worker context; request-body actor IDs are not trusted.
- The caller must derive the inspection digest from trusted server-side inspection data and re-evaluate current recovery policy before issuing or consuming.
- Conditional SQL repeats owner, task, scope, digest, expiry, revocation, and unused predicates.
- Audit writes and authorization state changes are atomic; failed audit insertion rolls back the transition.
- Authorization identity fields and audit events are immutable.
- This authorization cannot replace an owner reconciliation approval.

## Explicit non-capabilities
Consuming an authorization only records that the one-time manual authorization was used. It does not resume or retry a task, change task state, acquire or release a lease, enqueue Queue/Cron work, invoke a provider, or deploy anything. No route, Worker entrypoint, Owner Companion permission, or execution allowlist is added.

Migration 0016_manual_resume_authorization.sql is repository-only. Applying it to any remote D1 database requires separate explicit approval and migration review.
