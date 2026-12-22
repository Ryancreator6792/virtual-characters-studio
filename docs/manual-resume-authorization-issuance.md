# Fresh Owner Manual-Resume Authorization Issuance

## Scope
This stage composes the trusted owner identity, a server-loaded task snapshot, a fresh read-only recovery inspection, the PR #168 snapshot-binding validator, a server-derived SHA-256 digest, and the single-use D1 persistence primitive from Stage B9.

## Trust boundaries
- The caller must pass only the internal principal returned by `resolveOwnerAccessPrincipal` using the Worker execution context and configured owner email.
- The task snapshot is loaded from `agent_tasks` inside the service. Request-body task snapshots, actor IDs, timestamps, digests, and authorization IDs are not accepted.
- Recovery inspection is executed inside the service against the trusted D1 binding.
- Inspection must be verified, non-executing, no older than 60 seconds, and match task status, recovery state, lease generation, and update timestamp exactly.
- The digest is computed server-side from a versioned canonical projection of stable task/evidence identity. Observation timestamps, derived classification, active-lease flags, pending-approval counts, and section observation timestamps are excluded because they can change solely as time passes; their underlying expiry timestamps and durable approval/lease identities remain bound. The integrity snapshot also binds the full validated side-effect/event journal and recovery-audit identity, not merely record counts.
- Inspection freshness is checked separately (maximum 60 seconds), so excluding observation time from the digest does not weaken the freshness gate.
- The persisted authorization expires within 15 minutes and is atomically paired with its append-only issuance audit.

## Digest stability
The SHA-256 tuple is versioned (`owner-manual-resume-inspection:v1`). A fresh inspection of unchanged durable evidence produces the same digest even when time-derived report fields change. A changed task snapshot or verified side-effect identity produces a different digest. Tests cover these properties.

## Explicit non-capabilities
This module is the trusted issuance service used by the existing owner-only Owner Companion issuance route. It does not consume or revoke the authorization, change task state, acquire/release a lease, enqueue Queue/Cron work, invoke a provider, resume/retry a task, or deploy anything. This change does not add a new route or expand Owner Companion permissions.

## Rollout
Migration 0016 remains repository-only. No remote D1 migration or Production deployment is performed. A future route/runtime integration requires separate review and owner approval.
