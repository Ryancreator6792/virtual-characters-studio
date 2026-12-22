# Fresh Owner Manual Resume Authorization Consumption

## Purpose
This stage composes the existing one-time persistence primitive into a trusted server-side consumption service. It does not add an HTTP route or grant a new Owner Companion permission.

## Required checks
- The principal must be the verified owner principal resolved by the trusted Cloudflare Access execution-context resolver.
- The authorization must exist for that owner and exact task, use the fixed `manual_resume` scope, remain unexpired, and be neither revoked nor consumed.
- Current task state is reloaded from D1 and a new read-only durable recovery inspection is performed.
- The inspection must pass the existing freshness and exact-task-snapshot policy.
- A canonical SHA-256 digest is recomputed from the current inspection and must exactly match the digest persisted when the authorization was issued.
- The D1 consumption update is conditionally fenced to the exact inspected task snapshot (`status`, `recovery_state`, `lease_generation`, and `updated_at`) in the same atomic batch as the append-only consumption audit event.

## Failure behavior
Identity uncertainty, missing or stale task evidence, changed evidence, invalid authorization state, digest failure, and persistence errors fail closed. A stale or changed task snapshot cannot consume the authorization. Replays and concurrent attempts are rejected by the conditional one-time state transition and immutable audit constraints.

## Explicit non-capabilities
Successful consumption records only that the authorization was used. It does not resume or retry a task, mutate task state, acquire or release a lease, dispatch Queue/Cron work, invoke a provider, or deploy a Worker. No HTTP route, Worker entrypoint, Owner Companion permission, execution allowlist, or production configuration is added.
