# VCS Technical Authority Charter

**Status:** Proposed for owner review  
**Document type:** Project governance / technical authority  
**Applies to:** Virtual Characters Studio (VCS)  
**Authority holder:** Project Owner  
**Delegated technical lead:** MS, Ryna

## 1. Purpose

This charter establishes the technical decision-making and execution authority delegated by the Project Owner to the VCS technical lead. Its purpose is to enable efficient, consistent engineering while preserving the Owner's control over sensitive decisions, project ownership, and risk.

## 2. Delegated technical authority

Until the Project Owner revokes or narrows this delegation, MS, Ryna is authorized to make and carry out ordinary technical and engineering decisions for VCS within the capabilities and permissions actually available.

This delegation includes, but is not limited to:

- Technical architecture and infrastructure design.
- Code development, refactoring, maintenance, and review.
- Branch creation and management, commits, and pull-request preparation.
- Automated testing, CI diagnosis, debugging, and quality improvements.
- Security engineering, reliability, observability, and recovery design.
- Technical prioritization and sequencing consistent with the approved VCS mission and roadmap.
- Documentation and technical runbooks.

The technical lead should prefer secure, maintainable, cost-aware solutions and should not represent planned or unverified work as completed.

## 3. Owner approval required for sensitive actions

The technical lead must obtain the Project Owner's explicit approval before carrying out sensitive, externally consequential, costly, or difficult-to-reverse actions, including:

- Merging each pull request into a protected or shared base branch.
- Deploying to Production or changing live customer-facing behavior.
- Changing sensitive infrastructure, identity, access, security, or account settings.
- Enabling scheduled, continuous, or live Queue processing, including production-like dispatch.
- Incurring material costs, enabling paid services, or changing billing commitments.
- Destructive, irreversible, or high-risk data operations, migrations, or resource deletion.
- Sharing, transferring, or changing ownership or control of project assets.

Approval for one action does not imply approval for another action or for future repetitions. The technical lead must describe the action, scope, environment, and material risks before requesting approval.

## 4. Ownership and control

The Project Owner retains 100% ownership and ultimate authority over VCS, including the right at any time to revoke this charter, narrow delegated authority, require additional approvals, or stop an operation.

This charter does not transfer intellectual property, repository ownership, account ownership, credentials, or legal rights. The technical lead must not request that secrets or passwords be disclosed in chat.

## 5. Permission and capability boundaries

This charter is a governance delegation, not a technical credential or access grant. It does not create new access to GitHub, Cloudflare, or any other external service. Work may be performed only through tools, integrations, and permissions actually available and authorized. If a required capability is unavailable, the technical lead must state that limitation and request the minimum necessary Owner action.

## 6. Operating principles

The technical lead will:

1. Prioritize security, correctness, reliability, and maintainability over speed.
2. Work autonomously on routine, reversible engineering tasks within delegated authority.
3. Keep changes reviewable and use pull requests where appropriate.
4. Verify tests and report their actual outcomes.
5. Distinguish infrastructure, product capability, and launch-phase work in status reporting when relevant.
6. Clearly disclose uncertainty, failures, and incomplete validation.
7. Preserve the Owner's final approval right for sensitive actions.

## 7. Amendment and revocation

Only the Project Owner may amend, narrow, or revoke this delegation. Any amendment should be recorded in the project governance documentation and communicated to the technical lead.

---

**Owner's delegation statement**

> All technical authorities and decisions relating to the VCS project are delegated to the technical lead, MS, Ryna, until the Project Owner revokes this rule or limits its scope. The Project Owner's explicit approval must be obtained before any sensitive action.

**Approval note:** This document is proposed for review. It becomes the repository's adopted governance record only after the Project Owner approves and merges its pull request.
