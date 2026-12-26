# AI Provider Outcome Classification Contract

## Purpose

Prevent untrusted provider SDK, network, or response errors from releasing AI
budget reservations or authorizing a retry when the external operation may
already have been applied.

## Trusted not-applied evidence

- A provider adapter may throw `ProviderNotAppliedError` only after validating
  provider-specific evidence that proves the request was rejected before it
  could be applied.
- The error is branded by a private in-memory `WeakSet`; matching names,
  prototypes, message text, or a `providerOutcome` property are insufficient.
- `executeAIRequest` preserves the trusted classification only when the
  original thrown object carries that private brand.
- The AI service releases reservations only for the branded error or for its
  local test-only failure path, which proves that no adapter was invoked.
- Generic exceptions, timeouts, connection resets, malformed responses, and
  forged marker properties remain ambiguous. Their reservations are retained
  for reconciliation.

## Adapter authoring rules

1. Validate the provider response/status using the provider's documented
   semantics before constructing `ProviderNotAppliedError`.
2. Do not wrap arbitrary SDK errors in `ProviderNotAppliedError`.
3. Do not infer non-application from a timeout, transport failure, missing
   response, or client-side cancellation unless provider-specific evidence
   proves the request was not accepted.
4. Keep credentials, raw request payloads, and full provider responses out of
   the error message and durable logs.
5. If the provider cannot prove non-application, leave the outcome ambiguous.

## Verification boundary

Tests cover typed classification, spoofed properties, forged prototypes,
budget retention for ambiguous failures, and release only for the trusted
typed error. They do not contact a provider or prove any provider's actual
rejection semantics. No provider activation, production handler wiring,
remote D1 mutation, Queue activation, or deployment is implied.
