# Commercial and Partner Transfer Readiness Checklist

**Snapshot:** `9da1f93622f4d9447c366e8ebe361595161f071a`  
**Status:** Open checklist. No item is marked complete unless independently evidenced.

## A. Source and reproducibility

- [ ] Add a complete project README: purpose, architecture, prerequisites, setup, local development, tests, deployment boundaries, and support ownership.
- [ ] Establish a supported runtime/toolchain matrix and pin versions.
- [ ] Add the appropriate dependency manifest and lockfile after auditing actual workflows; do not guess dependencies.
- [ ] Reproduce all required CI workflows from a clean environment and retain run IDs/logs.
- [ ] Generate an SBOM (CycloneDX or SPDX) and scan direct/transitive dependencies.
- [ ] Verify all migrations in sequence against a clean isolated database; separately document known production schema drift.
- [ ] Create a signed, immutable archive tag/release only after the archive PR is reviewed and merged.
- [ ] Perform a restore drill from both a source archive and a full Git bundle.

## B. Intellectual property and licensing

- [ ] Obtain qualified legal review of ownership and chain of title for all code, designs, documentation, data, and media.
- [ ] Review all contributors, commit authorship, contractor agreements, assignments, and third-party contributions.
- [ ] Select and review a repository license policy. No `LICENSE` file was present at this snapshot; public visibility is not itself a license grant.
- [ ] Inventory third-party and open-source components, model terms, datasets, fonts, media, and generated assets.
- [ ] Document creator/customer ownership, platform license, sublicensing, and marketplace rights separately.
- [ ] Prepare a partner-facing disclosure schedule that excludes trade secrets and credentials unless specifically approved and legally required.
- [ ] Do not claim exclusivity, clean title, or transferability until evidence and counsel review support it.

## C. Security and privacy

- [ ] Perform secret scanning and history scanning across all reachable Git refs, not only the latest tree.
- [ ] Rotate any credential found exposed; do not copy credentials into the archive.
- [ ] Complete threat modeling, dependency/vulnerability scanning, static analysis, and access-control review.
- [ ] Inventory personal data, customer data, retention, deletion, residency, and cross-border transfer obligations.
- [ ] Document tenant isolation, encryption, key management, audit retention, incident response, and vulnerability disclosure.
- [ ] Verify that public repository contents are intended for public disclosure.

## D. Cloud and data estate

- [ ] Inventory Workers, routes, D1 databases, migrations, R2 buckets, Queues, Cron triggers, Durable Objects, bindings, and environment settings.
- [ ] Capture resource IDs and configuration metadata only in an access-controlled inventory; never include secret values.
- [ ] Export D1 data through approved encrypted backups and verify restore integrity for each environment.
- [ ] Inventory R2 objects, versions, checksums, retention, and access policies; verify restore of representative assets.
- [ ] Document Cloudflare deployment history and prove the deployed Worker version separately from Git merge history.
- [ ] Record environment separation, feature flags, provider activation state, budgets, and approval gates.
- [ ] Define RPO/RTO and complete disaster-recovery exercises.

## E. Product and operations

- [ ] Distinguish implemented, tested, non-production-proven, production-verified, planned, and disabled capabilities.
- [ ] Document current service dependencies, known limitations, open risks, and operational ownership.
- [ ] Complete runbooks for incidents, backups, restore, queue/DLQ operations, reconciliation, and rollback.
- [ ] Document observability, alerting, SLOs, capacity assumptions, and cost controls.
- [ ] Record commercial readiness separately from technical archive completeness.

## F. Transaction / partner package

- [ ] Create a sanitized executive overview and technical architecture pack.
- [ ] Create a data room with role-based access, expiring links, access logs, and document watermarking where appropriate.
- [ ] Prepare a versioned disclosure register and Q&A log.
- [ ] Obtain legal review of NDA, evaluation license, partnership agreement, IP ownership, confidentiality, liability, and exit/termination provisions.
- [ ] Provide only a sanitized evaluation copy before due diligence access is approved.
- [ ] Keep the owner-controlled canonical repository and production credentials outside the partner's control.

## Snapshot-specific gaps found

- Root `package.json`: absent.
- Root `LICENSE`: absent.
- Root `SECURITY.md`: absent.
- Root `CONTRIBUTING.md`: absent.
- Root `README.md`: one-line project description only.
- GitHub Actions artifacts: zero returned by the artifact listing at capture time.
- Live Cloudflare state, D1 contents, R2 objects, secrets, and deployment state: not included or verified by this source archive.
