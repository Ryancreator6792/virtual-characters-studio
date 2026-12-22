# Durable Task Recovery — Current Main Source Audit Addendum

## Scope and safety boundary

Reviewed current `main` at commit `c57d2c53027459eefab9efa8ea3e75c222ab10ea` on 2026-12-18, following the Stage A1 search audit merged in PR #55.

This is a read-only source review and documentation change only:
- No application runtime code or SQL migration is changed.
- No D1 database, Queue, Worker binding, secret, feature flag, or deployment is changed.
- No Production data is read or mutated as part of this repository source review.
- The quarantined legacy image job remains untouched.

GitHub code search is index-assisted discovery, not a complete parser or proof that no dynamic SQL exists. This addendum records the reviewed search results and the next verification requirements; it does not claim exhaustive static analysis.

## Reviewed search matrix

The following searches were run against the repository's current default branch:

- `agent_tasks`
- `FROM agent_tasks`
- `JOIN agent_tasks`
- `UPDATE agent_tasks`
- `INSERT INTO agent_tasks`
- `DELETE FROM agent_tasks`
- `status = 'queued'`
- `status = 'processing'`
- `attempts`
- `createAgentTask(`
- `claimAgentTask`
- `completeAgentTask`
- `failAgentTask`
- `agent_task_events`
- `task_idempotency`
- `lease_token`

The focused results identify one central runtime writer for `agent_tasks` lifecycle transitions in `src/agents/agent-task-engine.js`. The visual execution-plan review route writes to `visual_execution_plan_reviews`, not to the task lifecycle table. Search hits in tests, docs, schema manifests, and read-only audit workflows were classified separately from runtime writers.

## Runtime lifecycle review

### Creation

`createAgentTask()` in `src/agents/agent-task-engine.js`:
- validates the creator and assigned agent, creator `create_task` permission, task type, JSON object size, priority, and optional project/character/content IDs;
- inserts a legacy `agent_tasks` row with `status='queued'`;
- reads the inserted row back in a separate query;
- accepts no idempotency key or request fingerprint and creates no initial event or outbox intent.

`POST /api/agent-tasks` in `src/agents/agent-task-route.js` is bearer-authenticated with `ADMIN_API_TOKEN`, bounds the request body, and delegates to `createAgentTask()`. It does not accept an idempotency key.

### Claim, completion, and failure

`claimAgentTask()` performs a conditional update requiring task ID, assigned agent, `status='queued'`, and `attempts < agent.maxRetries + 1`. It sets `processing`, `started_at`, increments attempts, and clears the prior error. The conditional update protects against two simultaneous claims of the same queued row, but it does not establish durable ownership after a worker interruption.

`completeAgentTask()` and `failAgentTask()` require task ID, agent role, and `status='processing'`. They do not compare a lease token or fencing generation. A future reclaim mechanism must not be introduced until all state-changing operations are fenced against stale workers.

The current runner executes handlers in the request path. Caught handler failures transition to terminal `failed`; no durable retry schedule, retry delay, reconciliation state, or dead-letter state is implemented in this lifecycle.

### Workflow child-task fan-out

`src/agents/agent-task-runner.js` creates descendants through `createAgentTask()`. The reviewed workflow stages include:
- episode outline -> screenplay/template;
- screenplay/template -> shot plan and subtitles;
- shot plan -> visual production pack;
- visual production pack -> visual execution plan.

Child insertion and parent completion are separate operations. A crash between them can leave a child created while the parent remains processing. A retry of the parent can therefore create duplicate descendants without deterministic parent/stage/child identity and an atomic persistence boundary.

## Authorization, retry limits, and budget controls

The registry in `src/agents/agent-registry.js` defines role-level `maxRetries` values from 1 to 3. These are attempt ceilings checked at claim time, not a durable retry scheduler and not authorization to repeat an external operation.

The allocation policy in `src/agents/agent-task-allocation-policy.js` defines 11 task types and deterministic agent/capability/tool/permission mappings. Two task types are explicitly approval-gated due to potential AI cost:
- `episode_screenplay_generate`
- `episode_subtitle_translation_create`

`src/agents/agent-task-runtime-authorization.js` defaults `ownerApproved` to false and rejects restricted tasks without explicit approval. The runner obtains that approval only from trusted server-side configuration; request-body and task-input data are not accepted as owner approval. This default-deny boundary must remain intact through queue dispatch, retry, recovery, and provider reconciliation.

`src/agents/agent-task-allocation-readiness.js` is a read-only revalidation surface. Automatic assignment, execution, priority changes, and paid AI calls remain disabled in its reported safety contract.

## Read and compatibility consumers

The focused repository search and source review identify these compatibility surfaces:

- `src/agents/agent-task-store.js`: status aggregation, retry counts, stale-task detection, and task history.
- `src/agents/agent-task-queue-store.js`: read-only listing of queued tasks ordered by priority, creation time, and ID.
- `src/agents/agent-performance-store.js`: task status and performance aggregates.
- `src/agents/observer-checks.js`: read-only failed/stale task findings and task-query availability.
- `src/agents/visual-execution-plan-list-route.js`: task reads joined to review metadata.
- `src/agents/visual-execution-plan-review-route.js`: reads completed task output and writes separate review records.
- `src/ai/budget-reservation-audit.js`: joins reservations to tasks and must preserve NULL task-reference interpretation.
- `.github/workflows/production-d1-runtime-state-audit.yml`: bounded read-only Production audit queries; its permission boundary must not be widened as part of this stage.
- Task history, queue, allocation, and Observer dashboard modules under `src/agents` and `src/i18n` consume the legacy status and attempts vocabulary and must be included in migration compatibility tests.

Preserve the legacy `queued`, `processing`, `completed`, and `failed` meanings during an additive rollout. Do not repurpose legacy status values to represent retry wait, reconciliation, quarantine, or cancellation.

## Audit conclusions

1. The central lifecycle writer is identifiable; task creation and state transitions are concentrated in `agent-task-engine.js`.
2. There is no agent-task idempotency key or request fingerprint in the current runtime path.
3. There is no lease, heartbeat, checkpoint, lease generation, or fencing enforcement in the current runtime path.
4. Existing role retry limits are not a durable retry policy.
5. Parent/child fan-out has a crash window that can produce duplicate descendants.
6. Existing owner-approval and paid-cost gates are server-side and default-deny; they must be revalidated on every recovered execution attempt.
7. Existing readers, dashboards, performance reports, budget audits, and read-only Production audit workflows depend on legacy task state and must remain compatible.

## Remaining Stage A1 work before migration authoring

This source review narrows the implementation surface but does not satisfy the complete Stage A1 exit criteria. Before writing migration SQL:

- Perform a local repository-wide static scan of all SQL strings, query builders, indirect DB helpers, and dynamic query construction; review every result. GitHub search alone is insufficient.
- Complete the task-type/approval/budget matrix, including handler mapping and all server-side approval sources.
- Review every child-task fan-out path and define deterministic child identity per parent, stage, and stage version.
- Provision an isolated D1 fixture matching the exact reviewed Production `agent_tasks` schema and populated migration ledger.
- Rehearse an additive migration against that isolated fixture and prove pre-existing rows remain unchanged.
- Add D1-compatible integration tests for idempotency races, fingerprint conflicts, atomic task/event/outbox batches, concurrent claim, lease expiry/reclaim, stale-worker fencing, duplicate child fan-out, retry scheduling, budget revalidation, and ambiguous provider outcomes.
- Recheck the exact Production schema fingerprint immediately before any future migration.

No Production migration, Queue provisioning/binding, secret creation, feature-flag activation, quarantined image-job action, or Worker deployment is authorized by this audit.
