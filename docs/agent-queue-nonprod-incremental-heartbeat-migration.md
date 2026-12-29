# Agent Queue Nonprod incremental heartbeat migration

## Scope

This workflow is restricted to the exact Nonprod D1 database:

- Account: `a1e4daaab4f7530b73066d440323d390`
- Database: `vcs-agent-queue-nonprod`
- Database UUID: `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Migration: `0008_monotonic_queue_inbox_heartbeats.sql`

## Safety gates

The workflow is manual-only on `main` and uses the protected GitHub Environment `vcs-agent-queue-smoke-nonprod`. Before Wrangler can write, the preflight verifies the exact D1 name and UUID, requires the migration ledger to contain exactly the known baseline migrations 0000, 0006 and 0007, and verifies that the inbox table exists while `heartbeat_at` is absent. Any unknown, missing or unexpected migration/schema state fails closed.

Because Wrangler applies pending migrations as a chain, this exact-ledger gate ensures that only migration 0008 is pending. The workflow then applies the migration and verifies the complete ledger, the new column and foreign-key integrity.

The workflow does not deploy a Worker, publish/replay/ack/delete Queue messages, modify Production, or run the fresh-database bootstrap. Migration 0008 adds the heartbeat column and backfills it from `received_at` for existing processing inbox reservations.

## Run

Run only after reviewing the workflow and approving the protected GitHub Environment deployment. The workflow reuses the existing protected Nonprod D1 token secret; no token is printed or stored in source.
