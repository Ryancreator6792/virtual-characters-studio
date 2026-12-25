# Validation and CI Evidence Map

## Purpose

VCS uses focused GitHub Actions workflows, many of which are filtered by changed paths. This document explains how to interpret their evidence without overstating coverage.

## Workflow inventory

The repository currently contains specialized workflows for areas including:

- Durable Queue consumer and Inbox behavior.
- Durable task execution, recovery, leases, idempotency, and outbox dispatch.
- Agent task allocation and dashboard localization.
- Owner Companion contracts and authorization.
- Budget reservation, settlement, and concurrency.
- Image adapters, subtitle generation, and visual execution planning.
- Non-production schema and remote validation procedures.
- Signed-tag Git bundle archive generation.

The workflow files under `.github/workflows/` are the authoritative source for exact path filters, test commands, permissions, and triggers. This inventory is a navigation aid, not a claim that every workflow runs for every pull request.

## How to validate a pull request

1. Record the exact head commit SHA.
2. Inspect the changed file paths.
3. Identify workflows whose `pull_request` path filters include those paths.
4. Inspect the check runs and workflow runs attached to that exact SHA.
5. Confirm the relevant test commands actually ran and passed.
6. If no matching workflow was triggered, report the check as **not run / no evidence**, not as passed.
7. Review post-merge workflows separately on the merge commit SHA.
8. Verify Cloudflare deployment independently; CI success and Git merge status do not establish deployment success.

## Evidence vocabulary

- **Passed:** the relevant check completed successfully on the exact commit.
- **Failed:** the relevant check completed with a failure.
- **Pending:** the check exists but has not completed.
- **Skipped:** GitHub explicitly reports the check as skipped.
- **Not run / no evidence:** no matching check or workflow run is available for the commit.
- **Not applicable:** the change does not affect the capability covered by that check, with the reason documented.

## Safety boundaries

A workflow that targets a non-production environment must not be described as production validation. A local D1/SQLite integration test must not be described as a live Cloudflare Queue test. A GitHub Actions artifact must not be described as an independently restored archive until a separate restore drill has succeeded.

Remote migrations, production deployments, paid provider calls, and other externally visible actions remain separately controlled operations.
