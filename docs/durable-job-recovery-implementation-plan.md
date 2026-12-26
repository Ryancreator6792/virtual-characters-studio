# VCS Durable Job Recovery — Implementation Plan

## Status

Architecture and repository audit completed on 2026-12-18. This document is an implementation plan only. It does not change runtime behavior, database schemas, Cloudflare resources, secrets, feature flags, or production deployment.

## Audit findings

### Agent tasks

- Agent tasks are persisted in D1, and task claiming uses a conditional `queued` to `processing` update. This prevents two concurrent callers from both claiming the same queued row.
- The current task row has no lease owner, lease expiry, heartbeat, checkpoint reference, or durable stage marker.
- Stale processing tasks are detected after 30 minutes for reporting. Detection is not recovery: there is no safe lease-expiry reclaim flow in the inspected task engine.
- The runner executes work within the request path. The inspected Wrangler configuration has no Queues producer/consumer binding or scheduled recovery trigger.
- A task that is interrupted after claim can remain `processing`. The existing fail path marks a task failed, but it does not provide a resumable state transition.
- Workflow child tasks are created before the parent task is marked completed. If execution stops between these operations, a later retry/recovery could create duplicate child tasks unless stage/child creation is idempotent.
- Task creation currently has no caller-supplied idempotency key or unique deduplication constraint.

### Image jobs and budgets

- Image jobs already have a unique optional idempotency key and an attempt counter.
- Image-job state transitions are conditional, and the processor includes reconciliation branches for uncertain D1/storage outcomes.
- The image reconciliation endpoint identifies stale processing jobs for inspection; the inspected route is read-only and does not reclaim or resume them.
- Image generation reserves budget per attempt. Budget reservation keys and settlement/release operations have idempotency protections and dedicated tests.
- A provider timeout can still leave an ambiguous external outcome. A stale job must not be blindly resubmitted unless provider state or a documented safe retry policy resolves that ambiguity.
- Image outputs are written to attempt-specific R2 keys, which helps isolate attempts, but finalization and cleanup still require crash-window tests.

### Verified Production runtime snapshot — 2026-12-18

A manually dispatched, read-only audit completed successfully against the exact Production D1 database `virtual-characters-db` (`5ca631c3-ce1e-4b7d-82d5-1d64b18c113a`). The workflow used fixed `SELECT` queries only and reported `rows_written = 0`.

- Agent tasks: 1 completed task; no queued task older than 24 hours and no processing task older than 30 minutes.
- Image jobs: exactly 1 queued job older than 24 hours; no processing image jobs. The limited metadata query identified it as job ID 1, provider `cloudflare_flux`, `model_id = NULL`, `attempt_count = 0`, with `created_at = updated_at = 2026-12-13T22:23:09.866Z` and no idempotency key. The audit query did not select `started_at`, so that field was not independently verified.
- Given the observed `queued` status and zero attempts, and the inspected lifecycle code (which increments the attempt counter only when transitioning from `queued` to `processing`), the row appears never to have been claimed by the current processor. This is not evidence of a worker interrupted mid-generation. Its original business intent is not established. Do not retry, cancel, delete, or alter it without a separate evidence-based review and explicit approval.
- The production `wrangler.jsonc` declares D1, R2, Workers AI, and `IMAGE_MAX_COST_USD`, but no Queue binding or scheduled trigger. The image processing route is an authenticated, manually invoked endpoint. The provider registry and readiness checks require `IMAGE_PROVIDER_CLOUDFLARE_FLUX_ENABLED=true`, `IMAGE_GENERATION_ENABLED=true`, and `IMAGE_JOB_PROCESSOR_ENABLED=true` before processing. These flags are absent from checked-in Wrangler configuration; actual dashboard/runtime overrides were not inspected, so this audit does not assert their live values. The implementation must remain fail-closed.
- Budget linkage: 4 reservations were found, all terminal (2 `completed`, 2 `released`), with no active reservation older than 30 minutes and no dangling task reference. All 4 have `task_id = NULL`, classified as `no_task_link`. This is consistent with the inspected image-budget code, which reserves image budget using project and character IDs without an agent task ID; it is not evidence of missing agent-task rows.
- AI usage: 12 completed Cloudflare records for `@cf/zai-org/glm-4.7-flash`, totaling 3,095 tokens; 5 completed mock records and 2 failed mock records were also present. These aggregates do not expose prompts or usage payloads.

This snapshot is point-in-time operational evidence, not a live guarantee. It does not establish the intent of the old image job, and it does not authorize any production mutation, image generation, provider activation, or retry.

### Infrastructure configuration

- Current `wrangler.jsonc` declares D1, R2, and Workers AI bindings.
- It does not declare a Cloudflare Queues binding or scheduled trigger.
- The architecture document describes Queues as planned, not as an already deployed capability.
- The production D1 schema is a legacy schema with recorded drift from the canonical migration files. Any new migration must be validated against the actual production schema and isolated non-production databases; never assume the current migration files fully describe production.

## Required target design

1. **Durable task identity:** accept a stable idempotency key at task creation; enforce uniqueness in D1 and return the existing task for duplicate submissions with matching request identity. Reject key reuse with conflicting payloads.
2. **Leased execution:** add a random lease token/owner, lease expiry, heartbeat/update timestamp, and attempt generation. Claim and reclaim must be atomic and fenced so an expired worker cannot commit after a newer worker has taken ownership.
3. **Explicit recoverable states:** distinguish queued, running, retry_wait, awaiting_reconciliation, dead_letter, completed, failed, and cancelled as appropriate. Preserve backward compatibility or use a reviewed state migration.
4. **Stage checkpoints:** persist stage name/version, input and output references, and completion marker. Commit a stage result and the next stage transition atomically where possible.
5. **Idempotent workflow fan-out:** child tasks need deterministic idempotency keys derived from parent task, stage, and child role/type. Parent completion and child-task creation should use a transactional D1 batch/outbox pattern where possible.
6. **Queue delivery:** introduce Cloudflare Queues only after producer, consumer, retry, acknowledgement, dead-letter, and operational behavior are tested. Treat delivery as at-least-once; acknowledge only after durable state is committed.
7. **Safe retry policy:** classify transient, permanent, and ambiguous failures. Use bounded exponential backoff with jitter for known transient failures. Ambiguous paid provider outcomes move to reconciliation/manual review rather than blind resubmission.
8. **Budget and approval fencing:** every retry must reserve or reuse the correct budget operation safely. Recovery must never enable paid providers, publishing, external communications, or Owner Companion writes.
9. **Client resilience:** server task state remains authoritative. Browser-side unsynchronized drafts may use IndexedDB, but UI must distinguish local-only drafts from server-accepted tasks.
10. **Observability:** record append-only task events/correlation IDs, lease expiry, retries, stage transitions, queue age, provider operation IDs, reconciliation decisions, and final recovery outcomes.

## Delivery sequence

### Stage A — contract and schema design
- Finalize state machine and invariants.
- Inspect and document exact production and non-production D1 schemas.
- Design additive migrations for agent-task idempotency, lease/fencing, checkpoints, and event history.
- Define rollback/forward-recovery plan and backup/restore requirements.
- No production writes.

### Stage B — isolated persistence layer
- Implement pure task-state/lease helpers.
- Add local D1 integration tests for atomic claim, lease expiry, fencing, duplicate submissions, conflicting idempotency keys, and stale worker completion rejection.
- Validate migration against a dedicated isolated D1 database.

### Stage C — resumable workflow execution
- Add stage checkpoints and idempotent child-task creation.
- Add crash-window tests around every parent/child transition.
- Preserve existing authorization and approval gates.

### Stage D — queue and recovery orchestration
- Add Queue producer/consumer and scheduled recovery only after Stages A–C pass.
- Test duplicate/delayed delivery, temporary outage, retry exhaustion, dead-letter handling, and recovery after Worker interruption.
- Keep automatic recovery disabled until owner approval and operational evidence are available.

### Stage E — controlled rollout
- Run remote non-production tests and schema preflight.
- Review production schema differences, backup, rollback, and expected downtime/impact.
- Obtain explicit owner approval before any production D1 migration, production binding change, queue activation, secret creation, or Worker deployment.
- Roll out behind fail-closed feature flags; verify health, queue state, task integrity, costs, and audit events before widening access.

## Backup and restore evidence gate

Backup/restore evidence is a prerequisite for broader recovery claims, but evidence must be classified by what was actually exercised.

- Local SQLite backup/restore proves repository fixture portability only.
- A disposable probe rehearsal proves only the explicitly recorded probe-table scope.
- A same-database table recreation is not an independent-target disaster-recovery restore.
- A full durable-task restore requires the `durable-task` export profile, a separately confirmed disposable target, schema and migration-ledger comparison, aggregate row-count comparison, integrity checks, foreign-key checks, and read-only post-restore verification.
- Evidence records must preserve database identity assurance, artifact SHA-256 and size, restore execution result, before/after bookmarks where available, and read-back counts without copying row values or credentials into manifests.
- A local evidence-record validator may check structure and internal consistency only. It must not imply that it authenticated Cloudflare or cryptographically proved remote activity.

The 2026-12-26 lab rehearsal is recorded as `same_database_table_recreation` in `docs/nonprod-d1-backup-restore-lab-evidence.json`. It is intentionally not marked as a full restore acceptance or a durable-task recovery capability.

No Production database, Worker deployment, migration, Queue/Cron activation, secret, feature flag, or automatic recovery trigger is authorized by this evidence gate. Those actions remain separate approval-controlled steps.

## Acceptance criteria

- Duplicate client submission creates one logical task.
- Concurrent workers cannot hold valid ownership for the same task.
- A worker with an expired/fenced lease cannot overwrite a newer worker's result.
- Interrupted tasks resume from the last committed checkpoint or enter a safe reconciliation state.
- Child tasks are not duplicated when a parent stage is retried.
- Provider ambiguity never causes an unapproved duplicate paid operation.
- Budget reservations and settlements remain correct across retries and recovery.
- Client disconnection does not cancel a server-accepted task.
- Queue messages are acknowledged only after durable state is committed.
- Retry exhaustion leads to a visible quarantine/dead-letter state, not an infinite loop.
- Publishing, external communication, paid services, and sensitive owner permissions remain gated.

## Explicit non-goals for this plan

- No claim of exactly-once delivery; the design assumes at-least-once delivery plus idempotent consumers.
- No promise that unsynchronized browser-only input survives device power loss.
- No automatic provider failover to a paid provider.
- No production database changes, Cloudflare resource creation, secret changes, feature-flag activation, or deployment as part of this document.
