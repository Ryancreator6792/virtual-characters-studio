# Durable Reconciliation Migration Chain Proof

## Purpose

This proof validates the ordered local SQLite migration chain from 0006 through 0017 against the repository's synthetic legacy-shaped Agent Task baseline. It complements focused migration and store tests by exercising the schema transitions together, including audit-table rebuilds and later owner-authorization constraints.

## Verified scope

The test:

- Applies migrations 0006 through 0017 in numeric order to an in-memory SQLite database.
- Confirms all original task columns and values remain unchanged.
- Confirms pre-existing tasks retain recovery_state = legacy; no task becomes automatically retryable.
- Confirms the durable inbox, effect journal, recovery audit, reconciliation lease/audit, owner approval/atomic-commit, and manual-resume authorization tables exist after the complete chain.
- Confirms the recovery transition and approval consumption-event columns survive the sequence.
- Exercises the final reconciliation audit event allowlist and the manual-resume lifecycle/audit constraints introduced by migrations 0016 and 0017.
- Runs a foreign-key integrity check after the synthetic lifecycle proof.

## Execution

Run locally with Node.js 22:

~~~sh
node --test tests/durable-reconciliation-migration-chain.test.mjs
~~~

The GitHub Actions workflow runs this proof alongside the focused Migration 0009 tests when any migration in the covered range, the synthetic baseline, the test, or its workflow changes.

## Safety boundary

This is an in-memory SQLite proof using only synthetic repository fixtures. It does not connect to Cloudflare, read or write any D1 database, apply a remote migration, deploy a Worker, activate a Queue or Cron trigger, enable a feature flag, or invoke an agent executor. It is not evidence that any remote database has these migrations applied.

Remote Non-Production and Production migration activity remains separately reviewed and explicitly approval-gated.
