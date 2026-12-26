# AI Provider Adapter Response Contract

## Purpose

The AI Gateway must preserve provider identity and usage attribution across replaceable provider adapters. An adapter response is untrusted until its contract has been validated. Provider identity is part of the cost-governance and audit boundary, not descriptive metadata.

## Required synchronous response

Every successful text-generation adapter response must contain:

- `provider`: the canonical provider ID selected by VCS. It must match the selected adapter's provider ID after trimming and case normalization.
- `model`: a non-empty identifier for the model that actually handled the request. The adapter may return a canonical resolved model identifier when the provider uses aliases.
- `output`: a non-null result payload.
- `status`: `completed`. An adapter must not return a failed, pending, or otherwise non-terminal result as a successful synchronous response.
- `usage`: usage metadata when the provider supplies it; unavailable metrics must remain unavailable rather than being fabricated.

## Enforcement

The adapter executor validates the response before it reaches usage logging or budget settlement.

- A provider mismatch is rejected. Usage must never be attributed to a different provider than the one VCS selected.
- A missing or blank model identifier is rejected because model-level pricing and audit attribution require a resolved identity.
- Any status other than `completed` is rejected.
- The normalized selected provider ID and trimmed resolved model ID are returned downstream after validation.
- Invalid responses follow the execution-failure path and are logged against the selected provider. Because the provider may already have completed the external operation, response-validation failures are ambiguous and keep the budget reservation active for reconciliation.
- An adapter exception is ambiguous by default. Only a trusted adapter may set `error.providerOutcome = "not_applied"` when it can authoritatively prove the provider did not apply the operation.
- The adapter executor preserves only that exact classification across its error boundary. Arbitrary error fields, response bodies, and credentials are not promoted into the budget decision.
- A budget reservation is released after an execution error only when the trusted adapter classification is `not_applied`, or when the local pre-adapter failure path proves that no provider invocation occurred. All other provider outcomes retain the reservation.
- An ambiguous outcome does not trigger automatic provider fallback, a second generation request, or automatic reservation release. It requires a separately audited reconciliation decision.

## Security and rollout boundary

This contract does not enable additional providers, change provider credentials, alter provider selection, modify budget limits, or activate paid services. Provider adapters remain replaceable behind the VCS-owned interface. Provider enablement and cost authorization remain separate controls.

## Regression evidence

The AI service failure/budget-release test suite verifies provider spoofing, missing model identity, and non-completed adapter status. Each case must fail before successful usage logging or budget settlement and must record failure against the originally selected provider.

## Provider outcome classification

The adapter error contract has two relevant outcomes:

- **`not_applied`**: the adapter has authoritative provider-specific evidence that the request was rejected before the external effect could occur. The AI service may release the reservation after failure logging.
- **Unknown / ambiguous**: timeout, connection loss, malformed or mismatched response, missing usage data, validation failure, or any exception without the exact trusted classification. The reservation remains active. Do not infer non-application from a missing response.

The classification is an adapter-owned assertion, not a caller or task-input field. It must not be set from generic network errors or guessed from HTTP status unless the provider contract proves that status is authoritative. Retained reservations are not automatically retried or released by this change; reconciliation remains a separate controlled workflow.

