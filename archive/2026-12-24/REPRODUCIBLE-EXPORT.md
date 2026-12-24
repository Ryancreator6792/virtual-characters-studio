# Reproducible Export and Restore Procedure

## 1. Export a source-only snapshot

Use the immutable commit SHA in `SNAPSHOT-MANIFEST.json`, not the moving `main` branch.

GitHub-generated source archives:
- ZIP: `https://github.com/Ryancreator6792/virtual-characters-studio/archive/9da1f93622f4d9447c366e8ebe361595161f071a.zip`
- TAR.GZ: `https://github.com/Ryancreator6792/virtual-characters-studio/archive/9da1f93622f4d9447c366e8ebe361595161f071a.tar.gz`

After download, calculate SHA-256 locally and record the digest, file size, download timestamp, and source URL in the external archive receipt. The GitHub source archive itself is not a complete Git-history backup.

## 2. Preserve the complete Git history

Run from a trusted workstation with Git installed:

```bash
git clone --mirror https://github.com/Ryancreator6792/virtual-characters-studio.git vcs.git
cd vcs.git
git bundle create ../VCS-ARCHIVE-2026-12-24.bundle --all
git bundle verify ../VCS-ARCHIVE-2026-12-24.bundle
git bundle list-heads ../VCS-ARCHIVE-2026-12-24.bundle
```

For a pinned working tree:

```bash
git clone https://github.com/Ryancreator6792/virtual-characters-studio.git vcs-restore
cd vcs-restore
git checkout --detach 9da1f93622f4d9447c366e8ebe361595161f071a
git status --short
git rev-parse HEAD
```

The final `rev-parse` must equal the snapshot SHA above. Preserve the bundle and source archive in at least two access-controlled locations. Keep one copy offline or immutable.

## 3. Verify integrity

For every downloaded file, record:
- SHA-256 digest.
- Exact byte size.
- Retrieval timestamp in UTC.
- Source URL and pinned commit.
- Operator and verification result.

For a Git bundle, `git bundle verify` must pass. For a restored checkout, compare `git rev-parse HEAD` to the pinned commit and confirm `git status --short` is empty immediately after checkout.

## 4. Rebuild and test

The snapshot contains source, tests, migrations, scripts, and GitHub Actions workflow definitions. However, the repository root had no `package.json` at capture time. Therefore this archive does not invent a generic install/test command or claim a clean-room build has been reproduced.

Before certifying a reproducible build:
1. Identify the actual runtime/toolchain and dependency installation mechanism used by each workflow.
2. Pin supported Node.js, Wrangler, and other tool versions.
3. Provide a reviewed dependency manifest and lockfile where applicable.
4. Reproduce the relevant CI workflows from a clean environment.
5. Record exact commands, versions, workflow run IDs, logs, and exit codes.
6. Document which tests are local-only, mocked, isolated-D1, remote-nonproduction, or production read-only.

Never run production migrations, deploy Workers, enable providers, or execute paid/external actions as part of an archive restore drill without separate explicit approval.

## 5. Restore boundaries

A source restore does not restore the running ecosystem. These are separate recovery domains:
- D1 schemas and data (each database separately; include schema/version inventory and encrypted backups).
- R2 buckets and object versions/metadata.
- Cloudflare Worker configuration, routes, bindings, and deployment versions.
- Queue resources, consumers, retry/DLQ configuration, and scheduled triggers.
- Secrets and environment variables (re-provision through an approved secret manager; never put values in the archive).
- GitHub repository settings, branch protections/rulesets, Actions environments, and secrets.
- External provider accounts, OAuth grants, billing, and customer data.

Restore each domain only through an approved, least-privilege, auditable runbook. Validate with non-production drills before any production cutover.
