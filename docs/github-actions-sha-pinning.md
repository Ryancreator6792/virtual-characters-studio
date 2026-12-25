# Repository-Wide GitHub Actions SHA Pinning

## Scope

All external GitHub Actions referenced by workflow YAML files under `.github/workflows/` are pinned to immutable 40-character commit SHAs. Local reusable workflows and Docker action references are handled separately by the policy checker and are not treated as mutable GitHub Action tags.

## Verified upstream release references

| Action | Release | Immutable commit SHA | Upstream signature |
| --- | --- | --- | --- |
| actions/checkout | v7.0.1 | 3d3c42e5aac5ba805825da76410c181273ba90b1 | Verified |
| actions/setup-node | v7.2.0 | 8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce | Verified |
| actions/upload-artifact | v7.0.2 | cf430e030ddbb5b0abf93d22962f4752f3646cd9 | Verified |
| github/codeql-action | v3 | 107d1bed955603d0450c957e04541fd3660ec063 | Verified |

The three v7 release references were resolved from the exact upstream version tags. Their corresponding upstream commit verification metadata reported valid signatures at review time. The CodeQL action remains on the previously reviewed v3 commit. Version comments are informational; the 40-character SHA is the actual immutable reference.

## Enforcement

- `scripts/github-actions-sha-pinning-policy.mjs` discovers every `.yml` and `.yaml` workflow file in `.github/workflows/`.
- The audit rejects any external `uses:` reference that is not a full 40-character hexadecimal commit SHA.
- Regression tests verify mutable-tag rejection, local/Docker reference handling, discovery of newly added workflows, and the repository-wide audit.
- The security-policy workflow runs the SHA pin tests and audit on pull requests and pushes affecting workflow/security-policy files.

## Compatibility and validation

This migration adopts the upstream v7 releases represented by the verified tags above. It does not change the Node.js version installed for project tests; workflows continue to request Node.js 22 where they did previously. GitHub Actions CI is required to validate the updated workflow execution paths before merge.

## Security boundary

This change modifies GitHub workflow source and policy tests only. It does not deploy Cloudflare Workers, migrate remote D1, activate Queue/Cron processing, invoke paid AI providers, or publish external content.
