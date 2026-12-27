# Independent Non-Production D1 Target-Empty Preflight Evidence

## Purpose

Before a separately approved independent D1 restore, VCS requires a read-only check proving that the exact disposable target database contains zero user tables. The local preflight validator checks operator-recorded metadata and binds it to the verified source/target identities.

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

## Local validation and plan binding

First validate the operator-supplied observation:

~~~sh
node scripts/validate-d1-independent-target-preflight.mjs \
  --metadata ./artifacts/restore-metadata.json \
  --output ./artifacts/target-empty-preflight-validation.json
~~~

Then generate the non-executing restore plan from the same metadata file:

~~~sh
node scripts/prepare-d1-independent-restore-plan.mjs \
  --metadata ./artifacts/restore-metadata.json \
  --output ./artifacts/independent-restore-plan.json
~~~

The planner now requires the target-empty observation, verifies its exact target UUID/name, canonical query, read-only flag, and zero-table result, and rejects observations older than 15 minutes or dated in the future. The plan records the observation time, expiry time, target identity, and query fingerprint. This is a freshness bound at plan-generation time only; it does not keep the target empty.

Immediately before any separately approved restore, repeat the read-only target-empty query and verify the exact active Wrangler account and target UUID. Stop if the result is not zero, the identity differs, or the preflight is no longer fresh. The planner itself still executes no commands.

## Safety limitations

- Both tools validate operator-supplied metadata; they cannot authenticate Cloudflare account context or prove that the recorded query was actually run.
- The empty-target observation can become stale immediately after it is recorded. Repeat the read-only check immediately before any separately approved restore.
- A passing preflight report or generated plan does not authorize a remote restore or certify Production disaster recovery.
- These tools perform no Cloudflare API calls, remote D1 reads or writes, migrations, database creation, Worker deployment, Queue/Cron activation, or secret changes.
