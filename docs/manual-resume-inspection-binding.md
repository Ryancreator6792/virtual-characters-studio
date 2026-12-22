# Fresh Inspection Binding for Manual Resume Authorization

## Purpose
Stage B10 adds a fail-closed binding check between the read-only recovery inspection and a separately loaded current task snapshot. It closes the gap where an inspection digest could be reused after the task changed.

The validator requires:
- a valid inspection for the exact task ID;
- verified recovery evidence;
- the inspection's status, recovery state, execution lease generation, and task update timestamp to match the caller's current trusted task row;
- an observation no older than 60 seconds and not in the future;
- the inspection contract to continue reporting `safeToResume=false` and `executionInvoked=false`.

The inspection report now exposes the task's lease generation and recovery transition ID as non-secret metadata.

## Trust boundary
The caller must load `currentTask` from trusted server-side storage and run a fresh read-only inspection. Request-body task snapshots are not trusted. The validator is pure and does not authenticate, query, write, issue, revoke, consume, resume, retry, lease, enqueue, or invoke providers.

A valid result proves only that the inspected snapshot is fresh and matches the currently loaded task snapshot. It is not an authorization to resume. The task may still be quarantined for unknown side effects or require separate policy and owner review.

## Verification
SQLite/Node test workflow exercises exact snapshot matching, state and generation drift, stale/future timestamps, invalid evidence, and non-execution invariants. No remote D1 migration or Production deployment is included.
