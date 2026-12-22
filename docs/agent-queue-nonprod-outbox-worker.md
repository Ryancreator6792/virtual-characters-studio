# VCS Nonprod Agent Queue Outbox Worker

## Purpose

This dedicated scheduled Worker bridges committed rows in `agent_task_outbox` to the existing `vcs-agent-task-dispatch-nonprod` Cloudflare Queue. It is separate from the public VCS Worker and from the Queue consumer Worker.

## Exact bindings

- Worker: `vcs-agent-queue-outbox-nonprod`
- D1 binding: `DB` → `vcs-agent-queue-nonprod`
- Queue producer binding: `AGENT_TASK_QUEUE` → `vcs-agent-task-dispatch-nonprod`
- Schedule: once per minute
- Maximum events per invocation: 10
- Maximum delivery attempts: 8
- Retry delay: exponential from 30 seconds, capped at 15 minutes

## Delivery guarantees

The publisher validates the strict durable Queue envelope before sending. The existing outbox dispatcher owns claim leases, retry scheduling, and fenced acknowledgement. Delivery is at-least-once: if Queue accepts a message but the D1 acknowledgement is lost, the consumer inbox must deduplicate the repeated event using the stable event identity/idempotency key.

The scheduled handler stops on an empty outbox or an ambiguous/lost acknowledgement outcome. It does not execute agent tasks. Task authorization and identity are reloaded from trusted D1 state by the separate consumer.

## Safety boundary

This PR adds source, tests, documentation, and a dedicated Wrangler config only. It does not deploy this Worker, create or change Cloudflare resources, write to remote D1, bind a Queue to the public Worker, or activate scheduled dispatch. Deploying this config starts a recurring scheduled process and therefore requires separate explicit owner approval.

## Manual deployment (not run by this PR)

After review, create a short-lived Cloudflare API token scoped only to the Nonprod account and the exact Workers deployment permissions required by Wrangler. Store it as a GitHub Environment secret; never paste it into chat. Deployment must be manually triggered from a protected Nonprod environment and reviewed separately. Do not use Production credentials or the public Worker config.
