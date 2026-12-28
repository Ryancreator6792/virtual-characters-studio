# Durable Execution Recovery Coordinator

## Scope

The coordinator is a bounded orchestration function. It accepts caller-selected task identities; it does not scan the database, register routes, subscribe to a Queue, or schedule itself.

## Processing rules

- Validate the complete candidate list, enforce the batch cap, and reject duplicate task IDs before mutations.
- Preflight task existence and agent identity for every candidate.
- A processing task is eligible for lease recovery only while its persisted recovery state is exactly `ready`; other states are skipped before evidence inspection or mutation.
- The atomic recovery primitive independently re-reads and requires `recovery_state='ready'`, and its final fenced UPDATE repeats that predicate so a state change between preflight and commit cannot be overwritten.
- For an eligible processing task, delegate expired-lease classification and fencing to the atomic recovery integration. Never execute it in the same pass.
- For a queued `retry_wait` task, compare persisted `nextAttemptAt` with the supplied clock. Delegate due work to the existing allowlisted executor, which owns the atomic lease claim.
- Never execute tasks awaiting reconciliation, dead-lettered tasks, active leases, or retries that are not yet due.
- Keep errors fail-closed and do not expose lease credentials.

## Candidate snapshot integrity

The read-only candidate scanner returns only bounded task identity and scheduling metadata. It validates positive task IDs, exact non-padded agent identities, supported status/recovery-state pairs, bounded priority and creation metadata, and canonical ISO-8601 due timestamps before returning candidates. Invalid rows fail the scan closed rather than entering recovery coordination. The scanner remains capped at 25 candidates and uses one-row look-ahead to report whether more candidates exist.

## Evidence and activation

Before classifying an expired processing lease or executing a due `retry_wait` task, verify the read-only task/effect/audit evidence chain. Missing, inconsistent, or unavailable evidence causes the candidate to be skipped without recovery mutation or handler execution. Effect-journal event timestamps must be canonical and non-decreasing in append order. Every event must preserve the effect's immutable correlation identifier. The evidence verifier accepts only the persisted recovery-state enum (`legacy`, `ready`, `retry_wait`, `awaiting_reconciliation`, `dead_letter`, `cancelled`) and enforces the supported task-status pairings for active recovery states (`ready`/`processing`, `retry_wait`/`queued`, and terminal recovery states/`failed`). A `ready`/`processing` task must also carry a bounded lease token, positive lease generation, and canonical lease-expiry timestamp; a `retry_wait`/`queued` task must carry a canonical next-attempt timestamp. It validates atomic transition markers as canonical event IDs and requires each non-null marker to reference the latest recovery-stage audit receipt. Ambiguous external effects remain in reconciliation.

The dedicated recovery CI gate covers scanner validation, the explicit-mode recovery pass, local SQLite/D1-adapter recovery, coordinator policy, atomic audit transitions, and evidence-integrity tests. These are synthetic local proofs; they do not access remote D1.

The coordinator remains independent of HTTP and scheduling. The trusted recovery runtime is invoked opportunistically by the dedicated Nonprod Queue event handler after a valid dispatch envelope with a matching durable outbox identity is processed. This does not deploy or activate that Worker. No public Worker, Production Queue, Cron, scheduled trigger, remote D1 migration, secret, provider, or Production feature flag is changed. Queue-consumer deployment and any future scheduled recovery remain separately approval-gated.
