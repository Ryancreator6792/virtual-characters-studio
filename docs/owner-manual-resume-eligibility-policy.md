# Owner Manual Resume Eligibility Policy

## Status and scope

This document closes the policy-definition gap identified by the atomic manual-resume contract. It defines a conservative, deny-by-default eligibility boundary for a future owner-authorized resume transition.

The pure runtime eligibility evaluator and owner-authenticated read-only preflight route are implemented. The evaluator is deny-by-default; the route exposes only a privacy-minimized policy result. The current recovery inspection report continues to return `safeToResume: false`. A positive policy result remains informational only and does not authorize execution.

## Decision model

Eligibility is the conjunction of every gate below. A positive result from one gate cannot override a failure or unknown result from another. Missing fields, unsupported task types, unrecognized effect states, incomplete evidence, stale snapshots, and unavailable policy configuration all deny.

The only task-state combination that may proceed to the remaining gates is:

| Task status | Recovery state | Policy |
| --- | --- | --- |
| `failed` | `awaiting_reconciliation` | Candidate only; all remaining gates must pass |
| `queued` | any | Deny; normal outbox/Queue dispatch owns queued work |
| `processing` | any | Deny; lease recovery/fencing owns expired execution |
| `failed` | `retry_wait` | Deny; normal retry scheduler owns due retries |
| `failed` | `dead_letter` | Deny; separate dead-letter review is required |
| any | `legacy`, `ready`, `cancelled`, unknown | Deny |
| `completed` or other terminal status | any | Deny |

A failed task awaiting reconciliation is not eligible merely because it matches this row. It is only the entry point to effect, lease, approval, attempt, executor, and checkpoint validation.

## Effect-level eligibility

Evaluate every effect independently by stable `effectId`. Aggregate counts and task-level resolution counts are insufficient.

| Effect journal state | Resume decision | Required interpretation |
| --- | --- | --- |
| `not_applied` | Potentially allowed | The journal proves the operation was not applied; verify its complete event chain and exact effect identity |
| `reconciled_not_applied` | Potentially allowed | Require one valid immutable resolution receipt whose `effectId` matches this exact effect and whose resolution is `not_applied` |
| `prepared` | Deny | A prepared operation is not proof that no external dispatch occurred |
| `dispatching` | Deny | Dispatch outcome may be ambiguous |
| `unknown` | Deny | Must remain quarantined until independently reconciled |
| `applied` | Deny | Generic resume could repeat an already-applied side effect |
| `reconciled_applied` | Deny | The operation is durably confirmed applied; a future checkpoint-continuation capability would require a separate contract |

Additional rules:

- Every effect must be represented in the verified journal and linked to its event history. Any missing, duplicated, orphaned, or unrecognized linkage denies.
- A `reconciled_not_applied` receipt must match the exact task, effect ID, and effect generation. A receipt for another effect, a task-level count, or a matching resolution string is not sufficient.
- An effect with a resolution receipt but a current state inconsistent with that receipt denies.
- If the task is awaiting reconciliation but no effect explains that state, deny for manual review rather than inferring that the task is side-effect-free.
- The inspection digest must bind all fields used by this decision, including exact effect identities, states, generations, and linked resolution receipts.

## Lease, approval, and concurrency gates

Deny if any of the following is true or cannot be determined:

- The task has an active execution lease, non-null lease token, or a lease generation/snapshot mismatch. An expired lease is not revived.
- A reconciliation lease is active. An expired or absent lease is necessary but not sufficient.
- An approval is pending, active, or otherwise unresolved for the task. Reconciliation approvals remain limited to their exact effect-resolution scope and never grant resume authority.
- A recovery transition is in progress or its identity changes after inspection.
- The task, effect journal, resolution receipts, approvals, or lease state changes between inspection and commit.

Every mutable predicate must be rechecked in the same atomic D1 transaction that consumes the owner authorization and writes the task lifecycle event and dispatch outbox row. Earlier reads are advisory only. A zero-row conditional update, unexpected row count, or incomplete receipt set aborts the entire transaction.

## Retry budget and executor eligibility

- Never reset, decrement, or otherwise rewrite the task's attempt count to make it eligible.
- Resume is denied when the current attempt count is at or above the effective maximum.
- The effective maximum must come from the same trusted, versioned task/agent execution policy used by the normal executor. Missing, conflicting, or unavailable configuration denies.
- The task type and agent role must still be explicitly registered and allowlisted for the durable executor at commit time.
- The normal executor remains responsible for its existing authorization, capability, budget, provider-adapter, and lease-fencing checks. Manual resume does not bypass or duplicate those controls.
- If the existing retry policy does not define how an owner-authorized continuation consumes the retry budget, implementation must stop until that policy is specified and tested. Do not invent a new counter or silently inherit an unrelated limit.

## Checkpoint and stage semantics

Checkpoint data is not execution authority. A checkpoint may be used only when all of the following are true:

1. The task type has an explicit, versioned stage contract registered with the durable executor.
2. The checkpoint is structurally validated by that task-type contract; arbitrary JSON is never passed through as trusted input.
3. The checkpoint's `stage_key` and `stage_version` match a currently supported stage definition.
4. The checkpoint identity/version and a canonical digest are included in the inspected authorization binding and rechecked at commit time.
5. The resumed handler is explicitly idempotent from that checkpoint and cannot replay an applied or ambiguous effect.

If no checkpoint exists, restart from the beginning is allowed only when the task-type registry explicitly declares that task type restart-safe and all effects independently pass the effect-level rules above. Otherwise deny. A checkpoint version mismatch, unknown stage, invalid checkpoint, or unavailable validator denies.

The recovery inspection already reports bounded checkpoint presence, validity, stage key/version, and a SHA-256 digest without exposing checkpoint contents. The owner preflight now adds a versioned SHA-256 fingerprint over the exact bounded policy predicates, including checkpoint metadata, effect state, policy provenance, approvals, and resolution receipts. This fingerprint is an audit/change-detection reference only: it is not authorization and is not yet a commit-time atomic binding. Any task with a checkpoint therefore remains ineligible until a reviewed, task-type-specific continuation contract and atomic revalidation are implemented. The checkpoint body and provider payload must never be exposed in owner inspection output.

## Current fail-closed result

This document does not make any task eligible today. It defines the policy gates that a later implementation must enforce and test. In particular:

- `safeToResume` remains false in inspection output.
- Authorization issuance and consumption remain receipt operations, not task execution.
- No HTTP endpoint may claim a lease, execute a handler, publish Queue work, or call a provider.
- The only permitted dispatch path remains the existing durable outbox relay followed by the existing Queue inbox and trusted executor.
- Any state not explicitly covered by this contract is denied.

## Required implementation and test sequence

Before enabling any resume transition:

1. Extend the existing read-only checkpoint identity/version/digest and retry-policy provenance into a reviewed task-type-specific continuation contract, then bind and recheck the fingerprint inputs in the eventual atomic commit.
2. Define the authoritative versioned task/agent policy source and exact attempt-budget semantics with the normal executor.
3. Implement a pure eligibility evaluator that consumes the complete trusted inspection and returns bounded reason codes; default every unknown to deny.
4. Add adversarial unit tests for every row and every deny condition in this document.
5. Add local SQLite/D1 integration tests proving commit-time fencing for effect changes, resolution linkage, task snapshot, lease, approval, retry budget, executor allowlist, and checkpoint drift.
6. Prove concurrent consume/revoke/resume attempts yield at most one authorization outcome, lifecycle event, and outbox row; prove response-loss replay returns the original durable receipt.
7. Verify duplicate Queue delivery is deduplicated by the existing inbox and cannot increment task attempts or repeat a side effect.
8. Review the complete diff and CI before merge. Remote D1 migration, Worker deployment, Queue/Cron activation, and provider execution remain separate owner-controlled actions.

## Non-goals

This policy does not authorize reconciliation, retry scheduling, dead-letter reopening, checkpoint editing, task cancellation, direct Queue publication, direct executor invocation, provider calls, or changes to owner permissions. Those remain separate capabilities with separate contracts and approvals.
