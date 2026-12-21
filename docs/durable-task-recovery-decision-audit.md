# Durable Recovery Decision Audit Layer

## Purpose
The decision-audit formatter converts bounded dry-run, preview, and explicit recovery results into stable, privacy-minimized records. It makes the reason for a decision traceable without changing task state.

## Record contract
Each record contains only task ID, agent ID, source stage, normalized decision, and an allowlisted reason code. The envelope includes the observation timestamp and record count.

Unknown reason strings are replaced with `unspecified`. Nested task objects, lease credentials, payloads, checkpoints, side-effect journal details, provider responses, and executor output are discarded. An executor call is labeled `execution_attempted`, never successful completion.

## Safety boundaries
- Pure in-memory transformation; no database access or writes.
- No migration, audit-table insert, coordinator/executor invocation, or new runtime wiring.
- Maximum batch size 25; duplicate and malformed task identities fail closed.
- Does not claim durable audit persistence. A later persistence integration requires separate schema, retention, access-control, and failure-semantics review.

## Validation
Focused Node.js tests cover stable normalization, sensitive-field omission, unknown-reason redaction, explicit attempt semantics, and invalid/duplicate/oversized inputs.
