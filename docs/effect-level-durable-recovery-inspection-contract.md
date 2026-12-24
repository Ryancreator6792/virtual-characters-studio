# Effect-Level Durable Recovery Inspection Contract

## Purpose

The read-only durable recovery inspection now returns bounded, effect-level summaries so a later resume policy can reason about each side effect independently. Aggregate effect counts and a total unknown count are not sufficient to establish that every effect is retry-safe.

## Returned effect summary

For each effect, the inspection exposes only:

- Stable effect ID.
- Current journal state.
- Operation type.
- Attempt generation and last lease generation.
- Created, updated, and resolved timestamps.

It does not expose operation keys, request fingerprints, provider request/response payloads, evidence bodies, or lease credentials. The integrity verifier continues to validate the full append-only event chain internally.

Each durable reconciliation resolution summary now includes its effectId. This preserves the association between a committed resolution and the exact effect it resolves; a task-level list of resolutions without effect identity is insufficient for a safe eligibility decision.

## Authorization digest

The canonical owner manual-resume inspection digest advances to schema v2 and includes the effect-level summaries and effect-linked reconciliation receipts. This ensures that a change to an effect state, generation, resolution timestamp, or resolution-to-effect association changes the authorization binding.

Authorizations issued against the prior digest schema are intentionally not accepted by the new consumer calculation. They must be freshly inspected and reissued; this is a fail-closed compatibility boundary, not an automatic migration of existing authorizations.

## Interpretation constraints

- safeToResume remains permanently false in the inspection report.
- A verified evidence chain proves consistency, not that the task is eligible for execution.
- not_applied and reconciled_not_applied are effect outcomes, not a blanket task-level resume grant.
- Any prepared, dispatching, unknown, applied, or reconciled_applied effect must block a generic retry/resume decision unless a separately reviewed policy defines a safe operation for that exact state.
- A resolution receipt must be matched by effectId; aggregate counts or matching task IDs are not enough.
- The inspection remains read-only and must not consume authorization, mutate a task, acquire a lease, enqueue work, publish to Queue, or invoke a provider.

## Verification

Local tests cover effect-level state reporting, exact resolution/effect linkage, digest binding, and SELECT-only access. No remote D1 migration, Worker deployment, Queue/Cron trigger, or provider call is part of this change.
