# Durable Executor Rollout Boundary

## Purpose

Keep the legacy task lifecycle from bypassing the fenced durable executor during an explicitly enabled durable-execution rollout.

## Runtime contract

- `DURABLE_AGENT_EXECUTOR_ENABLED` is a trusted server-side setting and is enabled only when its value is exactly `"true"`.
- When enabled, every `runAgentTask` request is routed through the durable executor first.
- The durable executor's private allowlist remains authoritative. A task type that is not allowlisted is rejected without claiming the task and without falling back to the legacy runner.
- The legacy HTTP `claim`, `complete`, and `fail` actions return HTTP 409 while durable execution mode is enabled. They must not mutate task state.
- Root `POST /api/agent-tasks` creation also returns HTTP 409 while durable execution mode is enabled until a single atomic idempotency + lifecycle-event + outbox creation path is implemented and validated. This prevents queued tasks from being created without durable dispatch intent.
- Read-only task inspection remains available.
- When the setting is absent or not exactly `"true"`, the existing legacy behavior remains unchanged. This preserves the staged rollout and does not enable durable execution by itself.

## Safety boundary

This change does not enable the setting in Wrangler or Production, expand the durable task allowlist, invoke AI providers, activate Queue/Cron processing, migrate remote D1, or deploy a Worker. Durable task creation and Queue dispatch remain separate rollout concerns.

## Required evidence

- An allowlisted Observer task executes through the fenced durable executor when the trusted setting is enabled.
- A non-allowlisted task remains queued and is rejected; no legacy claim or handler invocation occurs.
- Legacy claim/complete/fail HTTP actions are rejected without database writes while the setting is enabled.
- Root task creation is rejected without database writes while the setting is enabled, until atomic idempotent outbox creation is available.
- Existing legacy behavior remains unchanged when the setting is disabled.
- Restricted task approval remains default-deny in both modes.
