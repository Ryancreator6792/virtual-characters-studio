# Durable Side-Effect Journal — Design Contract

## Status and scope

This document defines the next Stage B/C design boundary for recording external side effects performed by durable agent tasks. It is a design artifact only. It does not add a migration, runtime caller, provider integration, Queue activation, binding, secret, feature flag, or deployment.

The current lease-recovery helper requires the caller to pass `sideEffectOutcome`. That is fail-closed at the function boundary, but the value is not yet derived from durable evidence. A process crash can therefore leave no authoritative record of whether an external request was dispatched or applied. No automatic lease-recovery caller may be wired until this gap is closed.

## Goals

- Make each external operation identifiable and auditable across task attempts.
- Persist intent before any network/provider call.
- Treat a crash after dispatch intent as ambiguous unless authoritative evidence resolves it.
- Prevent retries from creating duplicate paid or externally visible operations.
- Keep operation evidence separate from lease ownership; a new lease must not erase prior attempt history.
- Preserve append-only task events and correlation IDs.
- Keep current execution allowlist and approval/budget gates unchanged.

## Proposed operation identity

Each operation has:
- `task_id`: owning durable task.
- `operation_key`: stable logical key derived from task + workflow stage + operation purpose; it must remain stable across lease generations and retries for the same logical effect.
- `operation_type`: bounded identifier such as `image.generate`, `publish.post`, or `provider.request`.
- `request_fingerprint`: SHA-256 of canonical, non-secret request identity; never store prompts, credentials, or sensitive payloads merely for correlation.
- `provider` and optional `provider_operation_id`: metadata only, with provider response bodies excluded by default.
- `attempt_generation`: immutable lease generation that first prepared the logical operation.
- `last_lease_generation`: latest live lease generation permitted to advance the effect record. A newer valid lease may adopt a pre-dispatch `prepared` record or reconcile an `unknown` record; it may not redispatch an operation already in `dispatching`, `applied`, or another terminal state.
- `state`: one of the states below.
- timestamps for preparation, dispatch intent, resolution, and last update.

The uniqueness boundary is `(task_id, operation_key)`, not lease generation. A retry must look up the same logical operation rather than create a fresh paid operation identity. If a genuinely new effect is intended, it must use a distinct, deterministic operation key and pass the same authorization and budget checks.

## State machine

1. `prepared`: operation identity and request fingerprint are durably recorded; no external call is permitted yet.
2. `dispatching`: a durable transition is committed immediately before the external call. From this point, a crash or timeout is ambiguous unless an authoritative provider response proves otherwise.
3. `applied`: authoritative evidence confirms the effect occurred. Never automatically dispatch the same operation again.
4. `not_applied`: authoritative evidence confirms no effect occurred. A retry may be considered only after lease, retry-budget, approval, and budget fences are rechecked.
5. `unknown`: outcome cannot be established. Must enter reconciliation; no automatic resubmission.
6. `reconciled_applied` / `reconciled_not_applied`: append-only resolution evidence records the manual or provider-backed reconciliation result. The original dispatch record is not overwritten.

Allowed transitions:
- prepared -> dispatching
- prepared -> not_applied (only if the system can prove dispatch never began)
- dispatching -> applied | not_applied | unknown
- unknown -> reconciled_applied | reconciled_not_applied
- terminal states do not transition back to dispatching. A new logical operation requires a new key and fresh policy checks.

A Worker crash after `dispatching` but before the network call is intentionally treated as ambiguous. This conservative false-positive is preferable to an accidental duplicate paid action.

## Persistence and atomicity proposal

Use a dedicated `agent_task_effects` table with a unique constraint on `(task_id, operation_key)`, plus an append-only `agent_task_effect_events` table or equivalent append-only event records. Each transition must be a conditional update with expected prior state and a corresponding event insert in one D1 batch/transaction boundary. Event `attempt_generation` records the lease generation performing that transition, while the effect's original `attempt_generation` remains immutable.

The schema must enforce:
- bounded lengths and enumerated state values;
- foreign keys to `agent_tasks` with restrictive deletion;
- no update/delete of immutable event rows;
- uniqueness of logical operation identity;
- request fingerprint format/length;
- no secret or raw credential columns;
- explicit timestamps and correlation identifiers.

If the current D1/SQLite capabilities cannot guarantee a conditional state update and matching event insert atomically in a single batch, the implementation must fail closed and document the limitation rather than claim atomic auditability.

## Runtime protocol

1. Validate task authorization, operation allowlist, approval gates, and budget reservation before preparing an effect.
2. Create or load the stable operation record. If the key exists with a different request fingerprint or operation type, reject as a conflict.
3. Persist `prepared` and its event.
4. Recheck current lease and all required gates.
5. Persist `dispatching` and its event immediately before the external call.
6. Call the provider using its idempotency key when supported. The provider key must be stable and derived from the logical operation key; do not assume every provider supports idempotency.
7. Persist the confirmed result and provider reference. If the response is lost, timeout is ambiguous, or persistence after the call fails, leave the operation unresolved/unknown and require reconciliation.
8. Task retry/recovery policy derives `sideEffectOutcome` from all operation records for the current logical stage. It must never trust an arbitrary caller string when an operation record exists or when external work may have started.
9. A task with any unresolved operation remains in `awaiting_reconciliation`; no retry or Queue redelivery may dispatch it again automatically.

## Security, privacy, and cost controls

- Never store API keys, authorization headers, full provider responses, or raw payment data.
- Store only the minimum non-secret evidence needed to reconcile: provider name, provider operation ID, request fingerprint, status, timestamps, bounded error class, and correlation ID.
- Every retry must revalidate task permission, owner approval, provider enablement, and budget reservation/settlement idempotency.
- This design does not enable paid providers, publishing, external communications, or Owner Companion writes.
- No exactly-once guarantee is claimed. The target is at-least-once delivery with idempotent operation identity and conservative reconciliation.

## Required tests before runtime integration

- duplicate prepare with same key/fingerprint returns the same logical operation;
- same key with conflicting fingerprint/type is rejected without mutation;
- concurrent prepare attempts create one operation;
- dispatching is persisted before handler invocation;
- crash after dispatching remains ambiguous and is never auto-retried;
- provider confirms applied, then local result persistence fails: recovery remains reconciliation-required;
- confirmed not-applied permits only a policy-checked retry;
- stale lease cannot change operation state;
- a newer lease can safely adopt a `prepared` operation and advance it to `dispatching` without changing the immutable original preparation generation;
- a newer lease can reconcile an `unknown` operation, but cannot redispatch it;
- a stale lease cannot advance an effect after a newer lease adopts or transitions it;
- duplicate Queue delivery does not create a second logical effect;
- reconciliation resolution is append-only and auditable;
- budget and approval gates are rechecked before every dispatch.

## Delivery sequence

- **B1 — contract/schema:** review this state machine, exact table shape, event semantics, and legacy compatibility.
- **B2 — isolated persistence:** implement schema and D1 store in an isolated Nonprod database; no production migration.
- **B3 — crash-window tests:** test concurrent writers, stale leases, process loss at every boundary, and persistence failures.
- **C1 — read-only integration:** wire only to synthetic read-only operations first.
- **C2 — paid/external integration:** requires a separate reviewed change and explicit Owner approval; no provider activation is implied.

## Explicit non-goals

- No migration or schema mutation in this document.
- No automatic recovery caller or scheduled worker.
- No Queue consumer/producer activation.
- No Production D1 or Worker change.
- No provider activation, paid spend, publishing, or external communication.
