# Nonprod Duplicate Queue Delivery — Controlled Smoke Test Plan

## Status

Design/runbook only. This document does not change runtime code, migrations, D1 data, Queue messages, Worker bindings, secrets, feature flags, or deployment.

The Stage A1 independent Migration 0006 proof completed successfully on 2026-12-21:
- GitHub Actions run: 50791695011
- Target D1: `vcs-durable-task-stage-a1-migration-proof-nonprod`
- Target UUID: `1e6f081f-71f7-4b6e-85e4-1b04b35fce38`
- Result: synthetic legacy rows preserved, Migration 0006 applied, recovery schema/defaults verified, foreign-key check clean.

The existing one-shot Queue smoke test completed one real Nonprod dispatch (run 50785026852), but intentionally published only one message. It does not prove live duplicate-delivery handling.

## Objective

Prove that two deliveries of the exact same immutable Queue envelope produce one logical task execution and one durable inbox identity, with the duplicate delivery safely acknowledged by the consumer.

This is an at-least-once delivery test. It must not claim exactly-once Queue delivery.

## Fixed target allowlist

Reuse only the existing fixed Nonprod resources documented in `docs/agent-queue-nonprod-one-shot-smoke-runbook.md`:

- Account: `a1e4daaab4f7530b73066d440323d390`
- D1: `vcs-agent-queue-nonprod` / `436b1bbd-a360-40f4-9777-eb7c550e0c61`
- Queue: `vcs-agent-task-dispatch-nonprod` / `3cf20668c6ad4f439e8e245fc44b9d4e`
- Consumer Worker: `vcs-agent-queue-consumer-nonprod`

No user-supplied resource identifiers, task types, agent roles, payloads, or message counts are permitted.

## Test shape

A future separately approved manual workflow may:

1. Require `workflow_dispatch` on `main`, a protected Nonprod environment approval, and an exact confirmation phrase distinct from the existing one-shot test.
2. Verify the exact Account, D1, Queue, and attached consumer identities before any write.
3. Require zero reported Queue backlog and verify the reviewed D1 schema and four baseline rows.
4. Create exactly one synthetic read-only `system_observer / agent_registry_snapshot` task, one event, and one outbox row in one D1 batch, using a unique GitHub run ID for all stable identities.
5. Build one immutable Queue envelope and publish that exact envelope twice. The second publication must reuse the same event ID, task ID, idempotency key, event type, and payload byte-for-byte.
6. Never reset or reinsert the task, event, or outbox row. Never publish a third message. Never retry either publish if its outcome is ambiguous.
7. Poll only the exact task/event identity within a bounded window.
8. Verify:
   - exactly one task row for the run-scoped idempotency identity;
   - task status is `completed`;
   - task `attempts = 1`, demonstrating the duplicate did not execute the handler a second time;
   - exactly one inbox row for the event ID and idempotency key;
   - inbox state is `processed` with outcome `executed`;
   - outbox state is `delivered`;
   - no second task, event, outbox, or inbox identity was created.
9. Return the two publish responses and final read-only verification counts, without exposing credentials or lease tokens.

If the two publish outcomes or final consumer state are ambiguous, stop and preserve the evidence. Do not rerun the workflow or resend messages to "fix" the test.

## Safety boundaries

- This is not authorization to run a live test.
- A code PR merge does not authorize a Queue publish or remote D1 write.
- A live test requires fresh explicit owner approval for this exact two-message Nonprod operation and protected Environment approval.
- No scheduled/cron dispatcher may be deployed or enabled.
- No Worker deployment or Queue consumer attachment change is included.
- No Production D1, Production Worker, Production Queue, paid provider, publishing, external communication, or write-capable agent task may be touched.
- The existing one-message smoke workflow and its exact-one-message guarantee must remain unchanged.
- The existing Stage A1 migration-proof D1 and the existing Stage A1 rehearsal D1 are not Queue test targets and must not be modified by this test.

## Stop conditions

Abort before writes if any fixed identity, schema, baseline, consumer attachment, or zero-backlog precondition fails. After the first publish, never automatically retry on timeout, transport error, or lost acknowledgement. Stop if the task attempt count exceeds one, more than one inbox identity appears, the consumer reaches a non-success terminal state, or the bounded observation window expires.

## Exit criteria

The live duplicate-delivery test passes only when the same two published envelopes converge to one completed task execution, one processed inbox identity, one delivered outbox record, and no duplicate logical task or side effect. A successful result proves only this bounded read-only System Observer path under duplicate delivery; it does not prove Worker-interruption recovery, temporary outage recovery, retry exhaustion, dead-letter operations, paid-provider reconciliation, or Production readiness.

## Next tests after duplicate delivery

1. Consumer interruption after inbox reservation but before completion; prove safe lease expiry/reclaim or bounded quarantine without duplicate execution.
2. Outbox publish accepted but acknowledgement lost; prove dispatcher does not create duplicate logical work and consumer deduplicates repeated delivery.
3. Temporary D1/Queue unavailability and recovery with bounded retries.
4. Retry exhaustion and dead-letter visibility.
5. Only after those tests, review scheduled recovery activation as a separate owner-approved operation.
