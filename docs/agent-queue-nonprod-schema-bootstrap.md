# Agent Queue Nonprod D1 schema bootstrap

## Scope

This is a dedicated schema rehearsal for exactly:

- D1 name: `vcs-agent-queue-nonprod`
- D1 UUID: `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Cloudflare account: `a1e4daaab4f7530b73066d440323d390`

The isolated migration directory contains:
1. `0000_create_agent_task_legacy_baseline.sql`: a synthetic legacy-shaped baseline for `projects`, `characters`, `content`, and `agent_tasks`, with four synthetic task rows.
2. `0006_durable_agent_task_recovery.sql`: byte-identical copy of the canonical migration.
3. `0007_durable_agent_task_queue_inbox.sql`: byte-identical copy of the canonical migration.
4. `0008_monotonic_queue_inbox_heartbeats.sql`: byte-identical copy of canonical migration `0019_monotonic_queue_inbox_heartbeats.sql`, adding monotonic heartbeat evidence to active inbox reservations.

The local test enforces byte equality for migrations 0006, 0007, and the monotonic inbox heartbeat migration. It also checks that all four legacy statuses and task values survive, recovery defaults are conservative, append-only triggers work, and foreign keys remain clean.

## Isolation guarantees

- `wrangler.agent-queue-nonprod.jsonc` contains only the exact Nonprod D1 binding and migration directory.
- It has no Worker entrypoint, routes, AI binding, R2 binding, Queue producer/consumer binding, or Production resource identifiers.
- The workflow never deploys a Worker, binds or activates a Queue, publishes messages, creates/deletes Cloudflare resources, or accesses Production.
- The remote preflight verifies both exact D1 name and UUID and refuses any non-empty application schema before Wrangler can write.
- Postflight verifies the four expected migration names, four synthetic rows, recovery defaults, inbox/outbox/event tables and indexes, append-only triggers, and foreign-key integrity.
- The remote job is manual-only on `main` and requires approval through GitHub Environment `vcs-agent-queue-schema-nonprod`.

## Required one-time GitHub setup

1. Open https://github.com/Ryancreator6792/virtual-characters-studio/settings/environments
2. Create Environment: `vcs-agent-queue-schema-nonprod`.
3. Add the repository owner as a required reviewer; do not enable administrator bypass.
4. Add Environment Secret: `CLOUDFLARE_AGENT_QUEUE_NONPROD_TOKEN`.

## Cloudflare token

Create a short-lived custom API token scoped only to the VCS Non-Production Lab account. Grant only Account → D1 → Edit. The Cloudflare permission group is broader than a single SQL operation, so keep it temporary and revoke it immediately after the workflow is verified. Never paste the token into chat, source code, or logs.

No token is currently assumed to exist. Do not run the remote workflow until the environment reviewer gate and secret are configured and the owner explicitly approves that remote schema write.

## Run after separate approval

1. Open https://github.com/Ryancreator6792/virtual-characters-studio/actions/workflows/agent-queue-nonprod-schema-bootstrap.yml
2. Select `main` and choose `Run workflow`.
3. Review and approve the GitHub Environment deployment.
4. Confirm the workflow completed and the postflight passed.
5. Revoke the temporary Cloudflare token and remove the GitHub Environment secret.

This rehearsal is not Production authorization and does not enable live Queue consumption.
