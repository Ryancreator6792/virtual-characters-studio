# Owner Reconciliation Read-Only Queue

## Purpose

The Owner Companion overview includes a bounded read-only snapshot of durable effects that remain ambiguous and require owner reconciliation review.

## Query contract

The read model selects only tasks in `failed / awaiting_reconciliation` and effects in `unknown`. It is bounded to at most 50 rows and orders the oldest unresolved effect first, with stable task/effect tie-breakers.

Each response includes an observation timestamp and source-table provenance. A section-level availability wrapper in the Owner Companion overview distinguishes an unavailable query from a genuinely empty queue.

## Snapshot integrity

Every returned row is validated before it is exposed. Task and effect identifiers must be positive safe integers; task/effect states must match the query contract; agent roles and operation metadata must be non-empty, bounded, and free of leading or trailing whitespace.

Persisted timestamps must be canonical UTC ISO-8601 values, either whole-second UTC timestamps or timestamps with exactly millisecond precision. Impossible calendar dates, timezone offsets, loose date formats, and non-canonical fractional precision fail closed. The observation timestamp follows the same contract.

## Data minimization

The read model exposes task/effect identifiers, agent role, operation type, state, sanitized error class, and creation/update timestamps. It never returns operation keys, provider operation IDs, request fingerprints, evidence payloads/digests, approval IDs, or reconciliation lease credentials.

## Safety boundary

This is a SELECT-only read model. It does not acquire or release reconciliation leases, consume approvals, resolve effects, resume tasks, enqueue work, publish Queue messages, invoke task handlers, or call providers. The existing preflight and commit routes remain separate owner-authenticated capabilities with their own evidence and approval requirements.

## Validation

The focused Node.js test suite covers bounded ordering inputs, privacy minimization, canonical timestamp and identity validation, empty results, unavailable storage, and the absence of write-capable database calls. The dedicated workflow runs this suite with the related recovery scanner and Owner Companion overview route contracts.
