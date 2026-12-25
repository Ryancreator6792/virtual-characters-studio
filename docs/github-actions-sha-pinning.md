# Critical GitHub Actions SHA Pinning

## Scope

This phase pins external actions in the three security-sensitive workflows below. It is an initial controlled migration, not a repository-wide completion claim.

- CodeQL analysis
- GitHub Actions security policy
- Signed Git bundle archive

## Verified upstream commit references

| Action | Commit SHA | Upstream signature |
| --- | --- | --- |
| actions/checkout | 11d5960a326750d5838078e36cf38b85af677262 | Verified |
| actions/setup-node | 49933ea5288caeca8642d1e84afbd3f7d6820020 | Verified |
| github/codeql-action | 107d1bed955603d0450c957e04541fd3660ec063 | Verified |
| actions/upload-artifact | ea165f8d65b6e75b540449e92b4886f43607fa02 | Verified |

The commit references were resolved from the corresponding official upstream repositories and their GitHub commit verification metadata reported valid signatures at review time. Version comments are informational only; the 40-character SHA is the immutable reference.

## Validation

The SHA pin policy test and audit cover only the three workflows listed above. The remaining workflow files still require inventory, upstream compatibility review, and migration in subsequent changes.

## Security boundary

This change modifies GitHub workflow source only. It does not invoke Cloudflare deployment, remote D1 migration, Queue dispatch, or paid provider operations.
