# Signed Tag, Git Bundle, and Release Procedure

## Purpose

Create a human-verifiable archive checkpoint, preserve the repository's Git history, and produce a SHA-256 integrity manifest. This procedure is intentionally separate from Worker deployment, D1 migration, Cloudflare export, and production operations.

## Archive tag convention

Use an annotated, cryptographically signed tag with this exact format:

`vcs-archive-YYYY-MM-DD`

The tag must point to the reviewed archive commit on `main`. Do not move or reuse an existing archive tag. If a correction is needed, create a new dated archive checkpoint and document the superseded checkpoint.

## Create and verify the signed tag

Perform this step on the owner's trusted workstation after the archive PR has merged and the target commit has been independently checked:

```bash
git fetch origin --tags
git checkout --detach <REVIEWED_ARCHIVE_COMMIT_SHA>
git status --short
git tag -s vcs-archive-YYYY-MM-DD <REVIEWED_ARCHIVE_COMMIT_SHA> -m "VCS signed source archive YYYY-MM-DD"
git verify-tag vcs-archive-YYYY-MM-DD
git show --show-signature --no-patch vcs-archive-YYYY-MM-DD
git push origin refs/tags/vcs-archive-YYYY-MM-DD
```

Replace the date and commit placeholder with the actual approved values. Confirm the signing key fingerprint against the owner's independently maintained trusted-key record before pushing. Never store a private signing key in the repository, GitHub Actions secrets, or the archive artifact.

The archive workflow rejects lightweight tags and verifies that the annotated tag resolves to a commit. It does not independently establish trust in the signing key. Cryptographic signature verification and signer-fingerprint validation remain mandatory on the trusted workstation and by each recipient using the owner's published/independently communicated public key fingerprint.

## Automated Git bundle generation

Pushing a matching annotated tag triggers:

`.github/workflows/vcs-signed-tag-git-bundle-archive.yml`

The workflow:
1. Clones the public repository as a mirror, including available branches and tags.
2. Resolves the annotated archive tag to its exact commit.
3. Creates a Git bundle containing all refs present in that mirror.
4. Runs `git bundle verify` and records the bundle heads.
5. Writes a receipt with the tag, snapshot commit, workflow run ID, UTC timestamp, and bundle byte size.
6. Creates SHA-256 checksums and verifies them before uploading the artifact.

The workflow is read-only with `contents: read`. It does not create a GitHub Release, change repository refs, deploy a Worker, access Cloudflare, or migrate any database.

The workflow artifact is retained by GitHub Actions for 90 days. Download it promptly after a successful run and preserve copies in at least two separately controlled locations, including one offline or immutable location. GitHub Actions artifact retention is not a long-term archive strategy.

## Verify the bundle independently

On a trusted workstation, after downloading and extracting the artifact:

```bash
sha256sum --check SHA256SUMS.txt
git clone --mirror VCS-ARCHIVE-REPOSITORY.git vcs-verify.git
git -C vcs-verify.git bundle verify /absolute/path/to/VCS-vcs-archive-YYYY-MM-DD.bundle
git -C vcs-verify.git bundle list-heads /absolute/path/to/VCS-vcs-archive-YYYY-MM-DD.bundle
```

For an isolated restore test:

```bash
git clone /absolute/path/to/VCS-vcs-archive-YYYY-MM-DD.bundle vcs-restored
git -C vcs-restored fsck --full
git -C vcs-restored show --no-patch --format=fuller <REVIEWED_ARCHIVE_COMMIT_SHA>
```

Verify that the signed tag points to the reviewed commit and that the bundle contains that commit. Record the verifier, workstation, UTC timestamp, SHA-256 results, bundle size, and restore-test result in an external archive receipt.

## Create the GitHub Release

Only after the tag signature, workflow run, artifact checksums, and independent restore test have passed:

1. Open the repository's Releases page.
2. Create a release from the exact signed `vcs-archive-YYYY-MM-DD` tag.
3. Use a concise English title such as `VCS Source Archive YYYY-MM-DD`.
4. Attach the verified Git bundle, `SHA256SUMS.txt`, `ARCHIVE-RECEIPT.txt`, `BUNDLE-VERIFY.txt`, `BUNDLE-HEADS.txt`, and `SNAPSHOT-COMMIT.txt`.
5. Include the snapshot commit SHA, signing-key fingerprint, verification date, and archive limitations in the release notes.
6. Keep the release notes factual; do not label the project commercially transferable, independently audited, or production-restorable unless the corresponding diligence and restore work has actually passed.

Do not mark the release as a GitHub "latest" release if a newer archive checkpoint exists. Preserve the exact release URL and asset digests in the external archive register.

## Retention and integrity controls

- Preserve the signed tag, public key/fingerprint record, Git bundle, checksums, receipt, verification logs, and release metadata together.
- Store at least two independently controlled copies; keep one offline or immutable.
- Recalculate SHA-256 after every transfer and before every restore.
- Never overwrite a prior archive checkpoint or replace its checksum file.
- Keep credentials, private signing keys, Cloudflare secrets, D1 contents, R2 private objects, customer records, payment data, and private media out of this source archive.
- A Git bundle preserves Git objects and refs, not external services or live platform state.

## Current status

This document and the workflow define the process. They do not themselves create a signed tag, Git bundle, checksum receipt, or GitHub Release. Those outputs become real only after an owner-signed tag is pushed, the workflow succeeds, and independent verification is recorded.
