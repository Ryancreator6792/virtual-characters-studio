# Owner Manual-Resume Inspection Fingerprint

## Purpose

The owner manual-resume preflight now returns a versioned SHA-256 fingerprint of the exact bounded inspection predicates consumed by the read-only eligibility evaluator.

- Fingerprint version: `v1`
- Algorithm: SHA-256 over a deterministic JSON projection.
- Inputs: task identity/state and lease metadata, checkpoint presence/stage/version/digest, execution-policy provenance and retry limits, verified effect identities/states/generations/timestamps, reconciliation lease metadata, approval state, and immutable resolution receipt metadata.
- The checkpoint body, task payload, provider data, operation keys, approval identifiers, lease credentials, and raw evidence inputs are never returned by the fingerprint helper or preflight response.

The fingerprint is an opaque change detector and audit reference. It is not a signature, authorization token, proof of eligibility, or permission to resume. A later atomic commit must re-read and revalidate every mutable predicate in the same D1 transaction that consumes authorization and writes the lifecycle event and dispatch outbox row.

## Preflight response

The owner-authenticated GET preflight includes:

- `snapshotFingerprint.version` and `snapshotFingerprint.sha256`;
- policy registry and resume-policy versions;
- checkpoint presence/validity and bounded stage identity plus the checkpoint content digest;
- the existing deny-by-default eligibility result.

A missing SHA-256 provider, malformed fingerprint, or unavailable inspection fails closed with HTTP 503. The route remains read-only and does not issue/consume authorization, mutate tasks, create dispatch intent, publish Queue messages, execute handlers, invoke providers, or change budgets.

## Validation

Unit tests prove deterministic output, SHA-256 format, privacy minimization, and fingerprint changes when checkpoint digest/stage version, effect state, approval state, policy provenance, or resolution receipt count changes. Route tests verify that the fingerprint and checkpoint summary are exposed without leaking effect identifiers or operation details, and that fingerprint failures fail closed.
