# Archive Audit Notes

**Pinned source commit:** `9da1f93622f4d9447c366e8ebe361595161f071a`  
**Repository:** [Ryancreator6792/virtual-characters-studio](https://github.com/Ryancreator6792/virtual-characters-studio)

## Verified facts

- GitHub repository metadata reports the repository is public, not archived, and uses `main` as its default branch.
- The pinned commit is the merge commit for PR #290 and GitHub reports its commit signature as verified.
- The recursive Git tree contains 547 tracked files across 20 directories, with 3,571,012 bytes of tracked blob content.
- The closed pull-request listing returned 284 merged PRs and one closed, unmerged PR (#114) through PR #290.
- The root contains no `package.json`, `LICENSE`, `SECURITY.md`, or `CONTRIBUTING.md`.
- The root `README.md` contains only a one-line project description.
- The GitHub Actions artifact listing returned zero artifacts during archive preparation.

## Documentation and configuration observations

1. `docs/architecture.md` says “GitHub private repository” in its infrastructure list. The actual repository metadata reports `visibility=public`. The repository is intentionally public; this mismatch should be corrected in documentation through a reviewed change. This archive does not change repository visibility.
2. `wrangler.jsonc` contains a D1 database identifier and an R2 bucket name. These are infrastructure identifiers, not secret values. Because the repository is public, include them in a security exposure review; never add tokens or secret values to this archive.
3. The absence of a root package manifest means the exact supported install/build/test workflow cannot be inferred safely from the source tree alone. Inspect and document the existing CI workflow commands before claiming reproducibility.
4. No artifact ZIPs were returned by the Actions artifact listing. The source snapshot and Git history therefore need to be exported independently; do not assume CI artifacts are available as backups.

## Evidence classification

- **Source-control fact:** pinned commit, Git tree inventory, PR metadata, tracked files.
- **Repository metadata fact:** public visibility, default branch, archive state.
- **Not proven by this audit:** Cloudflare deployment status, live Worker configuration, production D1 contents, R2 object inventory, Queue state, secrets, customer data, restore capability, commercial/legal title, or production readiness.

## Required follow-up

Resolve the documentation visibility mismatch, establish a reproducible build/test environment, complete license and chain-of-title review, and create independently verified encrypted backups for operational data and assets. Keep all sensitive exports outside the public Git repository.
