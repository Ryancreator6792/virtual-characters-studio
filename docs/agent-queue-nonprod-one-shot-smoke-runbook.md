# Nonprod Agent Queue one-shot operational smoke test

## Status

Design and readiness runbook only. This document does not authorize or perform a deployment, Queue activation, scheduled dispatch, remote D1 write, or Production operation.

The existing durable delivery chain is covered by automated in-memory integration tests. A real Cloudflare smoke test is a separate operational phase and must remain isolated to the dedicated Nonprod resources.

## Exact target allowlist

Every future operational implementation must hard-code and verify all of these values before making a remote change:

- Cloudflare account: `a1e4daaab4f7530b73066d440323d390`
- D1 name: `vcs-agent-queue-nonprod`
- D1 UUID: `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Queue: `vcs-agent-task-dispatch-nonprod`
- Consumer Worker: `vcs-agent-queue-consumer-nonprod`
- Outbox Worker name, if a future one-shot implementation requires it: `vcs-agent-queue-outbox-nonprod`

A target mismatch, missing identity field, unknown account, or Production-like resource name must abort before the first remote write. No workflow input may let an operator choose an arbitrary account, database, queue, or Worker.

## Critical current limitation

The current outbox Worker config `wrangler.agent-queue-nonprod-outbox-worker.jsonc` contains a recurring cron trigger (`* * * * *`). Deploying it starts recurring dispatch; it is not a one-shot test mechanism.

The consumer config `wrangler.agent-queue-nonprod-worker.jsonc` binds the consumer to the Nonprod Queue. Deploying it activates Queue consumption. It has no public route, but deployment is still a live operational change.

Therefore:

- Do not deploy the existing scheduled outbox Worker as a smoke-test shortcut.
- Do not deploy the consumer Worker until the owner separately approves Queue-consumer activation.
- Do not add either Worker to the public VCS Worker or Production deployment path.
- Do not treat a green CI run or this runbook as authorization to activate remote resources.

## Required one-shot mechanism before the first live test

The current repository does not yet provide a reviewed, one-shot Cloudflare dispatch path. Before running a real smoke test, a separate implementation must be reviewed and tested to provide all of the following:

1. Manual invocation only; no cron, schedule, automatic retry loop, or recurring trigger.
2. Protected GitHub Environment with a required reviewer and a dedicated short-lived Nonprod-only credential.
3. Fixed account, D1, Queue, and Worker identities as listed above; no caller-controlled resource selectors.
4. Explicit operator confirmation input whose accepted value is exact and fail-closed.
5. A hard maximum of **one** synthetic message for the initial smoke test.
6. Only an existing fixed allowlisted read-only System Observer task type; no arbitrary task payload, task type, agent, project, or character identifier.
7. A stable synthetic idempotency key and a unique test run identifier; no customer or personal data.
8. A bounded execution timeout and a clear terminal result. No automatic repeat on ambiguous outcomes.
9. Safe handling of partial failure: report the state and stop; never blindly resend after an ambiguous publish/acknowledgement.
10. Logs that omit tokens, authorization headers, sensitive payloads, and personal data.
11. A documented stop/disable path and a post-test verification step.
12. Automated tests proving that Production identifiers, arbitrary task types, message counts above one, missing confirmation, and missing credentials are rejected before network calls.

The implementation should use a temporary one-shot dispatch path rather than the existing minute-based scheduled Worker. If a temporary Worker is necessary, its deployment and removal must be separate explicit operational approvals; do not hide those actions inside a CI workflow.

## Proposed operational sequence (not yet authorized)

1. Review and merge the one-shot implementation and its tests.
2. Confirm the Nonprod D1 schema and synthetic baseline are still healthy.
3. Review the exact Wrangler consumer configuration and its Queue binding.
4. Obtain explicit owner approval to deploy the dedicated Nonprod consumer. This deployment activates consumption.
5. Use the protected manual one-shot path to publish exactly one synthetic allowlisted observer event.
6. Verify the same event identity across outbox, Queue delivery, inbox deduplication, task terminal state, and acknowledgement.
7. If the outcome is ambiguous, stop and inspect; do not resend automatically.
8. Confirm no unexpected pending messages, retry storm, or recurring schedule exists.
9. Disable/remove any temporary one-shot runtime only after reviewing its effects and receiving the required approval.
10. Revoke the short-lived Cloudflare token and remove its GitHub Environment secret.

Each remote deployment, Queue activation, and remote D1 mutation requires its own explicit owner approval. Approval to merge code is not approval to run the smoke test.

## Stop conditions

Stop immediately, preserve evidence, and make no further remote calls if any of these occur:

- Account, D1, Queue, or Worker identity differs from the fixed allowlist.
- The environment is not the protected Nonprod environment.
- A token is missing, expired, over-scoped, or cannot be verified as Nonprod-only.
- More than one message would be published or the task is not on the fixed read-only allowlist.
- A recurring trigger is present in the proposed one-shot configuration.
- A publish, acknowledgement, inbox, or task outcome is ambiguous.
- Any Production resource, public Worker route, customer data, paid model, external communication, or write-capable agent task is involved.

## Current state

- The D1 and Queue resources exist in the dedicated Nonprod account.
- The Nonprod D1 schema bootstrap has been verified.
- Consumer and scheduled outbox Worker source/configuration are merged.
- Automated end-to-end tests cover the outbox-to-consumer flow with local/in-memory fixtures.
- No Worker deployment, live Queue consumer activation, scheduled dispatch activation, or Production change is authorized by this runbook.
