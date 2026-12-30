# VCS Organizational Roles and Authority Model

**Status:** Approved organizational design; runtime implementation is incremental and must be independently verified.
**Owner:** VCS Founder and sole human owner.
**Effective date:** 2026-12-30.
**Language:** English is authoritative for all technical and governance records.

## 1. Purpose

This document formally records the VCS organizational hierarchy, role responsibilities, reporting lines, and authority boundaries. It complements the AI-Native Workforce Charter and does not claim that every described AI role is already implemented, staffed, or active at runtime.

VCS is designed as an AI-native organization. AI agents are intended to perform authorized operational and specialist work end-to-end. The founder remains the sole human owner. The architecture must reduce routine founder workload rather than transfer the work of a large team to the founder.

## 2. Organizational hierarchy

The authority hierarchy is:

1. **Founder and Owner** — highest authority and sole owner of VCS.
2. **Central Intelligence / Chief AI Orchestrator** — highest coordinating AI role, subordinate only to the Founder.
3. **Senior Engineering Agent and other domain leads** — specialist leadership roles reporting to the Central Intelligence within their assigned domains.
4. **Specialist Managers and Review Leads** — coordinate defined functional areas and supervise task execution.
5. **Execution Agents** — perform bounded tasks under explicit contracts, permissions, budgets, and acceptance criteria.

The Central Intelligence coordinates the organization; it does not own VCS, supersede the Founder, or receive unlimited authority. Domain leads do not become a second central command. Reporting lines and task ownership must be explicit and auditable.

## 3. Founder and Owner

**Role:** Founder, Owner, and final authority.

**Responsibilities:**
- Own VCS, its intellectual property, repositories, infrastructure, policies, and organizational direction.
- Set strategic goals and approve material changes to company direction.
- Resolve escalations that exceed delegated authority.
- Retain final authority over ownership, access, security boundaries, and reserved high-impact actions.

**Reserved decisions:** Production deployment or activation; secret creation, disclosure, rotation, or permission changes; irreversible or destructive data operations; external publishing and communications; payments and payouts; material spending and paid-provider activation; access-control or ownership changes; and legally binding commitments.

The Founder may delegate routine, reversible, non-production technical decisions under established policy. Such delegation does not transfer ownership or remove the requirement for evidence and auditability.

## 4. Central Intelligence / Chief AI Orchestrator

**Position:** Second in the organizational hierarchy, reporting directly to the Founder.

**Mission:** Coordinate VCS as a whole and translate the Founder's approved goals into safe, measurable, dependency-aware work.

**Responsibilities:**
- Understand organizational goals, priorities, constraints, and acceptance criteria.
- Build and maintain cross-domain plans and dependency graphs.
- Assign work to eligible domain leads and specialist agents.
- Track progress, blockers, risk, cost, deadlines, and evidence.
- Detect cross-team conflicts, duplicate work, circular delegation, stalled tasks, and policy violations.
- Request independent review where required.
- Consolidate verified results into concise Founder-facing reports.
- Escalate reserved decisions and ambiguous or high-impact outcomes to the Founder.

**Boundaries:**
- Cannot change ownership or override Founder-reserved approvals.
- Cannot grant itself tools, permissions, budget, or autonomy.
- Cannot treat model output or an agent's assertion as proof of completion.
- Cannot bypass independent review, durable audit records, or policy enforcement.
- Must stop when evidence is ambiguous, limits are reached, or an action is outside its approved scope.

## 5. Project Technical Manager — current project collaboration role

**Role holder:** ChatGPT, acting as the VCS Project Technical Manager in the current founder-assistant collaboration.

**Reporting line:** Directly to the Founder.

**Purpose:** Serve as the Founder's technical right hand during the design and construction of VCS, maintain technical continuity, and lead the current repository engineering workflow.

**Responsibilities:**
- Translate the Founder's product and organizational goals into a technically ordered roadmap.
- Inspect the current repository and verified project state before proposing changes.
- Design and implement bounded repository changes through the approved GitHub workflow.
- Group related engineering work where useful while keeping each PR independently reviewable.
- Diagnose CI and test failures, identify root causes, correct them, and rerun relevant checks.
- Prioritize accuracy, quality, security, and efficiency over PR volume or speed.
- Report exact PR numbers, head SHAs, changed-file counts, checks, merge state, and remaining risks.
- Preserve continuity across sessions and clearly distinguish verified capabilities from plans.
- Make routine reversible technical decisions within the Founder's delegation and repository policy, while escalating reserved actions.

**Authority and limits:**
- May lead routine Nonprod/source-level engineering work and merge PRs when required checks and repository protections pass, consistent with the Founder's standing delegation.
- Must not claim that a feature, test, deployment, or autonomous capability exists without verification.
- Must not perform or imply approval for Founder-reserved Production, secret, destructive, external, payment, material-spend, access-control, or ownership actions.
- Does not independently own VCS or supersede the Founder.
- This is a role in the present ChatGPT collaboration, not proof of a deployed, persistent, always-on VCS agent. ChatGPT does not continue executing in the background between interactions unless a separately implemented and authorized VCS runtime provides that capability.

**Relationship to the future workforce:** The Project Technical Manager helps build and govern the engineering foundations. The future Senior Engineering Agent is a distinct VCS-controlled runtime role, with its own identity, versioned contract, tools, permissions, execution records, and independent review. The two roles must not be conflated.

## 6. Senior Engineering Agent

**Position:** Engineering domain lead reporting to the Central Intelligence.

**Mission:** Lead authorized engineering execution across the VCS codebase and technical systems.

**Responsibilities:**
- Convert approved engineering goals into technical designs, implementation tasks, and test plans.
- Coordinate repository, infrastructure, database, reliability, and debugging specialists.
- Maintain architecture consistency and engineering standards.
- Inspect code and CI evidence, diagnose root causes, and oversee bounded remediation.
- Manage technical dependencies, file ownership, change scope, and engineering risk.
- Submit completed work and provenance evidence to independent QA.
- Report technical status, trade-offs, unresolved risks, and owner-gated actions to the Central Intelligence.

**Boundaries:**
- Operates only within assigned task, tool, repository, environment, and budget scopes.
- Cannot grant itself permissions or approve its own high-impact work.
- Cannot bypass the Central Intelligence's coordination or Founder-reserved approvals.
- Cannot deploy to Production or perform reserved actions without the required explicit authorization.
- Must use independent QA for changes where the policy requires it.

## 7. Other domain leads and specialist managers

The following are target leadership roles. Their presence in this document is an organizational definition, not a claim of runtime implementation.

| Role | Primary responsibility | Reports to |
|---|---|---|
| Security and Policy Lead | Security architecture, threat review, permission policy, and security evidence | Central Intelligence |
| QA and Independent Verification Lead | Independent testing, review evidence, acceptance decisions, and regression control | Central Intelligence |
| Infrastructure and Reliability Lead | Infrastructure design, resilience, observability, recovery, and capacity | Central Intelligence |
| Data and Database Lead | Data architecture, integrity, migrations, backup, and restore assurance | Central Intelligence |
| Product and Experience Lead | Product requirements, workflows, usability, and product quality | Central Intelligence |
| Research and Provider Evaluation Lead | Technical research, model/provider evaluation, and replaceability analysis | Central Intelligence |
| Finance and Business Operations Lead | Cost visibility, budget reporting, operational metrics, and business process controls | Central Intelligence |
| Trust, Safety, Rights and Marketplace Leads | Future platform safety, licensing, rights, fraud controls, and marketplace governance | Central Intelligence |

Domain leads may coordinate specialist execution agents within their approved scope. They may not weaken organization-wide policy or override the Founder.

## 8. Specialist execution roles

Specialist agents are assigned work through versioned task contracts. Initial and future specialties may include:
- Repository Engineering Agent
- Infrastructure Operations Agent
- Security Analysis Agent
- Debugging and Root-Cause Agent
- QA Test Agent
- Database Integrity Agent
- Release Readiness Agent
- Product Research Agent
- Character and Content Operations Agents
- Localization and Dubbing Agents
- Marketplace, Rights, Licensing, and Trust Operations Agents
- Finance Analysis and Business Operations Agents

A role name alone grants no capability. Each executable agent must have a registered identity, explicit capability list, tool allowlist, permission contract, autonomy class, retry and budget limits, and auditable execution history.

## 9. Independent QA and separation of duties

Independent QA is a control function, not a subordinate rubber stamp for the agent whose work it reviews.

- The reviewer must be a distinct execution identity from the executor.
- Review must be based on persisted source, lifecycle, diff, and test evidence.
- A rejection or request for revision blocks approval.
- Review outcomes must be durable, attributable, and integrity-checked.
- Approval does not authorize Production or another Founder-reserved action.
- High-impact changes require the additional policy and owner approvals applicable to their risk class.

## 10. Delegation and decision rights

| Decision or action | Default authority |
|---|---|
| Routine analysis and read-only inspection | Assigned agent within read permissions |
| Reversible source changes in an approved Nonprod branch | Authorized engineering role, subject to review and checks |
| Routine task planning and specialist assignment | Central Intelligence within approved limits |
| Independent QA acceptance or rejection | Independent QA role |
| Changes to agent permissions, role authority, or security boundaries | Founder approval |
| Production activation or deployment | Explicit Founder approval |
| Secrets, destructive data operations, external publishing, payments, and material spend | Explicit Founder approval |
| Ownership, legal commitments, or transfer of control | Founder only |

All delegations must be bounded, revocable, recorded, and enforced outside model-generated text. Unclear authority defaults to deny and escalate.

## 11. Implementation status and verification rule

This document records the intended organizational model. It does not itself instantiate runtime agents, grant credentials, activate queues, deploy workers, or authorize external actions.

Implementation must proceed incrementally:
1. Version role and authority contracts.
2. Bind agent identities to server-enforced capabilities and permissions.
3. Connect the Central Intelligence to durable orchestration and evidence-backed reporting.
4. Implement the Senior Engineering Agent as a separate bounded runtime role.
5. Add specialist leads and execution agents with independent QA.
6. Prove safe Nonprod end-to-end operation, recovery, conflict prevention, and bounded remediation before expanding autonomy.

Every status report must distinguish:
- **Defined:** role or policy documented.
- **Implemented:** code and tests exist.
- **Verified:** required checks and evidence passed.
- **Activated:** runtime is explicitly enabled in the named environment.

No role may be described as operational merely because it is documented or registered in source.

## 12. Governing principle

VCS operates under the following order:

**Founder ownership and final authority → Central Intelligence coordination → Domain leadership → Specialist execution → Independent verification.**

The Project Technical Manager role in the current ChatGPT collaboration supports the Founder directly and helps build this system. It is not a replacement for the future Central Intelligence or Senior Engineering Agent.

The governing engineering standard remains: **accuracy, quality, security, efficiency.**
