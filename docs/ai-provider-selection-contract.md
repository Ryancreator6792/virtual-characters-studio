
# AI Provider Selection Contract

## Purpose

VCS owns provider selection and keeps provider integrations replaceable. Provider identifiers must be resolved consistently before adapter execution, and registry configuration must not be mutable through runtime references.

## Provider identity

- Provider IDs are trimmed and normalized to lowercase before lookup.
- Only explicitly registered own properties are valid provider IDs.
- Prototype-inherited names such as `constructor`, `toString`, and `__proto__` are never valid providers.
- Non-string and blank identifiers are rejected as unknown.
- The selected provider ID returned to the AI service is the canonical normalized ID.

## Registry integrity

- The provider registry and each provider definition are immutable.
- Provider enablement remains an explicit registry decision.
- Disabled providers remain unavailable even when the caller supplies different casing or surrounding whitespace.
- The router returns immutable selection metadata.
- Listing available providers does not expose disabled providers as selectable.

## Routing and fallback boundary

This contract hardens explicit provider selection; it does not introduce automatic fallback, enable additional providers, alter model pricing, or change budget policy. A request must continue to fail closed when its explicitly selected provider is unknown or disabled. Any future capability-based routing or fallback policy must be separately specified, budget-aware, auditable, and tested for duplicate-execution safety.

## Validation

The dedicated model-router test suite covers canonicalization, invalid types, blank IDs, prototype-inherited property names, disabled providers, registry immutability, immutable selection metadata, and enabled-provider listing.
