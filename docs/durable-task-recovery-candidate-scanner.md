# Durable Task Recovery Candidate Scanner

## Scope

`scanDurableTaskRecoveryCandidates` performs one read-only, bounded query over `agent_tasks`. It identifies:
- Processing tasks whose persisted lease has expired and whose lease identity metadata is structurally present. Only tasks explicitly in `recovery_state='ready'` are surfaced; legacy, cancelled, dead-lettered, and reconciliation states are excluded from this candidate class.
- Queued tasks in `retry_wait` whose persisted `next_attempt_at` is due.

## Safety properties

- Uses the existing recovery indexes from migration 0006.
- Requires a caller-supplied observation time and applies it consistently to both candidate classes.
- Enforces a default limit of 10 and a hard maximum of 25.
- Uses deterministic ordering: priority descending, creation time ascending, task ID ascending.
- Returns task/agent identity, state, reason, priority and relevant timestamp only.
- Never selects lease tokens, input/output payloads, checkpoint data, or side-effect journal contents.
- Executes a SELECT-only query; it does not mutate task state.
- Does not invoke the recovery coordinator, executor, Queue, HTTP route, cron, or Worker entrypoint.

## Candidate semantics

A candidate is only a discovery result, not a recovery decision. The coordinator and lease store remain responsible for identity preflight, side-effect journal classification, lease fencing, reconciliation, retry safety and allowlisted execution. Legacy or malformed lease rows are not silently promoted into retry candidates.

## Activation boundary

This module is not wired into runtime entrypoints. No migration, remote database operation, secret, feature flag, provider call, scheduled trigger, deployment, or production resource is changed by this change. Any future coordinator integration or trigger activation requires separate review and owner approval.
