# Production D1 Schema Reconciliation

## Purpose

This document records the read-only Production schema audit and the validated Wrangler migration-ledger mechanics. It is a review record only. It does not authorize or perform schema changes, migration application, or migration-ledger insertion in Production.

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

## Interpretation limits

The Production schema catalog proves current DDL, not the historical sequence or author of changes. It does not establish whether each difference was intentional, introduced manually, or produced by an earlier deployment. No historical migration sequence should be inferred from the current schema alone.

The successful remote no-op test validates Wrangler mechanics only. It does not reconcile the observed Production DDL differences.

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

1. Obtain a fresh read-only Production schema snapshot immediately before the proposed operation.
2. Determine and document the intended definitions for the observed `ai_budgets`, `ai_budget_reservations`, and `ai_usage` differences, including whether the differences are intentional.
3. Design a Production-only baseline process that cannot execute canonical application SQL and cannot modify application tables.
4. Add automated assertions for exact Production database identity, expected pre-existing schema objects, and zero application-table writes.
5. Test the exact proposed process against an isolated remote non-production D1 database.
6. Review the complete plan and obtain separate explicit owner approval before any Production ledger write.

No Production baseline operation is included in this change.
