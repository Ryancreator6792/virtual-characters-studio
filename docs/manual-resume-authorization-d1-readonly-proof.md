# Migration 0016 Non-Production read-only proof

## Target

This proof is pinned to the dedicated Cloudflare Non-Production database:

- Account ID: `a1e4daaab4f7530b73066d440323d390`
- Database: `vcs-durable-task-stage-a1-nonprod`
- Database ID: `4ff159ed-76cb-4d52-91dd-db882132db37`
- Protected GitHub environment: `vcs-durable-task-stage-a1-nonprod`

The verifier rejects any other account, database UUID, or database name before issuing a query.

## Read-only behavior

The verifier uses the Cloudflare D1 database metadata GET endpoint and D1 query endpoint with only `SELECT` and `PRAGMA` statements. It checks the exact Migration 0016 schema object set, table columns, foreign-key relationships, and trigger definitions.

It reports one of two valid states:

- `not_applied`: the base `agent_tasks` table exists and none of the Migration 0016 objects exist.
- `applied`: all expected objects and reviewed schema details are present.

A partial or inconsistent schema fails closed. The verifier never runs a migration, inserts or updates data, changes a migration ledger, deploys a Worker, dispatches a queue message, or invokes a task.

## Execution

After this PR is reviewed and merged, run the workflow **VCS Manual Resume Authorization D1 Read-only Verification** manually from `main`. The remote job is restricted to the protected Non-Production environment and its dedicated `CLOUDFLARE_D1_TEST_TOKEN` secret.

A result of `not_applied` is an observation only. Applying Migration 0016 requires separate explicit approval.
