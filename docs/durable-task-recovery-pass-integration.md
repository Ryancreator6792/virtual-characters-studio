# Durable Task Recovery Pass Integration

## Purpose

`runDurableTaskRecoveryPass` composes the read-only candidate scanner with the bounded recovery coordinator in one server-side module.

## Modes

- `preview` (default): performs the bounded SELECT-only scan and returns candidate metadata. It never invokes the coordinator or mutates tasks.
- `recover`: must be explicitly selected by the caller and requires trusted server-side `loadTask` and `handlers`. It passes only task and agent identities to the coordinator. The coordinator retains lease fencing, side-effect journal classification, reconciliation gates, retry timing, and the durable executor allowlist.

## Safety boundaries

- Default limit is 10; hard maximum is 25.
- Invalid mode, unsafe limit, missing trusted dependencies, and oversized scanner responses fail closed.
- The coordinator is never invoked in preview mode.
- Recovery mode is an explicit invocation and may classify expired leases or execute already-due allowlisted retry tasks. It is not a dry run.
- The integration does not add a Queue consumer, HTTP route, cron, scheduled trigger, Worker entrypoint, migration, secret, provider, deployment, or production resource.
- No automatic trigger is enabled. Any runtime wiring or scheduled activation requires a separate reviewed change and owner approval.

## Validation

The focused Node.js test suite verifies preview isolation, explicit recover gating, identity-only delegation, bounded limits, and fail-closed input validation.
