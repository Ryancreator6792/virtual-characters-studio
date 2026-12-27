# Owner Reconciliation Read-Only Queue

## Purpose

The Owner Companion overview includes a bounded read-only snapshot of durable effects that remain ambiguous and require owner reconciliation review.

## Query contract

The read model selects only tasks in `failed / awaiting_reconciliation` and effects in `unknown`. It is bounded to at most 50 rows and orders the oldest unresolved effect first, with stable task/effect tie-breakers.

Each response includes an observation timestamp and source-table provenance. A section-level availability wrapper in the Owner Companion overview distinguishes an unavailable query from a genuinely empty queue.

## Data minimization

The read model exposes task/effect identifiers, agent role, operation type, state, sanitized error class, and creation/update timestamps. It never returns operation keys, provider operation IDs, request fingerprints, evidence payloads/digests, approval IDs, or reconciliation lease credentials.

## Safety boundary

This is a SELECT-only read model. It does not acquire or release reconciliation leases, consume approvals, resolve effects, resume tasks, enqueue work, publish Queue messages, invoke task handlers, or call providers. The existing preflight and commit routes remain separate owner-authenticated capabilities with their own evidence and approval requirements.

## Validation

The focused Node.js test suite covers bounded ordering inputs, privacy minimization, malformed rows, empty results, unavailable storage, and the absence of write-capable database calls.
