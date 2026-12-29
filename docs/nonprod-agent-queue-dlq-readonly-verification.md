# Nonprod Agent Queue DLQ — Read-only Verification

## Purpose

Verify that the dedicated Nonprod Queue consumer is attached to the expected source Queue, references the expected Dead Letter Queue (DLQ), uses the reviewed retry limit, and that the DLQ exists in the same Cloudflare account and jurisdiction.

This is an inventory and configuration check only. It does not prove message delivery into the DLQ.

## Fixed resources

- Cloudflare account: `a1e4daaab4f7530b73066d440323d390`
- Source Queue: `vcs-agent-task-dispatch-nonprod`
- Source Queue ID: `3cf20668c6ad4f439e8e245fc44b9d4e`
- Consumer Worker: `vcs-agent-queue-consumer-nonprod`
- DLQ: `vcs-agent-task-dispatch-nonprod-dlq`
- Expected maximum retries: `3`
- GitHub Environment: `vcs-agent-queue-smoke-nonprod`

## Execution

1. Open the repository Actions tab.
2. Select `VCS Nonprod Agent Queue DLQ Read-only Verification`.
3. Run the workflow from `main` and select `VERIFY_NONPROD_AGENT_QUEUE_DLQ`.
4. Approve the protected Nonprod environment when GitHub requests approval.
5. Review the sanitized verification summary.

The workflow uses the existing `CLOUDFLARE_NONPROD_CONSUMER_DEPLOY_TOKEN` Environment Secret. The token must allow Cloudflare Queue read access. The script makes only authenticated HTTP GET requests to the Cloudflare Queues API.

## Assertions

- The source Queue ID and name match the pinned Nonprod resources.
- The source Queue has a Worker consumer named `vcs-agent-queue-consumer-nonprod`.
- The consumer's `dead_letter_queue` is exactly `vcs-agent-task-dispatch-nonprod-dlq`.
- The consumer's `max_retries` is exactly `3`.
- The DLQ appears in the Nonprod account Queue inventory.
- Source and DLQ jurisdictions match.

Any missing, malformed, or mismatched resource fails closed. The workflow does not print the API token or provider error bodies.

## Safety boundary

This workflow does not:
- Send, publish, retry, acknowledge, or delete Queue messages.
- Modify Queue, consumer, Worker, or D1 configuration.
- Deploy a Worker or create a Queue.
- Change Production resources.
- Trigger a paid AI provider or external communication.

## What a pass proves

A pass proves the expected Nonprod source Queue, consumer-to-DLQ configuration, retry setting, and DLQ inventory are visible through the Cloudflare API at the observation time.

A pass does not prove that a message has traversed retry exhaustion and arrived in the DLQ. That requires a separate bounded failure-injection test with explicit owner authorization, followed by inspection of the exact message and durable task identity before any recovery or replay.
