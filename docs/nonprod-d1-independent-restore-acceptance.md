# Independent Non-Production D1 Durable-Task Restore Acceptance Gate

## Purpose

Define measurable evidence required before VCS may describe durable-task backup/restore as an independently rehearsed recovery capability. This is a repository-side evidence contract and validator only. It does not create or modify Cloudflare resources.

## Required rehearsal scope

A qualifying rehearsal must use two separately verified Non-Production D1 databases:

- A source database containing the complete durable-task schema and migration ledger.
- A distinct target database with a different verified UUID and database name.

The export must be validated with the existing \`durable-task\` profile. The synthetic \`backup-restore-probe\` profile and the previously recorded same-database table recreation do not qualify.

## Measurable acceptance criteria

1. **Identity:** source and target are both Non-Production; Wrangler identity evidence is recorded for each; UUIDs and names differ.
2. **Artifact:** a remote D1 export is recorded with SHA-256 and byte length; the full durable-task profile passes local SQLite restore, integrity, foreign-key, required-table, and migration-ledger checks.
3. **Restore:** the recorded restore completes against the independent target; command counters and before/after bookmarks are retained.
4. **Schema:** normalized schema fingerprints match after restore.
5. **Migration ledger:** ordered migration filename lists match exactly.
6. **Data:** aggregate row counts match for every required durable-task table; no row values, prompts, credentials, or customer payloads are copied into the evidence manifest.
7. **Integrity:** target \`PRAGMA integrity_check\` is \`ok\`; \`PRAGMA foreign_key_check\` returns zero violations.
8. **Invariants:** read-only verification checks selected durable-task invariants and records the number checked and whether all matched.
9. **Assurance:** evidence is explicitly operator-recorded. The local validator reports structural consistency only and does not authenticate Cloudflare activity.

## Validator

Run:

\`\`\`sh
node scripts/validate-d1-independent-restore-evidence.mjs \\
  --input ./artifacts/independent-d1-restore-evidence.json \\
  --output ./artifacts/independent-d1-restore-evidence-validation.json
\`\`\`

The validator rejects Production scope, identical source/target identity, probe-only profile, mismatched schema fingerprints, migration ledgers or table counts, failed integrity checks, and missing read-only invariant verification. Its output omits database UUIDs and table counts.

## Safety boundary

- This PR performs no Cloudflare API calls, remote D1 queries or writes, migrations, database creation, Worker deployment, Queue/Cron activation, secret changes, or feature-flag changes.
- It does not touch Stage A1, Production, or any existing D1 database.
- The disposable lab database \`vcs-durable-task-backup-restore-lab\` remains retained and unchanged.
- A passing validator is not proof that a rehearsal occurred and is not Production recovery certification.
- Any future independent-target rehearsal requires its own explicit approval naming the exact disposable source and target D1 resources before remote operations.
