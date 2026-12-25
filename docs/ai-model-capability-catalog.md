# AI Model Capability Catalog

## Purpose

VCS maintains an explicit, provider-independent catalog of model identities and declared capabilities. The catalog is a routing input owned by VCS; provider adapters remain replaceable execution components.

## Catalog contract

- Every entry has an exact model ID, canonical provider ID, declared capabilities, and explicit enabled/default flags.
- Catalog entries and capability arrays are immutable snapshots.
- Provider eligibility is checked against the canonical provider registry at selection time. A model entry cannot make a disabled provider available.
- An omitted model ID resolves only to the explicitly marked default model for the requested provider.
- An explicit model ID must match the registered model ID exactly, preserving case. Provider IDs and capability identifiers are normalized separately; model IDs are opaque provider-defined identifiers and are never case-folded.
- Required capabilities are matched by exact normalized identifiers. Unsupported capabilities fail closed.
- Ambiguous default selection fails closed and requires an exact model ID.

## Current scope

The initial catalog contains only the existing Cloudflare text-generation model and the mock test model. It does not assert unverified pricing, latency, quality, context-window, privacy, or regional characteristics.

This catalog is a deterministic selection foundation. It does not yet change the AI request execution path, enable providers, introduce automatic fallback, or select models based on inferred task semantics.

## Safety boundaries

No provider credentials, enablement flags, model defaults in the live AI service, pricing, budget policy, remote data, or Worker runtime configuration are changed. Future routing dimensions must use verified metadata and remain budget-aware, auditable, and fail-closed.
