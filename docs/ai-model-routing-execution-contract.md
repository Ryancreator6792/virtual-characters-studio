# AI Model Routing Execution Contract

## Purpose

Connect the VCS-owned model capability catalog to the live text-generation gateway. Provider adapters remain replaceable execution mechanisms; the catalog and router own model identity and capability eligibility.

## Request selection

- Resolve the canonical provider through the immutable provider registry.
- Resolve an explicit model or the single enabled catalog default for that provider.
- Treat model IDs as opaque, case-sensitive provider identifiers. Trim surrounding whitespace, but never case-fold or rewrite a model ID during lookup or selection.
- Require the `text-generation` capability for requests entering the text AI service.
- Reject unknown, disabled, cross-provider, ambiguous, or capability-incompatible models before database access, budget reservation, or provider execution.
- Pass the resolved catalog model ID to the adapter; adapters do not choose an implicit model for gateway requests.

## Response identity

- Require a completed adapter response with a non-empty provider and model identity.
- Require the response provider to match the selected provider.
- Require the response model ID to exactly match the selected catalog model ID.
- Reject identity mismatches before successful usage attribution or budget settlement. The existing failure logging and reservation-release path remains responsible for recording the failed request.

## Boundaries

- This contract wires only the existing text-generation catalog entries.
- It does not enable providers, add credentials, introduce automatic fallback, change pricing or budget policy, or claim quality/latency rankings.
- Image and other media pipelines retain their separate contracts until their capabilities are explicitly cataloged and validated.
- No remote D1 migration, provider activation, or manual Worker deployment is part of this change.
