# Durable Task Recovery Dry-Run Validator

## Purpose
`validateDurableTaskRecoveryDryRun` performs a bounded, read-only preflight over candidate task identities. It reports what requires further review without invoking recovery or execution.

## Decision semantics
- `requires_recovery_classification`: an expired processing lease was found. The validator intentionally does not inspect the side-effect journal or retry policy, so it does not guess whether reclaim, reconciliation, or dead-letter is correct.
- `eligible_for_executor_preflight`: a retry_wait task is due. This is not an execution approval; the durable executor must still enforce its task allowlist, agent identity, authorization, and atomic lease claim.
- `defer`: retry time has not arrived.
- `skip`: missing task, identity mismatch, reconciliation requirement, or task not eligible.

## Safety boundaries
- SELECT-only task reads; no lease token, payload, checkpoint, or side-effect journal fields are selected.
- Batch default 10, hard maximum 25; duplicate and malformed identities fail closed.
- Does not call the coordinator, executor, lease store, or any mutation function.
- Does not enable Queue, HTTP, cron, scheduled triggers, Worker wiring, or production behavior.
- This is a bounded preflight snapshot, not a guarantee that later recovery will succeed. State may change after observation; the coordinator and executor must repeat their own fenced checks.

## Validation
Focused Node.js tests cover decision categories, identity mismatch, missing rows, invalid/duplicate/oversized batches, and SELECT-only behavior.
