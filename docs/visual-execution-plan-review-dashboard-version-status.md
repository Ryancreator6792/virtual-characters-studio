# Visual Review Dashboard Version Status

## Purpose

Make stale owner review decisions visually distinguishable from decisions that apply to the currently displayed visual execution plan.

## Display contract

- A review is current only when the review API explicitly returns `matchesCurrentPlan: true`.
- Missing, false, or otherwise non-true values are rendered as stale. The dashboard fails closed rather than visually presenting an unverified review as current.
- Stale decisions retain their historical decision and note, but receive a warning marker and warning styling.
- The dashboard does not rewrite, delete, or backfill historical review records.

## Safety boundary

A current approval remains an audit/review record only. It does not authorize task execution, image generation, external AI calls, paid generation, or publishing. Separate authorization and rollout gates remain mandatory.

## Validation

Dashboard tests verify that the client rendering treats only an explicit current-version match as current and exposes a stale marker for all other review states.
