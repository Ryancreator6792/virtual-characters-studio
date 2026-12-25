# VCS Archive Phase 2 — Reproducible Git Bundle

**Phase:** Archive Phase 2  
**Status:** Automation and owner procedure proposed; no signed tag, bundle artifact, checksum receipt, or GitHub Release has been created yet.  
**Base archive snapshot:** PR #291 snapshot commit `9da1f93622f4d9447c366e8ebe361595161f071a`  
**Current source baseline:** PR #291 merge commit `a869f0b13779f81942213fe86aad2e924da68152`

## Deliverables in this change

- `.github/workflows/vcs-signed-tag-git-bundle-archive.yml`: read-only workflow triggered only by a correctly formatted annotated archive tag.
- [SIGNED-TAG-AND-RELEASE-PROCEDURE.md](./SIGNED-TAG-AND-RELEASE-PROCEDURE.md): owner-side signing, verification, bundle, retention, and release runbook.

## Security boundaries

- The workflow has `contents: read` permission only.
- It does not create or move tags, publish a release, deploy Cloudflare Workers, access Cloudflare credentials, migrate D1, or export R2/database/customer data.
- The workflow checks that the tag is annotated and resolves to a commit. The owner must cryptographically sign the tag locally and verify the signature and key fingerprint independently.
- The GitHub Actions artifact retention is 90 days; long-term retention requires separately controlled offline/immutable copies.
- A Git bundle preserves Git history and refs available to the mirror clone; it does not preserve live Cloudflare state or external data.

## Acceptance criteria

1. Workflow syntax and policy review pass.
2. An owner-signed annotated tag points to the reviewed archive commit.
3. Tag signature and signer fingerprint are verified independently.
4. The tag-triggered workflow succeeds and uploads the Git bundle, SHA-256 file, receipt, verification log, refs list, and snapshot commit record.
5. An independent workstation validates all checksums, runs `git bundle verify`, and completes an isolated restore plus `git fsck --full`.
6. A GitHub Release is created manually only after all prior checks pass.
7. Archive copies and evidence are stored in at least two independently controlled locations, including one offline or immutable copy.

## Next action after merge

The owner creates and pushes the signed archive tag from a trusted workstation using the exact reviewed commit SHA. That tag triggers the workflow. Do not create a tag or publish a release until the final commit SHA and signature identity have been checked.
