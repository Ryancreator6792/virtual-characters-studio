# AI Provider Outcome Classification Contract

## Purpose

Prevent untrusted provider SDK, network, response, task-input, or caller-context data from releasing AI budget reservations or authorizing a retry when an external operation may already have been applied.

## Scoped adapter capability

- The trusted outcome brand and constructor live inside the adapter executor module and are not exported.
- Each adapter invocation receives a frozen, invocation-scoped outcome capability as its third argument.
- The capability is created by the executor and is never accepted from request data or caller-controlled execution context.
- An adapter may use it only after validating provider-specific evidence that proves rejection occurred before the operation could be applied.
- The capability creates a private branded error; matching names, prototypes, message text, or a `providerOutcome` property are insufficient.
- The AI service may release reservations only for this executor-branded error or for its local test-only path that proves no adapter was invoked.

## Adapter authoring rules

1. Validate provider response/status using documented provider semantics before calling `createNotAppliedError`.
2. Do not wrap arbitrary SDK errors in the capability.
3. Never infer non-application from timeout, transport failure, missing response, or client-side cancellation unless provider-specific evidence proves the request was not accepted.
4. Keep credentials, raw request payloads, and full provider responses out of error messages and durable logs.
5. If the provider cannot prove non-application, throw an ordinary error; the outcome remains ambiguous.

## Verification boundary

Tests cover invocation-scoped capability delivery, caller-context injection resistance, spoofed properties, forged prototypes, budget retention for ambiguous failures, and release only for a trusted adapter outcome. They do not contact a provider or prove any provider's actual rejection semantics. No provider activation, production handler wiring, remote D1 mutation, Queue activation, or deployment is implied.
