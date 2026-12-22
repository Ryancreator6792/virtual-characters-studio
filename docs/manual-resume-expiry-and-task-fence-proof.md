# Manual Resume Authorization: Expiry and Task Snapshot Fence Proof

## Scope
This extension uses isolated ephemeral Miniflare D1 databases to validate authorization expiry and the atomic task-snapshot compare-and-set fence during manual authorization consumption.

## Scenarios
1. An authorization whose expiry equals the consumption observation time is rejected and remains unconsumed, with no consumed audit receipt.
2. A task mutation injected after fresh recovery inspection but immediately before the D1 consumption batch causes the snapshot fence to reject consumption. No consumed receipt is written.

## Safety boundaries
- Local ephemeral D1 only; no remote Cloudflare account or database.
- No Worker, Queue, Cron, task executor, provider, or Production deployment.
- The task mutation is test-fixture-only and changes no live task.
- No migration is applied remotely.
