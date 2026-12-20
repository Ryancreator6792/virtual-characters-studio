# Nonprod Agent Queue one-shot operational smoke test

## Status and safety boundary

The guarded one-shot implementation is present in this branch for review:

- Runner: `scripts/run-agent-queue-nonprod-one-shot.mjs`
- Manual workflow: `.github/workflows/nonprod-agent-queue-one-shot-smoke.yml`
- Automated tests: `tests/agent-queue-nonprod-one-shot.test.mjs`

This is an implementation proposal, not an authorization to execute it. Merging code does not deploy the consumer, attach a Queue consumer, run the workflow, or authorize any Production operation.

The workflow is manual-only. It has no cron trigger, scheduled dispatch, automatic workflow retry, or arbitrary task/resource inputs. The script sends exactly one message and never retries a publish whose outcome may be ambiguous.

## Exact target allowlist

The implementation hard-codes and verifies these resources:

- Cloudflare account: `a1e4daaab4f7530b73066d440323d390`
- D1 name: `vcs-agent-queue-nonprod`
- D1 UUID: `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Queue name: `vcs-agent-task-dispatch-nonprod`
- Queue ID: `3cf20668c6ad4f439e8e245fc44b9d4e`
- Consumer Worker: `vcs-agent-queue-consumer-nonprod`

No workflow input can select an account, database, Queue, Worker, task type, agent, project, character, or message count.

## Required protected GitHub environment

Before any future live invocation, configure the GitHub Environment:

- Name: `vcs-agent-queue-smoke-nonprod`
- Required reviewers: owner approval required.
- Environment secret: `CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN`
- Credential: short-lived Cloudflare API token scoped only to the dedicated Nonprod account.
- Required Cloudflare permissions: D1 Read, D1 Write, Queues Read, and Queues Write.
- Do not grant Workers Scripts Write, Workers Admin, account-wide access, or Production account access.

The token is used only after the protected Environment approval. Never put the token in workflow inputs, logs, repository files, or chat. Remove the GitHub Environment secret after its Cloudflare token expires or is revoked.

## Preconditions checked by the runner

Before the first D1 write, the script:

1. Requires the exact confirmation value `RUN_ONE_NONPROD_QUEUE_SMOKE_TEST` and the GitHub-generated run ID.
2. Reads and verifies the exact D1 UUID/name and Queue ID/name.
3. Confirms the fixed consumer Worker is attached to the Queue.
4. Reads Queue realtime backlog metrics and requires a reported backlog count of zero. Cloudflare documents these metrics as best-effort, so this is a safety preflight, not a mathematical guarantee that no concurrent external producer exists.
5. Checks the expected durable Queue tables, required idempotency/recovery columns, and unique task/outbox/inbox deduplication indexes.
6. Confirms the four known synthetic baseline task rows retain their reviewed IDs and statuses.

Any missing metadata, identity mismatch, missing consumer, non-zero/unavailable backlog, schema mismatch, or baseline drift aborts before task creation.

## Exact one-shot task and delivery contract

The runner creates one synthetic task and its event/outbox rows in a single D1 batch:

- Agent: `system_observer`
- Task type: `agent_registry_snapshot` (fixed read-only allowlist member)
- Status: `queued`
- Recovery state: `ready`
- Input: non-personal test metadata only.
- Event type: `agent_task_dispatch`
- Envelope payload: exactly `{"version":1}`
- Maximum Queue messages per invocation: **1**.

The GitHub run ID is used in a stable idempotency key and event ID. Re-running the same GitHub run cannot create another task: the insert must create exactly one new task, event, and outbox row or the script stops before publishing.

The outbox row is conditionally claimed with a random lease token before the HTTP Queue publish. The token is never logged. On a successful publish response, the script conditionally marks that same outbox row delivered. If the publish response or acknowledgement is ambiguous, the script stops and never resets the row to pending or resends it.

After publish and outbox acknowledgement, the script performs bounded read-only polling for the same event to reach all of these states:

- Outbox: `delivered`
- Inbox: `processed`
- Inbox outcome: `executed`
- Task: `completed`

The polling window is capped at 30 seconds. Polling is not message retry. If completion is not observed, preserve the run ID and event/task identifiers, inspect the records, and do not rerun or resend.

Cloudflare's Queue HTTP Push API is used only for the fixed Queue ID and one JSON envelope. The API endpoint and request body follow the official [Cloudflare Push Message API](https://developers.cloudflare.com/api/queues/messages/methods/push/) and [HTTP publishing guide](https://developers.cloudflare.com/queues/examples/publish-to-a-queue-via-http/).

## Consumer deployment is a separate approval gate

The existing consumer config `wrangler.agent-queue-nonprod-worker.jsonc` binds the consumer Worker to the Queue. Deploying it activates Queue consumption.

- Do not deploy the existing scheduled outbox Worker `vcs-agent-queue-outbox-nonprod` as a one-shot shortcut; its config contains a recurring cron trigger.
- Do not deploy the consumer Worker until the owner separately approves that exact Nonprod deployment and Queue activation.
- The one-shot GitHub workflow does not deploy, configure, attach, or remove any Worker or Queue consumer.
- If the fixed consumer is not attached, the runner exits before D1 writes or Queue publication.

## Proposed operational sequence (not yet authorized)

1. Review and merge the one-shot implementation and its automated tests.
2. Configure the protected GitHub Environment and create the short-lived, account-scoped Nonprod token.
3. Confirm the Nonprod D1 schema and synthetic baseline are still healthy.
4. Review the exact consumer Wrangler configuration.
5. Obtain explicit owner approval to deploy the dedicated Nonprod consumer. This deployment activates consumption.
6. Confirm the Queue has the expected consumer and an empty reported backlog.
7. Manually dispatch the workflow from `main`, provide the exact confirmation phrase, and approve the protected Environment.
8. Verify the workflow reports completion for the same event/task identity across outbox, inbox, and task state.
9. If any result is ambiguous or the bounded completion window expires, stop and inspect; do not resend.
10. Confirm there is no unexpected backlog or recurring schedule.
11. Revoke the short-lived Cloudflare token and remove the GitHub Environment secret.

Each PR merge, Worker deployment, Queue activation, remote D1 mutation, and live smoke-test invocation has its own approval gate. Approval to merge code is not approval to run the smoke test.

## Stop conditions

Stop immediately, preserve evidence, and make no further remote writes if any of these occur:

- Account, D1, Queue, or Worker identity differs from the fixed allowlist.
- The GitHub ref is not `main` or the protected Environment approval is absent.
- The token is missing, expired, over-scoped, or cannot access only the Nonprod account.
- The Queue consumer is not attached or the reported backlog is non-zero/unavailable.
- D1 schema or the synthetic baseline differs from the reviewed fixture.
- The same run ID already has any task/event/outbox record.
- More than one message would be published or the task is not the fixed read-only observer task.
- A recurring trigger is present in the one-shot workflow.
- A publish, acknowledgement, inbox, or task outcome is ambiguous.
- Any Production resource, public Worker route, customer data, paid model, external communication, or write-capable agent task is involved.

## Current state

- Dedicated Nonprod D1 and Queue resources exist.
- The Nonprod schema bootstrap and synthetic baseline have been verified.
- Consumer and scheduled outbox Worker source/configuration are merged, but their deployment/activation is not authorized by this document.
- The one-shot runner, manual workflow, and tests are proposed in PR review; they have not been run against Cloudflare.
- No Worker deployment, live Queue activation, one-shot smoke test, scheduled dispatch activation, or Production change is authorized by this runbook.
