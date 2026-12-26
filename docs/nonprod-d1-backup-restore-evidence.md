# Non-Production D1 Backup/Restore Rehearsal Evidence

## Recorded rehearsal

The disposable lab database `vcs-durable-task-backup-restore-lab` was inspected with Wrangler and its UUID was confirmed as `1732c15a-699c-46c7-bb8b-53955dc4a124` (region `EEUR`). The rehearsal exported the database, restored the synthetic probe table by executing a drop-and-recreate SQL file against the same lab database, and read back both expected synthetic records.

The machine-readable record is `docs/nonprod-d1-backup-restore-lab-evidence.json`. It records the export SHA-256, byte length, before/after D1 bookmarks, restore execution counters, and read-back count. It intentionally does not store probe values.

## Scope classification

This is a **same-database table-recreation rehearsal** against one disposable Non-Production D1 database. It is useful evidence that the SQL export could be produced, that the recorded SQL restore operation completed, and that the synthetic probe rows could be read back.

It is not:
- a restore into an independent target database;
- a full VCS durable-task schema/data restore;
- a proof of referential integrity across the complete VCS database;
- a test of task recovery, queue redelivery, lease fencing, or worker interruption;
- Production backup, restore, or disaster-recovery evidence.

The lab database must be retained for follow-up testing. This record does not authorize deletion, further remote writes, or changes to any other D1 database.

## Validate the evidence record

Run:

```sh
node scripts/validate-d1-restore-rehearsal-evidence.mjs \
  --input docs/nonprod-d1-backup-restore-lab-evidence.json \
  --output ./artifacts/nonprod-d1-restore-evidence-validation.json
```

The validator checks schema, Non-Production classification, the declared same-database scope, database identity metadata, artifact digest format, restore counters/bookmarks, and matching read-back counts. It writes a minimized report using exclusive file creation.

**Assurance boundary:** the validator establishes structural consistency only. It does not contact Cloudflare, authenticate the database identity, inspect the original SQL export, verify bookmarks against Cloudflare, or cryptographically prove that the recorded operations occurred. The evidence remains operator-recorded.

## Gate before broader recovery claims

Before treating backup/restore as a durable-task recovery capability, a later separately reviewed rehearsal must:
1. Use a dedicated disposable source and independently confirmed target D1 UUIDs.
2. Export and locally validate the complete `durable-task` profile, not only the synthetic probe profile.
3. Restore to the independent target and compare schema, migration ledger, aggregate table counts, and selected non-sensitive invariants.
4. Run integrity and foreign-key checks after restore.
5. Preserve source/target identity, artifact digest, restore result, and read-only verification evidence.
6. Keep Production, Worker deployment, migrations, Queue/Cron activation, and automatic recovery outside scope unless separately approved.

A passing evidence-record validator is not a backup/restore acceptance gate by itself. It must be considered together with the actual export, restore, and read-only verification evidence.
