# AI Adapter Registry Integrity Contract

## Purpose

The VCS adapter registry must not expose a mutable registration object after validating it. A caller that retains the original adapter object must not be able to replace the registered `generate` function, and a consumer must not be able to overwrite the callable returned by the registry.

## Registration boundary

- Provider IDs are trimmed and normalized to lowercase before registration and lookup.
- The registry rejects blank identifiers and adapters without a callable `generate` method.
- Duplicate registrations are rejected after canonicalization.
- Registration captures the validated `generate` function and preserves its original receiver.
- The registry stores and returns a frozen, narrow adapter contract containing only the captured callable.
- Reassigning the source object's `generate` property after registration does not replace the registered callable.
- Consumers cannot replace the callable through the object returned by `getAdapter`.
- Adapter implementation state remains the adapter implementation's responsibility; the registry snapshot is not a deep freeze of provider internals.

## Lifecycle

Registration, lookup, listing, presence checks, and explicit removal remain in-memory operations. This contract does not add provider enablement, automatic fallback, retries, health scoring, paid-provider activation, or changes to budget policy.

## Validation

The dedicated Node.js test suite verifies canonical IDs, invalid registration contracts, duplicate rejection, callable snapshot behavior, receiver preservation, immutable returned contracts, sorted listing, and explicit removal.
