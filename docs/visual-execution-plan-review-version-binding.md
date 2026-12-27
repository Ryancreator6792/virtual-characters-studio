# Visual Execution Plan Review Version Binding

## Purpose

Bind every new owner review decision to the exact serialized execution-plan snapshot that was reviewed. A decision for one snapshot must never be represented as approval of a later, changed snapshot.

## Fingerprint contract

- Compute SHA-256 over the exact UTF-8 bytes stored in agent_tasks.output_data.
- Persist the lowercase 64-character hexadecimal fingerprint with the append-only review record.
- On review-history reads, compare each record fingerprint with the current task output fingerprint and expose matchesCurrentPlan.
- On plan-list reads, expose an approval or rejection as current only when its fingerprint matches the current output. A legacy review with no fingerprint is stale, not a current approval.
- Do not rewrite or backfill historical decisions: their reviewed content cannot be proven retrospectively.

## Safety boundary

A matching owner review remains a review record only. It does not enable task execution, image generation, external AI calls, paid generation, or publishing. Any future generation path must independently validate current version binding and separate owner authorization.

## Migration

Migration 0012 adds a nullable fingerprint for compatibility with historical rows and indexes task/version lookup. Existing rows remain unbound and therefore stale by design.
