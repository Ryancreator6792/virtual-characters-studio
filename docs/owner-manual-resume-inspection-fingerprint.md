# Owner Manual-Resume Inspection Fingerprint

## Purpose

The owner manual-resume preflight returns a versioned SHA-256 fingerprint of the exact bounded inspection predicates consumed by the read-only eligibility evaluator.

- Fingerprint version: `v1`
- Algorithm: SHA-256 over a deterministic JSON projection.
- Inputs: task identity/state and lease metadata, checkpoint presence/stage/version/digest, execution-policy provenance and retry limits, verified effect identities/states/generations/timestamps, reconciliation lease metadata, approval records, and immutable resolution receipt metadata.
- Observation timestamps and derived activity/count flags are intentionally excluded from snapshot identity. Their underlying timestamps and immutable records remain bound; freshness and current activity are evaluated separately by policy and commit-time SQL predicates.
- The checkpoint body, task payload, provider data, operation keys, approval identifiers, lease credentials, and raw evidence inputs are never returned by the fingerprint helper or preflight response.

The fingerprint is an opaque change detector and audit reference. It is not a signature, authorization token, proof of eligibility, or permission to resume.

## Atomic authorization binding

The trusted authorization issuance and commit paths compose this versioned fingerprint into the persisted authorization inspection digest. Issuance computes it from a fresh server-side D1 inspection; commit reloads recovery evidence and recomputes the digest before any write. The D1 batch then independently rechecks the mutable task, effect, resolution-receipt, lease, and approval predicates in its conditional statements.

A changed fingerprint therefore invalidates the persisted authorization digest, while observation-time-only changes do not invalidate an otherwise identical state snapshot. The fingerprint is not accepted from the client and cannot be used to supply or override server-side evidence.

## Preflight response

The owner-authenticated GET preflight includes:

- `snapshotFingerprint.version` and `snapshotFingerprint.sha256`;
- policy registry and resume-policy versions;
- checkpoint presence/validity and bounded stage identity plus the checkpoint content digest;
- the existing deny-by-default eligibility result.

A missing SHA-256 provider, malformed fingerprint, or unavailable inspection fails closed with HTTP 503. The preflight route remains read-only and does not issue/consume authorization, mutate tasks, create dispatch intent, publish Queue messages, execute handlers, invoke providers, or change budgets.

## Validation

Unit tests prove deterministic output, SHA-256 format, privacy minimization, stable identity across observation-time and derived-flag changes, and fingerprint changes when checkpoint digest/stage version, effect state, approval records, policy provenance, or resolution receipt count changes. Authorization issuance tests prove that the persisted digest remains stable across observation-only changes and changes when trusted snapshot state changes. Local D1 integration tests continue to validate atomic authorization consumption, task transition, event/outbox creation, replay, concurrency, and rollback.
