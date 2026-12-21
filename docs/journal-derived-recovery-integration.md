# Journal-Derived Expired Lease Recovery Integration

## Status

This change connects the expired-lease recovery primitive to the durable side-effect journal. It does not add a scheduler, queue consumer, automatic recovery loop, or production integration.

## Runtime boundary

`recoverExpiredAgentTaskLease` now loads the task's complete effect journal through `getAgentTaskSideEffectOutcome` and derives its safety classification internally. It no longer accepts a caller-supplied `sideEffectOutcome` as an input.

The journal read is fail-closed: if the D1 read fails or contains an unsupported state, recovery throws before mutating the task. The task transition remains fenced by the existing task id, agent role, processing status, old lease token, old lease generation, expired lease timestamp, and attempt count predicates.

## Classification behavior

- No effect records: `none`.
- Only prepared records: `not_started`; preparation alone is not permission to call an external provider.
- Confirmed not-applied records: `not_applied`, unless another effect is applied or ambiguous.
- Any applied record: `applied`, unless another effect is ambiguous.
- Any dispatching or unknown record: `unknown` and reconciliation is required.

Ambiguous effects take precedence across the entire task journal. A task with any unresolved dispatch is never returned to the retry queue by this recovery path.

The recovery result includes the derived outcome, total effect count, and unresolved effect count for audit/debug visibility.

## Verification

The lease-store tests exercise prepared-state derivation, unknown-state precedence, ignoring a forged caller outcome, fail-closed journal read errors, existing lease-race fencing, and stale-worker rejection.

## Explicit non-goals

- No scheduled or continuous recovery.
- No Queue or Worker deployment or binding changes.
- No Production D1 migration or mutation.
- No provider calls, paid operations, publishing, or external communications.
- No claim of exactly-once execution.
- This integration does not yet change the separate active-task retry scheduling helper; that path requires its own reviewed journal-aware integration before any automatic retry caller is enabled.
