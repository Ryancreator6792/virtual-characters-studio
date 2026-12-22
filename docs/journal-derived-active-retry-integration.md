# Journal-Derived Active Retry Integration

## Status

This change connects the active-lease transient retry helper to the durable side-effect journal. It complements the expired-lease recovery integration.

## Runtime behavior

`scheduleAgentTaskRetryWithLease` first validates that the caller still owns the active task lease. It then reads the task's complete effect journal and derives the side-effect outcome internally. Caller-supplied `sideEffectOutcome` values are ignored and are no longer part of the helper contract.

Only outcomes classified as safe by the existing retry policy may enter `retry_wait`. Any `dispatching` or `unknown` effect makes the task require reconciliation; any applied effect is not automatically repeated. A journal read failure or unsupported state fails closed before the task is mutated.

The returned result includes the derived outcome, effect count, and unresolved effect count. Existing lease-token, generation, expiry, attempt-budget, and bounded-backoff checks remain in place.

## Verification cases

- Empty journal derives `none` and permits a bounded transient retry.
- Prepared-only journal derives `not_started` and permits retry because the contract forbids provider dispatch before the durable `dispatching` transition.
- Unknown journal state blocks retry and leaves the active task/lease unchanged.
- Forged caller outcome is ignored in favor of journal evidence.
- Journal read failure leaves the task/lease unchanged.
- Retry budget exhaustion continues to dead-letter through the existing fenced path.

## Explicit boundaries

- No automatic retry caller, scheduler, Queue consumer, or cron is activated.
- No Worker deployment, binding, secret, or feature flag changes.
- No Production D1 mutation or migration.
- No provider call, paid operation, publishing, or external communication.
- No exactly-once guarantee is claimed.
