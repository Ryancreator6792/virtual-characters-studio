# Non-production Agent Queue resource provisioning

## Scope

This workflow provisions or reuses exactly these account resources:

- D1: `vcs-agent-queue-nonprod`
- Queue: `vcs-agent-task-dispatch-nonprod`

The D1 primary-location hint is Western Europe (`weur`) and read replication is disabled for this isolated test database.

The workflow does not create or deploy a Worker, bind resources to any Worker, apply SQL migrations, publish Queue messages, activate a consumer, or modify Production resources. It never deletes resources. Before any create request, it reads every page of both Cloudflare resource inventories and fails closed if an inventory request or its pagination metadata is incomplete. It is idempotent for the two exact names and rejects duplicate reserved names.

## One-time GitHub setup

1. In GitHub, open **Settings → Environments**.
2. Create the environment `vcs-agent-queue-provisioning-nonprod`.
3. Add a required reviewer (the repository owner) and save.
4. Select that environment and add secret `CLOUDFLARE_NONPROD_PROVISION_TOKEN`.

## Cloudflare token scope

Create a custom Cloudflare API token scoped to the one VCS Cloudflare account only. Grant these two account permissions:

- Account → D1 → Edit
- Account → Queues → Edit

Cloudflare's dashboard labels these permissions **Edit**; the corresponding API permission groups are write permissions. Edit grants create, read, update, and delete access, so this token is broader than the two create calls. It is therefore a one-time provisioning credential: keep it only in the protected GitHub environment, run the workflow once, verify the outputs, and then revoke the token in Cloudflare. Never put the token in source code, workflow logs, issues, or chat.

The account ID used by this workflow is fixed in the script:
`a1e4daaab4f7530b73066d440323d390`.

## Run

After this change is merged to `main`:

1. Open **Actions → VCS Nonprod Agent Queue Resource Provisioning**.
2. Select **Run workflow** on `main`.
3. Approve the protected environment deployment.
4. Review the resulting D1 UUID and Queue ID in the workflow summary/log.
5. Revoke the one-time Cloudflare provisioning token.

## Dead-letter delivery protection

The dedicated Nonprod consumer configuration routes messages that exhaust the configured three delivery retries to:

`vcs-agent-task-dispatch-nonprod-dlq`

Cloudflare creates the DLQ automatically when the consumer configuration is deployed if the queue does not already exist. Cloudflare creates it in the same jurisdiction as the source queue. The DLQ is intentionally not attached to an automatic consumer: messages remain quarantined for operator inspection instead of being silently acknowledged or replayed without checking the durable task, inbox, and outbox state.

This is a bounded recovery buffer, not permanent storage. Cloudflare documents four days of retention for an unconsumed DLQ on the standard retention setting; Workers Free accounts have a 24-hour maximum. Inspect and preserve DLQ evidence before the account's retention window expires. Never blindly replay a DLQ message: first verify its event/task identity and persisted D1 state, then use an approved recovery path that preserves idempotency.

## Deployment and verification

The dedicated Nonprod consumer deployment workflow is triggered when its reviewed configuration, entrypoint, runtime test, or deployment workflow changes on `main`. The job remains restricted to the `vcs-agent-queue-smoke-nonprod` GitHub environment and requires the existing `CLOUDFLARE_NONPROD_CONSUMER_DEPLOY_TOKEN` secret. It deploys only `wrangler.agent-queue-nonprod-worker.jsonc`; it does not deploy the public VCS Worker or Production resources.

After deployment, verify in Cloudflare that the consumer for `vcs-agent-task-dispatch-nonprod` reports the exact DLQ name and that the DLQ exists in the same jurisdiction. Run the controlled Nonprod smoke workflow only after the consumer and D1 schema have been verified.

The production Worker, production D1, and Production deployment remain out of scope.
