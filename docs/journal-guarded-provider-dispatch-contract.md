# Journal-Guarded Provider Dispatch Contract

## Purpose

Provide one reusable boundary between trusted durable task handlers and provider adapters. The boundary makes a durable effect record and a successful lease-fenced `beginDispatch` transition prerequisites for every provider invocation performed through this helper.

## Dispatch protocol

1. The caller supplies a stable logical `operationKey`, operation type, provider name, and canonical lowercase SHA-256 request fingerprint.
2. The helper calls the executor-owned `effects.prepare` operation before any provider call.
3. Only a record still in `prepared` may proceed. Existing `applied` or `reconciled_applied` records are returned as already applied. `dispatching`, `unknown`, `not_applied`, and reconciled-not-applied records are never automatically redispatched by this helper.
4. The helper requires `beginDispatch` to return `transitioned: true`. Otherwise the provider adapter is not invoked.
5. The provider adapter receives the stable operation key as its idempotency key, together with the request fingerprint and correlation metadata.
6. A successful provider response is recorded with `markApplied`. If that confirmation cannot be persisted, the operation remains ambiguous and task completion remains blocked.
7. A provider exception is treated as `unknown` by default. Only an explicit provider-specific classifier that proves the operation was not applied may record `not_applied`.

## Security and retry rules

- The helper never generates a new operation key on retry and never retries a provider request itself.
- Provider adapters must actually support and honor the supplied idempotency key before claiming duplicate-call protection. A provider that lacks idempotency support requires a separate, explicitly reviewed reconciliation strategy.
- The request fingerprint must be computed by the caller from a canonical representation of the exact provider request. This helper validates the digest shape but does not choose canonicalization rules.
- Provider response bodies and credentials are not written to the effect journal. The optional provider operation ID is bounded and recorded only after a successful response.
- A caller must check the returned outcome and must not bypass the helper for provider calls governed by this contract.
- This is an opt-in reusable boundary. It does not wire any existing production task handler, activate a provider, or claim exactly-once external effects.

## Verification boundary

Unit tests use synthetic provider adapters and an in-memory journal double. They prove call ordering, stable idempotency-key forwarding, fail-closed behavior, and ambiguous-outcome handling. They do not contact external providers, verify a provider's idempotency implementation, access remote D1 or live Queue, or deploy a Worker.
