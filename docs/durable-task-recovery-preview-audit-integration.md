# Durable Recovery Preview + Audit Integration

## Scope

This module composes the existing bounded candidate scanner, read-only dry-run validator, privacy-minimizing audit formatter, and append-only D1 audit adapter.

## Execution contract

- The only supported stage is `dry_run`.
- Candidate discovery and validation are bounded to 1–25 records (default 10).
- The dry-run validator must explicitly report that it performed no database mutations and invoked neither coordinator nor executor.
- The formatter must return a normalized audit envelope with no sensitive payloads.
- `persistAudit` defaults to `false`. Setting it to `true` explicitly writes the normalized records through the existing atomic D1 batch adapter.
- If persistence fails, the call fails; no success result is returned.

## Safety boundaries

This integration never calls the recovery coordinator, task executor, lease mutation functions, or provider adapters. It does not add an HTTP route, Worker entrypoint, Queue consumer, Cron/scheduled trigger, or deployment configuration. It does not apply migrations or access Production resources. The append-only audit write is the only mutation and is explicit opt-in.

## Validation

Run:

```sh
node --test tests/agent-task-recovery-preview-audit.test.mjs
```

The tests cover default no-write behavior, explicit audit persistence, bounded inputs, read-only contract enforcement, and privacy-envelope validation.
