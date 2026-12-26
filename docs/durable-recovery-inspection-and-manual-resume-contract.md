# Durable Recovery Inspection and Manual Resume Authorization Boundary

## Status

This change adds an isolated read-only inspection primitive and local contract tests. It does not expose an HTTP route, Owner Companion capability, Worker entrypoint, Queue/Cron trigger, task executor, or manual resume operation.

## Inspection contract

`inspectDurableTaskRecovery` accepts a trusted database binding, a positive task ID, and an observation timestamp. It returns a bounded report with:

- task state and recovery state;
- integrity verification result for effect-event history and recovery audit evidence;
- count of unknown effects;
- reconciliation lease presence, generation, expiry, and active/expired classification;
- pending/consumed/revoked approval counts without exposing approval contents;
- durable resolution receipt summaries;
- deterministic effect-linked AI budget reservation status, including reserved/completed/released counts and unmatched task reservations;
- per-section source name, observed timestamp, access status, and record count.

All inspected sections use read-only SELECT statements. Budget reservations are linked to effects only by recomputing the deterministic `effect:v1:<taskId>:<sha256(operationKey)>` request key; raw request keys are never returned. Reservations that cannot be linked are reported separately and are not silently assigned to an effect. If the budget table cannot be read, the report marks that section unavailable without claiming that no reservations exist. Lease tokens, task payloads, provider request/response data, fingerprints, and evidence bodies are not selected for the report. The integrity verifier remains the authority for evidence-chain consistency.

The report is descriptive, not executable. `safeToResume` is always false and `executionInvoked` is always false. A committed reconciliation receipt means only that the effect outcome was durably reconciled; it does not mean the task has resumed or may be retried.

## Classification rules

- `task_not_found`: no task row exists.
- `evidence_invalid_manual_review_required`: integrity verification fails; no later state can override this.
- `reconciliation_lease_active`: the task remains quarantined and an unexpired reconciliation lease exists.
- `owner_reconciliation_review_required`: the task remains quarantined with an unknown effect and no active reconciliation lease.
- `reconciliation_committed_task_not_resumed`: a durable reconciliation commit receipt exists; task execution remains separate.
- `retry_wait_separate_policy_required`: a retry is due or pending, but this report does not authorize it.
- `dead_letter_manual_review_required`: the task remains dead-lettered and requires separate review.
- `execution_lease_expired_inspection_required`: an execution lease appears expired; no recovery transition is performed.
- `no_recovery_action_indicated`: none of the above conditions is established.

Every classification is informational. No classification is a grant of execution authority.

## Future manual resume authorization — design only

A future manual resume capability must be a separate authority domain from effect reconciliation. In particular, the existing `owner_reconciliation_approvals` records authorize a specific evidence-backed effect resolution only; they must never be reinterpreted as permission to resume or retry a task.

Before any resume endpoint or execution integration is proposed, a separate design and review must define:

1. A verified owner principal derived only from the trusted Cloudflare Access execution context; request body, query, cookies, and caller-controlled headers are not identity.
2. A distinct, immutable, single-use resume authorization record bound to the exact task ID, current task state/version, execution lease generation, allowed operation, current evidence digest, owner principal, issue time, and expiry.
3. Atomic authorization consumption plus append-only audit receipt, with rollback on any mismatch or audit failure.
4. Fail-closed denial for stale evidence, changed task state/version, changed generation, expired/revoked/consumed authorization, mismatched operation, or non-owner principal.
5. Explicit distinction between authorization issuance, authorization consumption, and actual execution. None implies the next.
6. Idempotency and crash recovery that cannot duplicate a provider side effect; ambiguous prior effects remain quarantined until independently reconciled.
7. Separate owner approval before any runtime route, Owner Companion permission, executor allowlist, Queue/Cron trigger, provider adapter, or task-state transition is introduced.

The future authorization must not be satisfied by a reconciliation lease, a reconciliation approval, an agent role, a scanner classification, or an inspection report. No schema or runtime behavior for this future capability is created here.

## Verification and non-goals

Local tests verify the inspection classification, evidence fail-closed behavior, omission of lease credentials, and SELECT-only access. This work does not claim to verify a live Cloudflare D1 database.

No task state, attempt counter, execution lease, reconciliation lease, approval, budget reservation, audit row, or commit receipt is modified. No provider lookup or invocation, task resume/retry, Queue/Cron scheduling, remote D1 migration, credential operation, or Production deployment is included.
