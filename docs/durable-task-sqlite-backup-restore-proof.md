# Durable Task SQLite Backup and Restore Proof

## Purpose

Validate that the complete repository-owned durable task migration chain can be backed up into a standalone SQLite database, reopened as a restored database, and retain its schema, migration ledger, representative durable records, and integrity protections. The same focused CI workflow also runs the file-backed process-restart and atomic recovery-audit restart proofs.

## Backup and restore verification

The Node.js 22 test:

- Applies migrations 0006 through 0017 in order to the synthetic legacy-shaped Non-Production fixture.
- Seeds a synthetic D1 migration ledger containing the repository's historical migration names 0001 through 0017 and preserves each applied timestamp.
- Seeds representative queue-inbox, side-effect journal/event, recovery-audit, and manual-resume authorization records.
- Creates a consistent SQLite backup with `VACUUM INTO`, computes the backup artifact's SHA-256 digest, and reopens that backup as a separate database.
- Compares the restored schema definitions for tables, indexes, and triggers, plus row counts across the durable task, governance, and migration-ledger tables.
- Verifies the complete ordered migration-name set and each recorded migration timestamp survive restore unchanged.
- Verifies legacy task rows and selected inbox/effect/audit records are preserved.
- Runs `PRAGMA integrity_check` and `PRAGMA foreign_key_check` against the restored database.
- Confirms append-only audit and effect-event protections remain active after restore.

## Restart and recovery verification in the same CI gate

The workflow also runs:

- `tests/agent-task-process-restart-sqlite-integration.test.mjs`: file-backed database reopen, safe checkpoint recovery, stale-worker fencing, and quarantine of ambiguous external-effect outcomes.
- `tests/agent-task-recovery-restart-reconciliation-sqlite.test.mjs`: atomic recovery plus audit behavior after restart, including safe prepared intents, ambiguous dispatch quarantine, evidence verification, and idempotent second-pass behavior.

Run the focused suite locally with:

```sh
node --test tests/durable-reconciliation-backup-restore.test.mjs
node --test tests/agent-task-process-restart-sqlite-integration.test.mjs
node --test tests/agent-task-recovery-restart-reconciliation-sqlite.test.mjs
```

## Safety boundary and limitations

These are local SQLite proofs over synthetic repository fixtures. The migration ledger is synthetic test data that exercises preservation and comparison; it is not a capture of any live D1 migration ledger. Restart tests use file-backed SQLite and synthetic execution paths. They do not connect to Cloudflare, read or write a D1 database, invoke a Cloudflare D1 export/restore API, apply a remote migration, deploy a Worker, activate a Queue or Cron trigger, enable a feature flag, execute a live agent task, or verify provider-side idempotency.

A successful local SQLite restore is not evidence of a successful Cloudflare D1 backup or Production disaster-recovery rehearsal. Remote Non-Production and Production backup/restore procedures require their own reviewed runbooks, exact database identity checks, and explicit owner approval before any remote operation.
