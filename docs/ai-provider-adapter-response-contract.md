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
- Invalid responses follow the ordinary execution-failure path: failure is logged against the selected provider and the reserved budgets are released according to the existing exact-count settlement rules.
- A validation failure does not trigger automatic provider fallback or a second generation request.

## Security and rollout boundary

This contract does not enable additional providers, change provider credentials, alter provider selection, modify budget limits, or activate paid services. Provider adapters remain replaceable behind the VCS-owned interface. Provider enablement and cost authorization remain separate controls.

## Regression evidence

The AI service failure/budget-release test suite verifies provider spoofing, missing model identity, and non-completed adapter status. Each case must fail before successful usage logging or budget settlement and must record failure against the originally selected provider.
