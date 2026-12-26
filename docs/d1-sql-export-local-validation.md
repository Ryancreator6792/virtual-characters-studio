# Non-Production D1 SQL Export: Local Validation

## Purpose

Validate a Cloudflare D1 SQL export artifact locally before it is considered evidence for a later Non-Production restore rehearsal. The validator imports the SQL into a temporary SQLite database and checks structural and referential integrity without contacting Cloudflare.

## Validation profiles

- `durable-task` (default) requires the complete VCS durable-task schema and migration ledger.
- `backup-restore-probe` validates the isolated synthetic `vcs_backup_restore_probe` table, its exact column contract, primary key, and unique test-key constraint. It reports row counts only and never copies probe values into the evidence manifest. This profile is for small disposable restore rehearsals, not a substitute for full durable-task validation.

## Run

Use a SQL export artifact that was obtained through the separately approved Cloudflare D1 export procedure. Confirm the source database name and UUID in Cloudflare before supplying them; the validator does not authenticate those values.

~~~sh
node scripts/validate-d1-sqlite-export.mjs \
  --input ./artifacts/d1-nonprod-export.sql \
  --output ./artifacts/d1-nonprod-validation.json \
  --database-name vcs-durable-task-stage-a1-nonprod \
  --database-id 123e4567-e89b-42d3-a456-426614174000 \
  --environment non-production
~~~

The command is intentionally limited to the Non-Production environment. It rejects Production metadata before reading the export. The export is limited to 128 MiB and the report is created with exclusive file creation so an existing report is never silently overwritten.

## Validation performed

- Computes the SQL artifact's SHA-256 digest and byte length.
- Restores the SQL into a temporary local SQLite database.
- Runs PRAGMA integrity_check and PRAGMA foreign_key_check.
- Requires the D1 migration ledger and the durable task, queue inbox, side-effect journal, recovery audit, reconciliation, approval, and manual-resume tables.
- Reports aggregate row counts only for those required tables.
- Emits a JSON evidence manifest with a pass/fail status and stable error codes.
- Removes the temporary database after validation.

For a minimal disposable probe export, pass `--profile backup-restore-probe` instead. The manifest labels source identity as caller_asserted. It does not include row values, SQL contents, credentials, prompts, or provider payloads.

## Safety boundary and limitations

This tool is local-only. It does not authenticate the database UUID, call Cloudflare APIs, access D1, create or restore a remote database, run migrations, deploy a Worker, activate a Queue or Cron trigger, enable a feature flag, or execute an agent task.

The validator checks required table presence, aggregate row counts, SQLite integrity, and foreign-key integrity. It does not validate every table's exact column definition, prove that each expected migration filename is present in the D1 ledger, or verify remote source identity. A successful local SQL import is not a remote D1 restore rehearsal and is not Production backup evidence.

Any actual Non-Production D1 restore rehearsal must use a separately confirmed disposable target database, independently verified source and target UUIDs, an owner-approved operation window, read-only post-restore comparisons, and preserved evidence. Production export, restore, migration, or deployment remains outside this workflow and requires separate explicit owner approval.
