# Journal-Guarded Provider Dispatch Contract

## Purpose

Provide one reusable boundary between trusted durable task handlers and provider adapters. The boundary derives deterministic operation identity from the durable task, workflow stage, and logical purpose, then requires a durable effect record and a successful lease-fenced `beginDispatch` transition before every provider invocation performed through this helper.

## Dispatch protocol

1. The caller supplies the durable `taskId`, stable workflow `stage`, logical `purpose`, operation type, provider name, and a non-secret `requestIdentity`.
2. The helper derives the operation key and SHA-256 request fingerprint through `createAgentTaskProviderEffectIdentity`. Callers cannot inject a random, retry-specific, or lease-specific key.
3. The helper calls the executor-owned `effects.prepare` operation before any provider call, passing only the derived identity and bounded metadata.
4. Only a record still in `prepared` may proceed. Existing `applied` or `reconciled_applied` records are returned as already applied. `dispatching`, `unknown`, `not_applied`, and reconciled-not-applied records are never automatically redispatched by this helper.
5. The helper requires `beginDispatch` to return `transitioned: true`. Otherwise the provider adapter is not invoked.
6. The provider adapter receives the deterministic operation key as its idempotency key, together with the fingerprint and correlation metadata.
7. A successful provider response is recorded with `markApplied`. If this confirmation cannot be persisted, the operation remains ambiguous and task completion remains blocked.
8. A provider exception is treated as `unknown` by default. Only an explicit provider-specific classifier that proves the operation was not applied may record `not_applied`.

## Request and security rules

- `requestIdentity` must contain only non-secret fields that materially identify the exact provider request, including model/provider options and resource identifiers.
- The trusted caller must keep `requestIdentity` aligned with the actual adapter payload. The helper does not infer or inspect credentials, headers, or provider-specific payload transformations.
- The separate `request` adapter payload is never written to the effect journal. Credentials must remain inside trusted server-side adapter closures and must not be copied into `requestIdentity`.
- Retries for the same logical operation reuse the same task, stage, and purpose. A distinct logical effect requires a distinct purpose or stage.
- Provider adapters must actually support and honor the supplied idempotency key before claiming duplicate-call protection. A provider that lacks idempotency support requires a separate, explicitly reviewed reconciliation strategy.
- The helper never retries a provider request itself and never treats an ambiguous failure as proof that the provider did not apply the operation.
- The caller must check the returned outcome and must not bypass this helper for provider calls governed by this contract.

## Verification boundary

Synthetic tests prove deterministic identity derivation, retry stability, request fingerprint changes, call ordering, fail-closed behavior, payload/journal separation, and ambiguous-outcome handling. They do not contact external providers, verify provider-side idempotency, access remote D1 or live Queue, or deploy a Worker. This is an opt-in reusable boundary; it does not wire an existing production task handler or claim exactly-once external effects.


## Budgeted lifecycle hooks

The reusable dispatcher accepts trusted server-side lifecycle hooks around the durable dispatch boundary:

- `beforeDispatch` runs after effect preparation and before the lease-fenced dispatch transition. It may reserve resources, but must fail closed.
- `onNotDispatched` runs when the durable dispatch transition is not confirmed; any confirmed pre-dispatch reservation may be released.
- `onNotApplied` runs only after the journal confirms an authoritative `not_applied` transition.
- `beforeMarkApplied` runs after a provider response but before the journal is marked applied. Budgeted AI use records usage and settles its reservation here. If finalization fails, the dispatcher attempts to mark the effect unknown and refuses success.

These callbacks are trusted server code, not request-body inputs. The budgeted AI wrapper composes them with idempotent multi-scope reservations. It deliberately leaves the existing `generateWithAI` entrypoint and production task handlers unchanged until a separate allowlisted handler integration is reviewed.
