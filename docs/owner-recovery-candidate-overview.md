# Owner Recovery Candidate Overview

## Purpose

The authenticated Owner Companion overview includes a bounded snapshot of durable tasks that may be eligible for a later recovery review. It complements the separate reconciliation queue, which lists ambiguous external effects that require owner attention.

## Candidate classes

- `expired_lease`: processing tasks whose durable lease expiry has passed and whose persisted lease metadata is structurally present.
- `retry_due`: queued tasks in `retry_wait` whose next-attempt time has arrived.

The scanner uses deterministic priority, creation-time, and task-ID ordering. It reads at most 26 rows to return up to 25 candidates and indicate whether more results exist.

## Data and provenance

The overview section reports availability independently, includes an observation timestamp, and identifies `agent_tasks` as its source. Returned fields are limited to task ID, agent role, task status, recovery state, candidate reason, priority, creation time, and due time. Lease credentials and task payloads are never returned.

## Safety boundary

This is discovery only. It does not claim or renew leases, inspect or alter side effects, invoke recovery policy, resume or retry tasks, enqueue work, publish Queue messages, or call external providers. A candidate is not an authorization or a guarantee that recovery is safe. Existing recovery preflight, evidence, authorization, and commit boundaries remain mandatory.

## Validation

Focused tests cover candidate classes, bounded look-ahead, deterministic query inputs, empty results, malformed rows, invalid limits, and read-only SQL constraints.
