# Nonprod Duplicate Delivery — Evidence Inspection

This manual workflow performs read-only inspection of the two messages already published by GitHub Actions run `52534446592`. It is not a retry or replay.

## Fixed scope

- Account: `a1e4daaab4f7530b73066d440323d390`
- D1: `vcs-agent-queue-nonprod` / `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Source Queue: `vcs-agent-task-dispatch-nonprod` / `3cf20668c6ad4f439e8e245fc44b9d4e`
- Dead Letter Queue: `vcs-agent-task-dispatch-nonprod-dlq` (resolved by exact name from the account Queue inventory)
- Original GitHub run: `52534446592`
- Event: `evt_vcs_duplicate_52534446592`

## Safety properties

- D1 access is limited to SELECT statements.
- Queue access is limited to GET inventory, metadata, and metrics requests.
- No Queue messages are published, acknowledged, deleted, or replayed.
- No D1 rows are inserted, updated, or deleted.
- The output reports the exact task, event, outbox and inbox state, validates the stored payload identity, and reports source Queue and DLQ backlog counts.

## Execution

Run `VCS Nonprod Duplicate Delivery Evidence Inspection` manually from `main`, then approve the protected `vcs-agent-queue-smoke-nonprod` environment. Preserve the output as evidence. Do not rerun the original duplicate-delivery workflow or resend messages based solely on a missing/failed task state.
