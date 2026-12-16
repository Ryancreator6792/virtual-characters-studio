# Production D1 Schema Reconciliation

## Purpose

This document records the verified Production D1 schema snapshot and the differences observed between the live schema catalog and the canonical migration files. It is a review record only. It does not authorize or perform schema changes, migration application, or migration-ledger insertion.

## Audited database and evidence

- Database name: `virtual-characters-db`
- Database ID: `5ca631c3-ce1e-4b7d-82d5-1d64b18c113a`
- Region: Western Europe
- Audit date: 2026-12-16
- Audit workflow: `VCS Production D1 Read-only Schema Audit`
- Workflow run: `49777744660`
- Query: `SELECT` from `sqlite_schema` only
- Reported rows written: `0`
- Schema objects: 13 tables, 22 indexes, 2 triggers
- `d1_migrations` table: absent
- Tables include 12 application tables plus Cloudflare's `_cf_KV` table.

The audit was read-only. It did not issue DDL, DML, or Wrangler migration commands.

## Confirmed observations

### Migration 0001 — image jobs

The live `image_jobs` table definition is consistent with the canonical `0001_create_image_jobs.sql` definition in the inspected fields and constraints. The three canonical indexes are present.

### Migration 0002 — AI budget tables

The live `ai_budgets.enabled` column has `DEFAULT 0`. The canonical migration file declares `DEFAULT 1`. This is a real DDL difference and must not be silently normalized.

The live `ai_budget_reservations` table also differs from the initial table definition in migration 0002; migration 0003 is intended to rebuild this table.

### Migration 0003 — reservation key correction

The live `ai_budget_reservations` definition has the composite uniqueness rule `UNIQUE(request_key, budget_id)`, which enforces the same pairwise uniqueness as the canonical migration's `UNIQUE(budget_id, request_key)`, although the column order differs.

Additional live differences from canonical migration 0003:

- Live status CHECK includes `failed`; canonical migration 0003 lists `reserved`, `completed`, and `released`.
- Live foreign key specifies `ON DELETE RESTRICT`; canonical migration 0003 does not explicitly specify this action.
- Live timestamps use `DATETIME DEFAULT CURRENT_TIMESTAMP`; canonical migration uses `TEXT` with `strftime(...)` defaults.
- Live schema includes an additional `idx_ai_budget_reservations_request` index on `request_key`.

Migration 0003 is a table-rebuild migration containing `CREATE`, `INSERT`, `DROP`, and `ALTER TABLE ... RENAME`. It is not safe to rerun against the live Production database merely to create a migration ledger.

### AI usage table

The live `ai_usage` definition uses `DATETIME DEFAULT CURRENT_TIMESTAMP` for `created_at`; the canonical migration 0002 uses a `TEXT` column with a `strftime(...)` default. The live schema also contains an additional `idx_ai_usage_created_at` index beyond the canonical index set observed in migration 0002.

### Migrations 0004 and 0005

The audited live definitions for `visual_execution_plan_reviews`, `owner_companion_permission_grants`, and `owner_companion_audit_log` align with the inspected canonical definitions. Both append-only audit triggers are present. The permission grants table has no rows, consistent with the current disabled-by-default permission state previously verified.

## Interpretation limits

The schema catalog proves the current DDL, not the historical sequence or author of changes. It does not establish whether every difference was intentional, introduced manually, or produced by an earlier deployment. No claim about historical migration execution should be inferred from the current schema alone.

This report is based on the Production schema audit snapshot and the canonical migration files reviewed on 2026-12-16. A fresh read-only audit is required before any future Production baseline operation.

## Safety decision

Until the differences are reconciled and reviewed:

1. Do not run `wrangler d1 migrations apply` against Production using the canonical migration directory.
2. Do not run migration 0003 against Production.
3. Do not create or edit `d1_migrations` manually.
4. Do not mark migrations as applied in Production yet.
5. Keep all Owner Companion write permissions disabled.
6. Keep the Production audit token read-only.

## Required work before a Production baseline

1. Obtain a fresh read-only schema snapshot and compare all table definitions, indexes, and triggers against the canonical migration set.
2. Determine and document the intended canonical definitions for the observed `ai_budgets`, `ai_budget_reservations`, and `ai_usage` differences.
3. Add automated assertions that a proposed baseline cannot execute canonical application SQL and cannot modify application tables.
4. Test the exact proposed baseline workflow against an isolated remote non-production D1 database, not only Wrangler's local D1 emulator.
5. Review the resulting plan and obtain explicit owner approval before any Production ledger write.

## Related local mechanics test

PR #22 adds a local-only Wrangler test using temporary comment-only migration files with the five canonical filenames. Its successful run demonstrated that Wrangler can record relative migration filenames without creating application schema objects in a disposable local D1 database.

That test does **not** prove that a remote Production baseline is safe, and it does not authorize a Production operation.
