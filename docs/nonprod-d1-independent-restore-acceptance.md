# Independent Non-Production D1 Durable-Task Restore Acceptance Gate

## Purpose

Define measurable evidence required before VCS may describe durable-task backup/restore as an independently rehearsed recovery capability. The repository includes local collectors, structural validators, a freshness-bounded target preflight, and a non-executing operator plan. None creates or modifies Cloudflare resources.

## Required remote rehearsal

A qualifying rehearsal must use two separately verified Non-Production D1 databases:

- A source database containing the complete durable-task schema and migration ledger.
- A distinct target database with a different verified UUID and database name.

The export must pass the existing `durable-task` profile. The synthetic `backup-restore-probe` profile and the previously recorded same-database table recreation do not qualify.

## Migration ledger acceptance

The canonical ordered migration ledger is defined once in `scripts/d1-required-migration-ledger.mjs`. The collector and structural validator both require an exact match to that contract: all 17 repository migrations, in order, with no missing, duplicate, unknown, or reordered entries.

When a new root migration is added, update the canonical list in the same pull request and extend the positive and negative ledger tests. This is an explicit compatibility gate: a restore evidence record created against an older schema contract must not be silently accepted as proof of the current schema.

## Operator-supplied metadata

After separately inspecting both Wrangler database identities and running the exact read-only target-empty query, create a metadata file containing the source and target identity records, the `targetPreflight` object documented in `nonprod-d1-independent-target-preflight.md`, and the restore record shown below. The target preflight must be no older than 15 minutes when the non-executing plan is generated. Repeat the read-only query immediately before restore regardless of plan age.

~~~json
{
  "schemaVersion": "1.0.0",
  "rehearsalId": "vcs-independent-restore-YYYYMMDD-01",
  "environment": "non-production",
  "sourceDatabase": {
    "name": "SOURCE_DATABASE_NAME",
    "id": "SOURCE_DATABASE_UUID",
    "region": "EEUR",
    "identityAssurance": "wrangler_info_verified"
  },
  "targetDatabase": {
    "name": "TARGET_DATABASE_NAME",
    "id": "TARGET_DATABASE_UUID",
    "region": "EEUR",
    "identityAssurance": "wrangler_info_verified"
  },
  "targetPreflight": {
    "databaseName": "TARGET_DATABASE_NAME",
    "databaseId": "TARGET_DATABASE_UUID",
    "identityAssurance": "wrangler_info_verified",
    "observedAt": "2026-12-27T09:30:00Z",
    "readOnly": true,
    "userTableCount": 0,
    "query": "SELECT COUNT(*) AS user_table_count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
  },
  "restore": {
    "sourceDatabaseId": "SOURCE_DATABASE_UUID",
    "targetDatabaseId": "TARGET_DATABASE_UUID",
    "targetDatabaseName": "TARGET_DATABASE_NAME",
    "completed": true,
    "method": "wrangler_d1_execute_remote_sql_file",
    "queriesProcessed": 1,
    "rowsRead": 1,
    "rowsWritten": 1,
    "bookmarkBefore": "SOURCE_BOOKMARK",
    "bookmarkAfter": "TARGET_BOOKMARK",
    "startedAt": "2026-12-27T09:35:00Z",
    "completedAt": "2026-12-27T09:36:00Z"
  }
}
~~~

Replace every placeholder with the observed value. The restore identity fields must be copied from the exact source and target identities used for the restore command; the collector and validator reject a restore record that names a different target. Record actual restore start and completion timestamps with timezone offsets. The target preflight must precede restore start by no more than 15 minutes; the collector and validator enforce this ordering and freshness window. The metadata file is an operator record, not cryptographic attestation.

## Local evidence collection

Obtain two SQL exports through separately approved procedures:

- The source export from the source D1 database.
- A fresh target export after the remote restore, from the independent target D1 database.

Run the local collector:

~~~sh
node scripts/collect-d1-independent-restore-evidence.mjs \
  --source-export ./artifacts/source-d1-export.sql \
  --target-export ./artifacts/target-d1-after-restore.sql \
  --metadata ./artifacts/restore-metadata.json \
  --output ./artifacts/independent-restore-evidence.json
~~~

The collector imports both exports into separate in-memory SQLite databases and independently computes:

- SHA-256 and byte size of the source export.
- Normalized schema fingerprints and the exact ordered 17-migration ledger.
- Aggregate row counts for the exact required durable-task table inventory; missing or unknown table keys are rejected, and source/target counts must match for every entry.
- SQLite integrity and foreign-key checks.
- Selected read-only invariants: legacy processing rows remain unreclaimed; lease metadata is internally consistent; effect-event/task identity matches; and outbox/event/task identity matches.

It rejects differences, incomplete migration ledgers, and invariant violations before writing an evidence manifest. The evidence manifest uses schema version 1.1.0 and records separate source and target export SHA-256 fingerprints and byte sizes, a SHA-256 fingerprint and byte size for the operator metadata file, the target-preflight identity assurance/query fingerprint and observation time, restore start/completion timestamps, and independent integrity-check, foreign-key-violation, and four-invariant results for each export. The validator rejects missing, extra, nonzero, or mismatched per-export invariant evidence and independently requires both exports to report successful integrity checks and zero foreign-key violations. The structural validator independently requires the target-preflight identity assurance marker and recomputes the canonical empty-target query SHA-256; a merely well-formed but unrelated digest is rejected. It also binds each export fingerprint to its corresponding artifact record. Version 1.1.0 is intentionally incompatible with the earlier aggregate-only evidence shape so a record cannot imply that target-side checks were independently retained when they were not. These digests improve evidence traceability but do not authenticate the operator or remote Cloudflare actions. It does not copy row values into the manifest.

Then run the existing structural gate:

~~~sh
node scripts/validate-d1-independent-restore-evidence.mjs \
  --input ./artifacts/independent-restore-evidence.json \
  --output ./artifacts/independent-restore-validation.json
~~~

## Measurable acceptance criteria

1. Source and target are both Non-Production; Wrangler identity evidence is recorded for each; UUIDs and names differ.
2. A remote D1 export is recorded with SHA-256 and byte length; the full durable-task profile is used.
3. The recorded restore completes against the independent target; command counters and before/after bookmarks are retained.
4. The target-empty preflight is bound to the exact target UUID/name with `wrangler_info_verified` identity assurance, uses the canonical read-only query whose SHA-256 is independently recomputed by the structural validator, reports zero user tables, and is no older than 15 minutes at restore start; the query is repeated immediately before restore.
5. Normalized source and target schema fingerprints match.
6. Both ordered migration ledgers exactly match the canonical 17-migration contract.
7. Aggregate row counts match for every required durable-task table.
8. Both exports pass `PRAGMA integrity_check`; both return zero `PRAGMA foreign_key_check` violations.
9. All selected read-only invariants pass in both exports.
10. The structural validator accepts the resulting evidence record.

## Safety boundary and limitations

- The collector and validators are local-only. They do not authenticate Wrangler identity assertions, Cloudflare command execution, or remote restore activity.
- The collector verifies local SQL export contents and selected invariants. It does not prove every business invariant, provider-side effect, queue state, or customer-visible outcome.
- A passing evidence record is not Production disaster-recovery certification.
- No Cloudflare API calls, remote D1 queries or writes, migrations, database creation, Worker deployment, Queue/Cron activation, secret changes, or feature-flag changes are performed by these repository tools.
- The disposable lab database `vcs-durable-task-backup-restore-lab` remains retained and unchanged.
- Any future independent-target rehearsal requires explicit approval naming the exact disposable source and target D1 resources before remote operations.

## Non-executing operator plan

Generate a reviewable command plan from the exact Wrangler-verified source and target identities and the same fresh target-preflight metadata:

~~~sh
node scripts/prepare-d1-independent-restore-plan.mjs \
  --metadata ./artifacts/restore-metadata.json \
  --output ./artifacts/independent-restore-plan.json
~~~

The planner now refuses to produce a plan unless the metadata includes a verified zero-user-table observation for the exact target, using the canonical read-only query and a timestamp within the preceding 15 minutes. It records the observation, expiry, and query fingerprint. The plan includes a target-empty read command and requires repeating that check immediately before restore. It also validates the Non-Production environment, distinct source and target UUIDs/names, and the verified identity markers. The resulting JSON contains ordered Wrangler command argument arrays for source export, target restore, and fresh target export, plus local validation commands and required preconditions.

**The planner never runs a command.** It marks the target restore as a remote write, requires explicit approval for the exact source/target UUID pair, and deliberately omits confirmation-bypass flags. Immediately before any separately approved execution, the operator must re-check the active Wrangler account, exact UUIDs/regions, and disposable target isolation. The planner's metadata is still operator-supplied and is not cryptographic authentication.
