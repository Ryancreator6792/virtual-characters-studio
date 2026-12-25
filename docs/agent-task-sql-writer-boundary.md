# Agent Task SQL Writer Boundary

## Purpose

Keep direct writes to the durable task lifecycle table visible and reviewable. New runtime SQL writers must not bypass the approved task lifecycle stores without an explicit architecture review.

## Current reviewed writer inventory

The source scan on main commit \`93d6289c885c24a27107f337b598ec810ee6c958\` identified these direct \`agent_tasks\` writers:

| Source | Responsibility | Boundary |
|---|---|---|
| \`src/agents/agent-task-engine.js\` | Legacy task creation and claim/complete/fail | Compatibility path while durable execution remains disabled |
| \`src/agents/agent-task-idempotency-store.js\` | Idempotent task-only insert | Focused contract-test helper; it does not write initial event/outbox and must not be wired into runtime task creation |
| \`src/agents/agent-task-root-create-store.js\` | Root task creation | Atomic task + initial event + dispatch outbox batch; trusted feature flags gate route use |
| \`src/agents/agent-task-lease-store.js\` | Lease lifecycle | Fenced claim, heartbeat, checkpoint, completion, failure, retry, and expired-lease recovery |
| \`src/agents/agent-task-atomic-fanout-store.js\` | Parent/child workflow fan-out | Fenced atomic parent-stage + child/event/outbox batch |
| \`src/agents/agent-task-recovery-atomic-commit.js\` | Recovery state transition | Atomic fenced recovery transition and audit record |
| \`src/agents/owner-manual-resume-atomic-commit.js\` | Owner-authorized manual resume | Consumes the authorization and commits task transition, event, and dispatch outbox |
| \`src/agents/agent-task-outbox-dispatch-store.js\` | Dispatch exhaustion | Moves eligible queued task to dead-letter/failed after outbox delivery exhaustion |

Read-only task consumers, including queue/history/summary, Observer, performance, inspection, and budget-audit readers, are not authorized writers.

## Guard behavior

\`scripts/check-agent-task-sql-writers.mjs\` scans JavaScript and TypeScript source under \`src/\` for direct \`INSERT\`, \`REPLACE\`, \`UPDATE\`, and \`DELETE\` statements targeting \`agent_tasks\`.

- A writer outside the reviewed allowlist fails CI.
- An allowlisted writer that no longer contains a detected direct write fails CI, prompting inventory review.
- Dynamic SQL write targets using template interpolation fail closed for manual review.
- Adjacent JavaScript string literals are normalized before scanning.
- Comments are ignored; SQL text inside string and template literals is retained.

The guard is intentionally narrow: it protects direct \`agent_tasks\` DML in runtime source. It is not a complete SQL parser, does not prove the absence of indirect writes through opaque helpers or external services, and does not scan test fixtures, migrations, or operational scripts. Those remain subject to their dedicated reviews and tests. A passing guard is evidence of consistency with this allowlist, not proof of database correctness.

## Rollout invariants

- The legacy writer remains available only under the existing staged rollout boundary; this guard does not enable durable execution.
- The task-only idempotency helper is not a substitute for atomic root task/event/outbox creation.
- Durable root creation, lease transitions, fan-out, recovery, manual resume, and dead-letter updates must remain in their dedicated stores.
- No migration, remote D1 mutation, Queue activation, Worker deployment, provider activation, or feature-flag change is performed by this guard.
