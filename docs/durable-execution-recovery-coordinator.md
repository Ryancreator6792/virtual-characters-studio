# Durable Execution Recovery Coordinator

## Scope

The coordinator is a bounded, explicit orchestration function. It accepts caller-selected task identities; it does not scan D1, register a route, subscribe to a Queue, schedule itself, or run from a Worker entrypoint.

## Processing rules

- Validate the complete candidate list, enforce the batch cap, and reject duplicate task IDs before mutations.
- Preflight task existence and agent identity for every candidate.
- A processing task is eligible for lease recovery only while its persisted recovery state is exactly `ready`; other states are skipped before evidence inspection or mutation.
- The atomic recovery primitive independently re-reads and requires `recovery_state='ready'`, and its final fenced UPDATE repeats that predicate so a state change between preflight and commit cannot be overwritten.
- For an eligible processing task, delegate expired-lease classification and fencing to `recoverExpiredAgentTaskLease`. Never execute it in the same pass.
- For a queued `retry_wait` task, compare persisted `nextAttemptAt` with the supplied clock. Delegate due work to `runAllowlistedDurableAgentTask`, which owns the atomic lease claim and existing task-type allowlist.
- Never execute tasks awaiting reconciliation, dead-lettered tasks, active leases, or retries that are not yet due.
- Keep errors fail-closed and do not expose lease credentials.

## Activation boundary

This module is not wired to HTTP, Queue, cron, scheduled triggers, or the Worker entrypoint. No production resources, migrations, secrets, feature flags, provider calls, or deployments are changed by this change. Any future trigger integration requires separate tests and owner approval.


## Recovery evidence integrity gate

Before the coordinator classifies an expired processing lease or executes a due `retry_wait` task, it runs the read-only `verifyAgentTaskRecoveryEvidence` check against the task, side-effect journal/event chain, and recovery audit. A missing, inconsistent, or unavailable evidence result causes the candidate to be skipped without recovery mutation or handler execution. The coordinator returns only a stable reason code; it does not expose the evidence fingerprint input, operation keys, payloads, or lease credentials. Operators must use the dedicated read-only recovery inspection and owner reconciliation process to investigate skipped candidates. This gate does not convert ambiguous effects into retryable outcomes and does not activate any automatic trigger.
