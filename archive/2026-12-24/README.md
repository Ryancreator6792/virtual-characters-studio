# VCS Project Archive — 2026-12-24

**Archive ID:** `VCS-ARCHIVE-2026-12-24`  
**Snapshot commit:** `9da1f93622f4d9447c366e8ebe361595161f071a`  
**Repository:** [Ryancreator6792/virtual-characters-studio](https://github.com/Ryancreator6792/virtual-characters-studio)  
**Archive status:** Initial source-control archive documentation; transfer-ready package is **not yet certified**.

## Purpose

Preserve a pinned, auditable version of the Virtual Characters Studio (VCS) source repository for long-term continuity, technical diligence, partner evaluation, and future controlled transfer. This archive does not transfer ownership, grant a license, disclose credentials, or certify production readiness.

## Immutable source reference

- Commit: [`9da1f93622f4d9447c366e8ebe361595161f071a`](https://github.com/Ryancreator6792/virtual-characters-studio/commit/9da1f93622f4d9447c366e8ebe361595161f071a)
- ZIP source snapshot: [GitHub-generated ZIP](https://github.com/Ryancreator6792/virtual-characters-studio/archive/9da1f93622f4d9447c366e8ebe361595161f071a.zip)
- TAR.GZ source snapshot: [GitHub-generated TAR.GZ](https://github.com/Ryancreator6792/virtual-characters-studio/archive/9da1f93622f4d9447c366e8ebe361595161f071a.tar.gz)
- Default branch at capture: `main`
- Repository visibility at capture: `public`
- Commit signature reported by GitHub: verified

GitHub-generated ZIP/TAR files preserve the tree at this commit, **not the full Git history**. See [REPRODUCIBLE-EXPORT.md](./REPRODUCIBLE-EXPORT.md) for the history-preserving export procedure.

## Snapshot inventory

- 547 tracked files across 20 tracked directories.
- 3,571,012 bytes of tracked blob content (GitHub tree metadata; not a compressed archive size).
- 17 root SQL migration files, plus migration subdirectories.
- 57 files in `docs/`.
- 284 merged pull requests were returned by the closed-PR API listing through PR #290.
- PR #114 was closed without merge.
- GitHub Actions artifact listing returned 0 artifacts at capture time.

The machine-readable details are in [SNAPSHOT-MANIFEST.json](./SNAPSHOT-MANIFEST.json) and the pull-request record is in [PULL-REQUEST-LEDGER.json](./PULL-REQUEST-LEDGER.json).

## Included in this source snapshot

- Application source under `src/`.
- Tests under `tests/`.
- SQL migrations under `migrations/`.
- Operational scripts under `scripts/`.
- Architecture, governance, recovery, and product roadmap documents under `docs/`.
- GitHub Actions workflow definitions under `.github/workflows/`.
- Wrangler configuration files present at the pinned commit.

## Explicitly excluded

This repository snapshot does **not** contain or authorize export of live Cloudflare state, D1 database contents, R2 private assets, GitHub/Cloudflare secrets, API tokens, OAuth credentials, provider keys, customer records, payment data, or private generated media. Those require separately approved, access-controlled, encrypted exports and their own integrity manifests.

## Transfer-readiness status

This archive is a reproducible source reference and documentation baseline, **not yet a complete commercial handover package**. The snapshot audit found no root `package.json`, `LICENSE`, `SECURITY.md`, or `CONTRIBUTING.md`; the root README is only a one-line description; and no GitHub Actions artifacts were available. These are recorded as gaps, not silently filled with assumptions.

Before partner, investor, or acquisition diligence, complete the checklist in [TRANSFER-READINESS.md](./TRANSFER-READINESS.md), including build/test reproducibility, software bill of materials, license and chain-of-title review, security review, data export/restore drills, and deployment evidence.

## Related technical source documents

- [System architecture](../../docs/architecture.md)
- [Strategic product roadmap](../../docs/strategic-product-roadmap.md)
- [Ecosystem infrastructure foundations](../../docs/ecosystem-infrastructure-foundations.md)
- [Durable job recovery implementation plan](../../docs/durable-job-recovery-implementation-plan.md)
- [Owner Companion architecture](../../docs/vcs-ai-companion-architecture.md)
- [Technical authority charter](../../docs/governance/vcs-technical-authority-charter.md)

## Integrity rule

Never replace this snapshot's commit SHA with a moving branch name. A new archive must receive a new archive ID, commit SHA, manifest, pull-request ledger, and independent integrity verification.
