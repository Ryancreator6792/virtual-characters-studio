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

## Next integration gate

Resource creation alone does not activate Queue processing. A separate reviewed change must add the dedicated Nonprod Worker configuration, bind only this D1 and Queue, apply the required schema to this empty D1, and run controlled end-to-end tests. The production Worker, production D1, and Production deployment remain out of scope.
