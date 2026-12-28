# Owner Manual-Resume Dispatch Overview

## Purpose

The authenticated Owner Companion overview includes a bounded, read-only view of dispatch outbox rows created by owner manual-resume commits. This closes the observability gap between an atomic manual-resume commit and the separate outbox relay that publishes Queue work.

## Data contract

- Total manual-resume dispatch records and counts by pending, delivering, delivered, and dead-letter state.
- A bounded recent sample with task ID, task type, agent role, task/recovery status, attempt count, and outbox availability/creation/delivery timestamps.
- Observation timestamp and explicit source provenance.

The read model joins only lifecycle events of type owner_manual_resume_committed to their corresponding agent_task_dispatch outbox rows. It does not infer dispatch status from the task queued state.

## Privacy and safety

The query never selects or returns event IDs, authorization IDs, correlation IDs, payloads, deduplication keys, lease tokens, fingerprints, or provider data. The report is independently statused in the overview; unavailable data is not represented as an empty queue.

This is an observation only. It does not claim or renew outbox leases, publish Queue messages, retry deliveries, mutate task state, invoke an executor, call providers, or change budgets. Outbox publication remains the responsibility of the existing dispatcher.

## Validation

Focused tests cover all delivery states, aggregate counts, bounded look-ahead, empty history, malformed rows, unavailable queries, privacy minimization, and read-only SQL selection.
