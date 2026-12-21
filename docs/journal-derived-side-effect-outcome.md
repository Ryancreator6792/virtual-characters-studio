# Journal-Derived Side-Effect Outcome

## Purpose

Expired-lease recovery must use durable journal evidence, not a caller-supplied guess. This helper derives the conservative outcome consumed by the recovery policy.

## Classification

- No effect records: `none`.
- All records still `prepared`: `not_started`; the contract forbids provider dispatch before `dispatching` is durable.
- One or more `not_applied` or `reconciled_not_applied`, with no applied or ambiguous record: `not_applied`.
- One or more `applied` or `reconciled_applied`, with no ambiguous record: `applied`.
- Any `dispatching` or `unknown` record: `unknown`, which takes precedence over all other states.

Unknown and applied outcomes are not automatically retryable by the existing recovery policy. The classifier fails closed on malformed or unsupported records.

## Boundary

This change supplies a database-backed evidence reader and pure classifier. It does not activate a recovery worker, add a scheduled trigger, dispatch Queue messages, call providers, or change Production. The next integration step must make the recovery entry point obtain this outcome internally rather than accepting an arbitrary caller string.
