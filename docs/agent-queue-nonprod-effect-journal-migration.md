# Agent Queue Nonprod durable effect journal migration

## Exact scope

- Account: `a1e4daaab4f7530b73066d440323d390`
- D1: `vcs-agent-queue-nonprod`
- UUID: `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Migration: `0009_durable_agent_task_effect_journal.sql`

The Nonprod Queue migration chain uses 0008 for inbox heartbeats. The shared application migration 0008 for the effect journal therefore becomes 0009 in this environment-specific chain.

## Safety

Manual-only on `main`, protected by `vcs-agent-queue-smoke-nonprod`. Preflight requires the exact existing ledger (0000, 0006, 0007, 0008), and requires every effect-journal table, index and trigger to be absent. Any unexpected schema or ledger state stops before Wrangler writes.

After migration, verification requires the exact extended ledger, all ten journal objects, empty effect/event tables and clean foreign keys. Existing task rows are not updated.

No Worker deployment, Queue publish/replay/ack/delete, Production access, provider call, or paid execution occurs.
