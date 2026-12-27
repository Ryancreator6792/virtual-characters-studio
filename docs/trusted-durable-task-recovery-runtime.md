# Trusted Durable Task Recovery Runtime

## Purpose

runTrustedDurableTaskRecoveryPass composes the existing bounded recovery scanner, recovery coordinator, durable lease store, and private read-only Observer handler registry behind one trusted server-side entry point.

## Invocation contract

- The default mode is preview; it performs bounded read-only candidate discovery and does not invoke the coordinator.
- Mutating behavior requires an explicit mode="recover" call.
- Task snapshots are loaded through getAgentTaskForRecovery, which returns the durable recovery fields needed for preflight but never returns the lease token.
- Handler authority is fixed to the private DURABLE_OBSERVER_HANDLERS registry. Callers cannot inject handlers or expand the durable task allowlist.
- The coordinator continues to verify recovery evidence, enforce the batch cap, fence expired leases, respect retry deadlines, and delegate due retries to the durable executor's atomic claim.
- An expired lease is classified and moved to retry_wait in one pass. It is not executed in that same pass. A later explicit pass may execute it only after its persisted retry time is due and all evidence, allowlist, authorization, and lease-claim checks succeed.

## Runtime and activation boundary

- This is a callable server-side composition only. It is not registered on an HTTP route, Queue consumer, Cron, scheduled trigger, or Worker entrypoint.
- automaticTriggerEnabled remains false.
- The durable executor allowlist remains unchanged and contains only the existing read-only System Observer task types.
- No migration, remote D1 access, Queue activation, Worker binding, secret, provider, feature flag, or deployment is changed.
- Any future automatic trigger, broader task allowlist, or production activation requires a separate reviewed change and explicit owner approval.

## Validation

The local SQLite integration test proves preview immutability, credential minimization, expired-lease classification with an audit record, delayed retry execution through the private allowlist, and fail-closed runtime configuration.
