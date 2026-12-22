# Durable Task Recovery — Stage A1 Repository Search Audit

## Status and safety boundary

This document records a targeted repository search and source review performed against `main` at commit `84054516abef7aa4bd2583958f6a5e34b1f8327e` on 2026-12-18.

- Documentation only: no runtime code, SQL migration, D1 database, Queue, Worker binding, secret, feature flag, or deployment is changed.
- Production data and the quarantined legacy image job remain untouched.
- GitHub code search is an index-assisted discovery tool, not a complete parser or proof that no other dynamic SQL exists. The findings below are a reviewed first pass, not a claim of exhaustive static analysis.

## Confirmed task lifecycle implementation

### Creation and identity

- `src/agents/agent-task-engine.js` — `createAgentTask()` validates creator and assigned agent availability, the creator's `create_task` permission, task type, JSON object size, priority, and optional project/character/content IDs. It inserts a legacy `agent_tasks` row in `queued` state and reads the row back in a separate query.
- No caller idempotency key, request fingerprint, deterministic task identity, initial task event, or transactional outbox is accepted or written.
- `src/agents/agent-task-route.js` — authenticated `POST /api/agent-tasks` accepts agent/task fields and delegates to `createAgentTask()`. It uses `ADMIN_API_TOKEN` bearer authentication and bounds the request body. The route does not accept an idempotency key.
- `src/agents/agent-task-runner.js` — workflow fan-out creates descendant tasks through the same `createAgentTask()` function.

### Claim, attempts, completion, and failure

- `claimAgentTask()` in `src/agents/agent-task-engine.js` atomically changes only a matching `queued` row to `processing`, sets `started_at`, increments `attempts`, and clears the error. The conditional update also checks agent role and `attempts < agent.maxRetries + 1`.
- The agent registry in `src/agents/agent-registry.js` defines `maxRetries` per agent. Current values are 1–3 retries, depending on role. This is an attempt ceiling, not a durable retry scheduler.
- `completeAgentTask()` and `failAgentTask()` update rows only when task ID, agent role, and `status='processing'` match. They do not compare a lease token or fencing generation because those fields do not exist.
- `runAgentTask()` in `src/agents/agent-task-runner.js` claims and executes within the request path. On caught execution failure it calls `failAgentTask()`, which moves the task to terminal `failed`; it does not schedule a delayed retry or reconciliation state.
- A future lease reclaim cannot safely be added only to the claim query: completion, failure, checkpoint, and child fan-out writes must all be fenced against stale workers first.

## Authorization and approval gates

- `src/agents/agent-task-allocation-policy.js` defines deterministic task-type to agent/capability/tool/permission mappings.
- `episode_screenplay_generate` and `episode_subtitle_translation_create` explicitly require owner approval due to potential AI cost.
- `src/agents/agent-task-runtime-authorization.js` revalidates task type, assigned agent, enabled state, capability, tool, permission, and owner approval. `ownerApproved` defaults to `false`.
- `src/agents/agent-task-allocation-readiness.js` is a read-only revalidation layer. It does not assign or execute tasks; it explicitly reports automatic assignment and execution as disabled.
- These controls must remain intact when durable retries, queue consumers, and recovery orchestration are introduced. A retry must not convert a previously denied or approval-gated operation into an approved one.

## Additional task-table readers and operational surfaces found

The targeted search for `agent_tasks`, queued/processing status predicates, and task lifecycle functions identified these additional source surfaces for migration compatibility review:

- `src/agents/agent-task-store.js` — task summary, status aggregation, and stale-task reporting.
- `src/agents/agent-task-queue-store.js` — read-only queued task listing ordered by priority, creation time, and ID.
- `src/agents/agent-performance-store.js` — task status and performance aggregates.
- `src/agents/observer-checks.js` — read-only Observer findings for failed/stale tasks and task-query availability.
- `src/agents/visual-execution-plan-list-route.js` — reads task rows and joins latest review metadata.
- `src/agents/visual-execution-plan-review-route.js` — reads task output and status before recording/retrieving review state.
- `src/ai/budget-reservation-audit.js` — joins budget reservations to task rows; preserve its interpretation of NULL task references.
- `.github/workflows/production-d1-runtime-state-audit.yml` — bounded read-only Production task/image/budget/usage audit queries. Do not expand its permissions or turn it into a mutation workflow as part of this stage.

## Related tests discovered

The task lifecycle and compatibility test surface includes:

- `tests/agent-task-engine.test.mjs`
- `tests/agent-task-route.test.mjs`
- `tests/agent-task-runner.test.mjs`
- `tests/agent-task-run-route.test.mjs`
- `tests/agent-task-runner-content.test.mjs`
- `tests/agent-task-store.test.mjs`
- `tests/agent-task-queue-store.test.mjs`
- `tests/agent-task-stale-detection.test.mjs`
- `tests/agent-task-history-route.test.mjs`
- `tests/agent-task-allocation-policy.test.mjs`
- `tests/agent-task-allocation-readiness.test.mjs`
- `tests/agent-task-allocation-readiness-route.test.mjs`
- `tests/observer-checks.test.mjs`
- Workflow-specific runner/pipeline tests include `tests/entry-screenplay-workflow.test.mjs`, `tests/entry-scriptwriter-workflow.test.mjs`, `tests/production-shot-plan-runner.test.mjs`, `tests/visual-execution-plan-runner.test.mjs`, `tests/visual-production-pack-runner.test.mjs`, and `tests/episode-production-pipeline.test.mjs`.

The tests use in-memory D1-like mocks for many lifecycle cases. Before implementing schema changes, add true D1-compatible integration tests for uniqueness races, atomic batches, partial indexes, lease fencing, and crash windows; mocks alone do not establish SQLite/D1 transactional behavior.

## Stage A1 design implications

1. Preserve the legacy `queued`, `processing`, `completed`, and `failed` status meanings during an additive compatibility period. Existing dashboards, Observer checks, allocation reports, and performance aggregates depend on them.
2. Add recovery-aware state separately (as specified in `docs/durable-task-schema-contract.md`) rather than repurposing legacy statuses without a compatibility review.
3. Treat `maxRetries` as an existing role-level upper bound, not permission to blindly rerun a failed or ambiguous paid operation. Define a durable retry policy with explicit failure classification, bounded delay, and owner approval/budget revalidation.
4. Introduce leases and fencing together. Claim, heartbeat, checkpoint, child-task creation, completion, and failure must all prove current lease ownership.
5. Make child fan-out deterministic and idempotent. A parent retry must not create duplicate descendants.
6. Preserve the current approval default-deny behavior. Queue delivery or automatic recovery must not imply owner approval.
7. Preserve all read-only consumers and the read-only Production audit boundary.

## Remaining Stage A1 exit criteria

This search pass narrows the source inventory but does not complete Stage A1. Before authoring a migration:

- Review every SQL string and dynamic query path returned by a repository-wide local/static scan, including indirect helpers and imported lifecycle functions.
- Confirm all task types and their approval/budget requirements against the current registry and allocation rules.
- Provision an isolated D1 database with a fixture matching the exact current Production `agent_tasks` table and the populated migration ledger.
- Rehearse an additive migration against that fixture; prove all pre-existing rows are unchanged and new constraints/indexes/defaults work.
- Add D1 integration tests for duplicate idempotency keys, conflicting payload fingerprints, concurrent claim, lease expiry/reclaim, stale-worker fencing, atomic outbox insertion, duplicate child fan-out, retry scheduling, and ambiguous provider outcomes.
- Recheck the exact Production schema fingerprint immediately before any future migration.

No Production migration, Queue provisioning/binding, secret creation, feature-flag activation, old image-job action, or Worker deployment is authorized by this audit.
