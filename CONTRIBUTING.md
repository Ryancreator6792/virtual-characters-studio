# Contributing to Virtual Characters Studio

## Project direction

VCS is an ownership-first international AI ecosystem. Contributions should strengthen the platform's core infrastructure, reliability, security, provider independence, and long-term maintainability before adding isolated surface features.

## Before making a change

1. Identify the affected capability, owning module, data model, and external dependencies.
2. State whether the change is infrastructure, product capability, or launch readiness.
3. Define observable acceptance criteria and failure behavior.
4. Review authorization, tenant isolation, data retention, privacy, cost, and external side effects.
5. Check existing migrations, tests, workflows, and architecture documentation before introducing parallel mechanisms.

## Engineering language

Use English for source code, identifiers, filenames, schemas, APIs, internal contracts, comments, technical documentation, manifests, release notes, and archive records.

Preserve intentional end-user localization, including Persian UI copy, and add or update the relevant localization tests. Do not mix localized user-facing copy into technical contracts or archival records.

## Reliability and side effects

- Treat queue delivery as at-least-once and design consumers for idempotency.
- Persist accepted work and make recovery state explicit.
- Use bounded retries, leases, deduplication, and reconciliation for uncertain outcomes.
- Never blindly repeat a potentially billable or externally visible operation after a timeout.
- Preserve approval gates for publishing, spending, permissions, and other sensitive actions.
- Do not add production credentials, private media, customer data, or live infrastructure exports to the repository.

## Tests and validation

- Add focused tests for changed behavior and relevant failure boundaries.
- Identify the exact GitHub Actions workflow(s) expected to run for the changed paths.
- Workflows may use path filters; a missing workflow run is not evidence that a test passed.
- Report the exact commit SHA and distinguish passed, failed, skipped, and not-triggered checks.
- Do not claim broad test coverage from a single focused test workflow.
- For migrations, include schema validation and safe rollback/recovery considerations. Do not run remote migrations as part of an ordinary code review.

## Pull request expectations

A pull request should include:

- A concise problem statement and scope.
- The architectural reason for the change.
- Security, privacy, tenant-isolation, and cost impact.
- Tests added or run, with exact evidence.
- Operational or migration implications.
- Explicit items that remain unverified.

Keep changes focused. Do not combine unrelated cleanup with security-sensitive or data-model changes.

## Deployment boundaries

A merged pull request is not proof of successful deployment. State separately whether an automatic Cloudflare deployment was observed and whether any remote migration or operational action occurred. Never trigger production deployment, remote database migration, paid provider calls, or external side effects without the required explicit authorization.

## Review and ownership

All changes are subject to project-owner review. Do not merge a pull request or change repository, cloud, access, or billing settings without explicit owner approval.
