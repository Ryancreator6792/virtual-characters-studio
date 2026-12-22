# Manual Resume Authorization: Local D1 Concurrency Proof

## Scope
This proof exercises the evidence-gated consumption service against Miniflare's local D1 implementation. It uses an isolated ephemeral database created for the test run and a minimal task/recovery schema compatible with the production inspection queries.

## Scenarios
1. A valid authorization is consumed once; the consumed audit receipt is committed; task status, recovery state, lease generation, and update timestamp remain unchanged.
2. Two concurrent consumption requests race against the same authorization; exactly one may succeed and exactly one consumed audit receipt may exist.
3. A forced failure in the consumed-audit insert causes the D1 batch to roll back; authorization remains unconsumed and task state remains unchanged.

## Safety assertions
- No remote Cloudflare account or D1 UUID is configured or accessed.
- No Worker, Queue, Cron, task executor, or provider is invoked.
- The test verifies the service's explicit `taskResumed`, `taskExecution`, `queueDispatch`, and `providerInvocation` false outcomes.
- The local database is ephemeral and disposed after each test.

## What this does not prove
This is a local D1 behavioral proof, not a remote Stage A1 migration or deployment. Remote Non-Production validation remains a separate, explicitly gated step.
