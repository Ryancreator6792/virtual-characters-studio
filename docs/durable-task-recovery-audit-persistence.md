# Durable Task Recovery Audit Persistence

## Scope
Migration 0009 adds a dedicated append-only table for normalized recovery decision records. It is separate from Owner Companion's permission audit schema because that schema intentionally constrains actor, event types, and capabilities to Owner Companion governance events.

## Stored fields
Only event ID, task ID, agent ID, stage, normalized decision, allowlisted reason code, observed timestamp, and database-created timestamp are stored. No task payload, checkpoint, lease token, side-effect journal details, provider response, or executor output is accepted.

## Write contract
`persistDurableRecoveryDecisionAudit` accepts an already-normalized envelope and uses one bounded D1 `batch` call. It validates the complete batch before preparing statements. The batch is atomic; foreign-key or constraint failures reject the write. Event IDs are 128-bit random hex identifiers by default.

## Immutability and safety
SQLite triggers reject UPDATE and DELETE. The table references existing agent tasks with ON DELETE RESTRICT. Batch size is capped at 25 and duplicate task IDs/event IDs fail closed.

## Activation boundary
The adapter is an explicit callable storage primitive only. It is not wired into the recovery pass, Worker routes, Queue consumers, Cron, or any automatic trigger. This PR does not apply migration 0009 to Nonprod or Production D1. Remote migration and runtime wiring require separate validation and owner approval.
