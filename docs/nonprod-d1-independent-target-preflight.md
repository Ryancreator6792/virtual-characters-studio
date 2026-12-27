# Independent Non-Production D1 Target-Empty Preflight Evidence

## Purpose

Before a separately approved independent D1 restore, VCS requires a read-only check proving that the exact disposable target database contains zero user tables. This local validator checks the operator-recorded result and binds it to the source/target identities already used by the non-executing restore planner.

## Required metadata

Extend the planner metadata JSON with a `targetPreflight` object captured from a fresh Wrangler read-only query:

~~~json
{
  "targetPreflight": {
    "databaseName": "TARGET_DATABASE_NAME",
    "databaseId": "TARGET_DATABASE_UUID",
    "identityAssurance": "wrangler_info_verified",
    "observedAt": "2026-12-27T09:30:00Z",
    "readOnly": true,
    "userTableCount": 0,
    "query": "SELECT COUNT(*) AS user_table_count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'"
  }
}
~~~

The database name and UUID must exactly match `targetDatabase`. The source and target must be distinct, verified Non-Production resources. Names containing a Production environment marker are rejected. The query must match the canonical read-only emptiness query exactly, and the count must be zero.

## Local validation

~~~sh
node scripts/validate-d1-independent-target-preflight.mjs \
  --metadata ./artifacts/restore-metadata.json \
  --output ./artifacts/target-empty-preflight-validation.json
~~~

The report includes the metadata SHA-256, target identity, observation timestamp, and query fingerprint. It explicitly states that no command was executed, no remote mutation occurred, and no restore was authorized.

## Safety limitations

- This tool validates operator-supplied metadata; it cannot authenticate Cloudflare account context or prove that the recorded query was actually run.
- The observation can become stale. Repeat the read-only check immediately before any separately approved restore and verify the active Wrangler account and exact UUID.
- A passing report is a preflight evidence artifact, not authorization to restore and not Production disaster-recovery certification.
- The tool performs no Cloudflare API calls, remote D1 reads or writes, migrations, database creation, Worker deployment, Queue/Cron activation, or secret changes.
