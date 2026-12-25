# GitHub Actions Security Baseline

## Enforced controls

The repository-wide policy test under `tests/github-actions-security-policy.test.mjs` checks every workflow in `.github/workflows/` for the following baseline:

- An explicit top-level `permissions` block.
- `contents: read` as the required repository permission.
- No GitHub token permission set to `write`.
- No `pull_request_target` trigger.

The dedicated `VCS GitHub Actions Security Policy` workflow runs this audit when workflow definitions, the policy implementation, or Dependabot configuration changes.

## Dependency update management

Dependabot checks GitHub Actions dependencies weekly and opens update pull requests. Updates must pass the repository's CI checks and be reviewed before merge.

## Supply-chain hardening status

Existing workflows currently use version tags for several third-party actions, including checkout, setup-node, CodeQL, and artifact upload. Version tags are mutable references and are not equivalent to immutable full-SHA pins.

This PR introduces automated update management and least-privilege regression checks; it does not claim that all third-party actions have been pinned to immutable commit SHAs. Full-SHA pinning remains a separate migration task and must preserve each action's existing major-version behavior and compatibility. Do not bulk-rewrite action references without validating the resolved commit, action inputs, runtime compatibility, and resulting CI runs.

## Operational boundaries

The policy workflow is read-only with respect to repository contents. It does not access Cloudflare credentials, deploy Workers, execute D1 migrations, invoke Queue consumers, or call paid model providers.

A passing policy audit is not a substitute for reviewing GitHub repository settings, environment protection rules, secret scope, or individual workflow behavior.
