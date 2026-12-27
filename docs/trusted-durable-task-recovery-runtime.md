# Trusted Durable Task Recovery Runtime

## Purpose

runTrustedDurableTaskRecoveryPass composes the bounded recovery scanner, recovery coordinator, durable lease store, and private read-only Observer handler registry behind one trusted server-side entry point.

## Invocation contract

- The default mode is preview; it performs bounded read-only candidate discovery and does not invoke the coordinator.
- Mutating behavior requires an explicit mode="recover" call.
- Task snapshots are loaded through getAgentTaskForRecovery, which returns the durable recovery fields needed for preflight but never returns the lease token.
- Handler authority is fixed to the private DURABLE_OBSERVER_HANDLERS registry. Callers cannot inject handlers or expand the durable task allowlist.
- The coordinator verifies recovery evidence, enforces the batch cap, fences expired leases, respects retry deadlines, and delegates due retries to the durable executor's atomic claim.
- An expired lease is classified and moved to retry_wait in one pass. It is not executed in that same pass. A later explicit pass may execute it only after its persisted retry time is due and all evidence, allowlist, authorization, and lease-claim checks succeed.
- The dedicated Nonprod Queue consumer invokes one bounded mutating recovery pass only after it has processed a batch containing at least one valid dispatch envelope whose exact event, task, and dedupe identity matches the durable outbox row. Malformed messages and well-formed messages without a matching durable outbox identity do not trigger recovery.

## Runtime and activation boundary

- The recovery function is explicitly invoked by the dedicated Nonprod Queue event handler; it is not self-scheduled.
- No HTTP route, Cron, scheduled trigger, public Worker entrypoint, or Production Worker is wired to recovery.
- The dedicated Nonprod Worker remains a separate entrypoint and Wrangler configuration. Deploying it is a separate operation that activates Queue consumption and requires explicit owner approval.
- The durable executor allowlist remains unchanged and contains only the existing read-only System Observer task types.
- No migration is applied, no remote D1 is accessed, and no Queue, Worker binding, secret, provider, feature flag, or deployment is changed by this source-level integration.
- Any broader task allowlist, automatic scheduled recovery, Production activation, or Worker deployment requires a separate reviewed change and explicit owner approval.

## Validation

Local SQLite integration coverage proves preview immutability, credential minimization, expired-lease classification with an audit record, delayed retry execution through the private allowlist, valid Queue-event-triggered recovery, and rejection of malformed/untrusted envelopes as recovery triggers.
