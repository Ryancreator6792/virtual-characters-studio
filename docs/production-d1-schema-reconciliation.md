# Production D1 Schema Reconciliation

> **Current status (2026-12-17):** The guarded Production migration-ledger baseline has been completed successfully. The historical pre-execution statements below are retained for audit context; the completed execution record at the end of this document supersedes statements that the ledger is absent or that Production execution is still pending. No application schema migration SQL was executed, and the pre-existing Production schema fingerprint remained unchanged.

## Purpose

This document records the read-only Production schema audit, validated Wrangler migration-ledger mechanics, and the compatibility assessment between observed Production DDL and the current application code. It is a review and audit record. The one-time, separately approved comment-only ledger baseline is documented in the completion record below. This document does not authorize any further Production write or any application schema migration.

## Audited Production database

- Database name: `virtual-characters-db`
- Database ID: `5ca631c3-ce1e-4b7d-82d5-1d64b18c113a`
- Region: Western Europe
- Audit date: 2026-12-16
- Audit workflow run: `49777744660`
- Query scope: `SELECT` from `sqlite_schema` only
- Rows written: `0`
- Schema objects: 13 tables, 22 indexes, 2 triggers
- `d1_migrations`: absent
- The 13 tables include 12 application tables plus Cloudflare's `_cf_KV` table.

The audit was read-only. It did not issue DDL, DML, or Wrangler migration commands.

## Confirmed Production schema observations

### Migration 0001 — image jobs

The live `image_jobs` table definition is consistent with the canonical `0001_create_image_jobs.sql` definition in the inspected fields and constraints. The three canonical indexes are present.

### Migration 0002 — AI budget tables

- Live `ai_budgets.enabled` has `DEFAULT 0`; canonical migration 0002 declares `DEFAULT 1`.
- The live `ai_budget_reservations` table differs from the initial table definition in migration 0002; migration 0003 is intended to rebuild it.
- Live `ai_usage.created_at` uses `DATETIME DEFAULT CURRENT_TIMESTAMP`; canonical migration 0002 uses `TEXT` with a `strftime(...)` default.
- The live schema has an additional `idx_ai_usage_created_at` index beyond the canonical index set observed in migration 0002.

### Migration 0003 — reservation key correction

The live `ai_budget_reservations` definition has composite uniqueness `UNIQUE(request_key, budget_id)`, enforcing the same pairwise uniqueness as canonical `UNIQUE(budget_id, request_key)`, with a different column order.

Additional live differences from canonical migration 0003:

- Live status CHECK includes `failed`; canonical migration 0003 lists `reserved`, `completed`, and `released`.
- Live foreign key specifies `ON DELETE RESTRICT`; canonical migration 0003 does not explicitly specify this action.
- Live timestamps use `DATETIME DEFAULT CURRENT_TIMESTAMP`; canonical migration uses `TEXT` with `strftime(...)` defaults.
- Live schema includes an additional `idx_ai_budget_reservations_request` index on `request_key`.

Migration 0003 rebuilds the reservation table using `CREATE`, `INSERT`, `DROP`, and `ALTER TABLE ... RENAME`. It must not be rerun against Production merely to create a migration ledger.

### Migrations 0004 and 0005

The audited live definitions for `visual_execution_plan_reviews`, `owner_companion_permission_grants`, and `owner_companion_audit_log` align with the inspected canonical definitions. Both append-only audit triggers are present. The permission grants table has no rows, consistent with the current disabled-by-default permission state.

## Validated Wrangler ledger mechanics — isolated remote D1

A dedicated non-production D1 database was used solely to test Wrangler's remote ledger behavior:

- Database name: `vcs-ledger-baseline-nonprod`
- Database ID: `d9d07a58-9d29-4f8f-a88d-6378d1c694d5`
- Workflow: `VCS Remote Wrangler Empty Migration Ledger Test`
- Successful workflow run: `49790394333`
- Commit tested: `18ce2f7a4d5ade04c6fe21f562159324ab7d59d8`

The workflow verified the exact database name and UUID before running the test. The test then confirmed:

1. The remote test database was empty before the test.
2. Wrangler recorded all five canonical migration filenames in `d1_migrations`.
3. The comment-only migration files created no application schema tables.
4. `wrangler d1 migrations list` reported no pending migrations.
5. The workflow completed successfully.

The five filenames were `0001_create_image_jobs.sql`, `0002_create_ai_budget_tables.sql`, `0003_fix_budget_reservation_keys.sql`, `0004_create_visual_execution_plan_reviews.sql`, and `0005_owner_companion_permission_storage.sql`.

This proves that Wrangler can record the migration filenames remotely without executing application schema SQL when the migration files are comment-only. It does not prove that the same baseline is safe for Production, and it does not authorize a Production ledger operation. The isolated test database is not bound to the Production Worker.

## Production schema fingerprint preflight — 2026-12-16

The manually dispatched read-only preflight completed successfully:

- Workflow run: `49793773016`
- Commit: `db32ffeffc885fe577abe0cff0fde0b43e1e4260`
- Result: `PASS_SCHEMA_MATCH`
- Database identity: exact match for `virtual-characters-db` and its expected UUID
- Expected and actual counts: 13 tables, 22 indexes, 2 triggers
- Missing objects: 0
- Unexpected objects: 0
- Changed definitions: 0
- Rows written: 0
- `d1_migrations`: absent

This confirms that the live Production schema still matches the reviewed fingerprint captured by the earlier read-only audit. It does not establish the historical sequence or author of schema changes and does not authorize any Production write.

## Application compatibility assessment of observed differences

The following assessment compares the canonical migration SQL and current repository code. It is not proof of why the live schema differs or who introduced the differences.

### `ai_budgets.enabled DEFAULT 0` versus canonical `DEFAULT 1`

The current `setAIBudget` application function supplies an explicit `enabled` value in its INSERT and defaults that function argument to `true`. Therefore, the database default is not used by that code path. A database-side default of `0` is fail-closed for direct inserts that omit the column, while the canonical migration default of `1` is permissive. The live default is operationally safer for unreviewed direct inserts, but its historical intent remains unknown.

### Reservation status CHECK includes `failed`

The current reservation manager writes reservation statuses `reserved`, `completed`, and `released`. The stale-reservation audit checks the related `agent_tasks.status` for `failed`; it does not write `failed` to `ai_budget_reservations.status`. The extra live reservation status is not required by the inspected current code paths. It is an additional permitted value, but the reason for its presence is unknown and it must not be removed without further evidence.

### Composite unique key column order

Canonical migration 0003 defines `UNIQUE(budget_id, request_key)`; Production defines the same two-column unique pair in the reverse order. Both enforce uniqueness of the pair, so the logical pairwise constraint is equivalent. The order can affect index access paths, so it is not an identical physical definition. Current reservation code intentionally creates one row per applicable budget under a shared request key, and the live additional request-key index supports lookups by `request_key`. Do not replace the live constraint merely to match textual migration SQL.

### Foreign key `ON DELETE RESTRICT`

Canonical migration 0003 omits an explicit delete action; SQLite's default is `NO ACTION`. Production explicitly uses `RESTRICT`. Both prevent deleting a referenced budget while reservation rows remain, but SQLite documents different timing behavior for `RESTRICT` versus `NO ACTION`. Treat this as a real behavioral DDL difference, not as an exact match. No change is justified by the current evidence.

### Timestamp declarations and defaults

Production uses `DATETIME DEFAULT CURRENT_TIMESTAMP` where canonical migrations declare `TEXT` with a `strftime(...)` expression. SQLite's flexible typing and date functions allow the inspected application queries to consume the stored values, but the declarations and default expressions are not identical. Existing code explicitly writes `CURRENT_TIMESTAMP` during reservation updates and uses SQLite date/datetime functions in budget and audit queries. This supports current compatibility for the inspected paths; it does not prove every future consumer or external query is compatible.

### Additional indexes

Production has additional indexes on `ai_usage.created_at` and `ai_budget_reservations.request_key`. They do not alter table data or logical constraints. The request-key index is useful for current lookups and bulk status updates by request key. Do not drop these indexes as part of ledger reconciliation.

## Interpretation limits

The Production schema catalog proves current DDL, not the historical sequence or author of changes. It does not establish whether each difference was intentional, introduced manually, or produced by an earlier deployment.

The successful remote no-op test validates Wrangler mechanics only. It does not reconcile the observed Production DDL differences.

The successful fingerprint preflight proves the live schema still matches the reviewed snapshot. It does not prove migration history or that the canonical migration SQL can safely be run against Production.

## Safety decision

Until the Production differences are reconciled and reviewed:

1. Do not run `wrangler d1 migrations apply` against Production using the canonical migration directory.
2. Do not run migration 0003 against Production.
3. Do not create or edit `d1_migrations` manually.
4. Do not mark migrations as applied in Production yet.
5. Keep all Owner Companion write permissions disabled.
6. Keep the Production audit token read-only.
7. Keep the isolated ledger-test database separate from the Production Worker and database.

## Required work before any Production baseline

1. Preserve the current read-only Production fingerprint as the reviewed pre-change baseline.
2. Continue investigating the origin and intended semantics of the observed reservation and timestamp differences; do not infer intent from current DDL alone.
3. Design a Production-only baseline process that cannot execute canonical application SQL and cannot modify application tables.
4. Add automated assertions for exact Production database identity, expected pre-existing schema objects, and zero application-table writes.
5. Test the exact proposed process against an isolated remote non-production D1 database.
6. Review the complete plan and obtain separate explicit owner approval before any Production ledger write.

No Production baseline operation is included in this change.


## Completed Production migration-ledger baseline — 2026-12-17

The separately reviewed and owner-approved one-time operation completed successfully.

- Workflow: `VCS Guarded Production D1 Ledger Baseline`
- Workflow run: `49910818938`
- Workflow ID: `456485102`
- Commit: `f1681bc580962afa4a090cd3178844712c5bf340`
- Result: `PASS_PRODUCTION_LEDGER_BASELINE`
- Target: exact Production database identity recorded above.
- Both workflow jobs completed successfully: definition validation and the protected Production ledger operation.

### Verified outcome

1. The preflight verified the exact Production account/database identity and the reviewed schema fingerprint; `d1_migrations` was absent before execution.
2. Wrangler applied exactly these five temporary comment-only migration files, in order:
   - `0001_create_image_jobs.sql`
   - `0002_create_ai_budget_tables.sql`
   - `0003_fix_budget_reservation_keys.sql`
   - `0004_create_visual_execution_plan_reviews.sql`
   - `0005_owner_companion_permission_storage.sql`
3. The postflight verified exactly the five expected migration names in the ledger, with no pending migrations.
4. All pre-existing Production schema objects matched the reviewed baseline fingerprint after execution.
5. The migration files contained comments only. No application schema migration SQL was executed; no application tables were created, altered, dropped, or populated by this operation.

The intended Production write was creation/population of Wrangler's `d1_migrations` metadata. This was a Production database write; it must not be described as a zero-write operation.

### Post-operation credential cleanup

After successful verification, the owner reported revoking/deleting the temporary Cloudflare D1 Write API token and confirmed deleting the GitHub Environment secret `CLOUDFLARE_D1_PRODUCTION_BASELINE_TOKEN`. The workflow must remain archived from manual execution. The read-only token is separate and must not be confused with the temporary write token.

### Ongoing safety constraints

- Never rerun this one-time baseline workflow.
- Never run the canonical migration directory against Production as a way to reconcile migration history.
- In particular, do not run migration `0003_fix_budget_reservation_keys.sql` against Production; it rebuilds the reservation table and the live schema has reviewed differences.
- Do not manually edit `d1_migrations`.
- Keep all Owner Companion write permissions disabled unless separately reviewed and explicitly authorized.
- Any future Production schema migration requires its own reviewed migration plan, tests, and explicit owner approval.
