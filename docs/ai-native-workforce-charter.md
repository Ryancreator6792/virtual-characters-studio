# VCS AI-Native Workforce Charter

**Status:** Approved strategic requirement; implementation is not implied by this document.
**Owner:** Rayan, VCS founder and sole human owner.
**Effective date:** 2026-12-30.

## 1. Founding operating model

VCS is intended to operate as an AI-native organization in which AI agents perform the platform's operational, technical, product, research, quality, and business workflows. The sole human in the organizational model is the founder and owner, Rayan.

The objective is not to build a conventional company that uses AI assistants to support a human workforce. The objective is to build and govern a platform whose workforce is composed of VCS-controlled AI agents. Human involvement is reserved for ownership, strategic direction, decisions that policy explicitly reserves to the owner, and exceptional escalations.

This is a foundational product and architecture requirement, not an optional convenience feature.

## 2. End-to-end execution requirement

Agents must perform authorized work, not merely recommend tasks or return instructions for the owner to execute. For an assigned task, the system should be able to:

1. Understand the requested outcome and acceptance criteria.
2. Inspect relevant code, data, infrastructure state, and prior task history within its permissions.
3. Build a dependency-aware execution plan and assign work to suitable specialist agents.
4. Execute changes using approved tools and isolated environments.
5. Diagnose failures to their root causes, apply bounded corrective changes, and rerun relevant checks.
6. Obtain independent verification from a separate reviewer or quality-control stage.
7. Persist evidence, decisions, artifacts, and task state.
8. Report the verified outcome, unresolved risks, and any owner decision required.

A task is not complete because an agent says it is complete. Completion requires machine-verifiable acceptance evidence appropriate to the task.

## 3. Organizational architecture

The target organization is coordinated by a VCS Chief Executive / Engineering Orchestrator Agent. It owns task intake, planning, dependency graphs, assignment, progress tracking, conflict prevention, escalation, and final reporting.

Specialist agents are introduced as independently permissioned capabilities, initially including:

- Engineering and Repository Agent
- Infrastructure and Reliability Agent
- Security and Policy Agent
- Debugging and Root-Cause Analysis Agent
- QA and Independent Verification Agent
- Database and Data Integrity Agent
- Deployment and Release Agent
- Product and Workflow Agent
- Research and Provider Evaluation Agent

Additional specialist agents may later support character operations, content production, localization, marketplace operations, rights and licensing, trust and safety, fraud analysis, finance operations, and customer workflows.

The roster is a target design, not a claim that these agents already exist.

## 4. Autonomy and owner boundaries

Routine, reversible, non-production work may become autonomous after its permissions, tests, cost ceilings, and recovery behavior are validated.

The following remain owner-gated unless the owner explicitly changes the policy:

- Production deployment or activation of Production infrastructure.
- Secret creation, disclosure, rotation, or permission changes.
- Irreversible or destructive data operations.
- External publishing, communications, payments, payouts, or legally binding commitments.
- Paid provider activation, material spending, or changes to approved budget ceilings.
- Changes to ownership, repository access, security boundaries, or organizational control.

Agents must use least-privilege identities, auditable tool access, bounded retries, idempotency, cost reservations, isolation, and safe stop/rollback procedures. An agent must never approve its own high-impact work without independent verification.

## 5. Reliability and recovery

The workforce must be server-orchestrated and durable. Accepted tasks must survive owner device disconnection, Worker restarts, temporary provider outages, and duplicate queue delivery. Task state, checkpoints, assignments, decisions, and evidence must be persisted.

The orchestrator must prevent conflicting concurrent edits, duplicate side effects, unbounded retry loops, circular delegation, and agents silently marking incomplete work as successful. Ambiguous external outcomes must be reconciled before retrying.

## 6. Ownership and provider independence

VCS owns its agent role definitions, system policies, orchestration, task graph, workflows, tool contracts, evaluation suites, permission model, audit history, and business logic. External models and services may be used through replaceable adapters; using a provider does not mean VCS owns that provider's model or service.

The architecture must allow model/provider substitution and, where justified, self-hosted or open-weight models without redesigning the workforce.

## 7. Delivery sequence

Implementation proceeds incrementally and in dependency order:

1. Document the workforce contract, authority boundaries, threat model, and acceptance criteria.
2. Inventory existing agent task, queue, recovery, provider, permission, and observability foundations; identify actual gaps.
3. Build a minimal durable orchestrator that can plan, delegate, execute, recover, and report one bounded class of non-production engineering tasks end-to-end.
4. Add isolated specialist agents and independent QA, with conflict control and evidence-based completion.
5. Expand autonomy to additional engineering and operational domains only after safety and reliability gates pass.
6. Extend the same organizational model to VCS product operations and customer-facing workflows, with tenant isolation and customer-specific permissions.

The existing Nonprod durable queue and recovery work is a foundation to assess and reuse, not proof that this workforce is already implemented.

## 8. Acceptance criteria

The AI-native workforce is not considered operational until tests and operational evidence demonstrate that it can:

- Accept and persist a task without depending on the owner's active browser or phone session.
- Plan and delegate to specialist agents with traceable ownership and dependencies.
- Execute an authorized change end-to-end in a bounded non-production environment.
- Detect a failing check, identify the underlying cause, make a safe correction, and rerun checks within a finite retry budget.
- Require independent QA and reject unsupported success claims.
- Resume safely after worker interruption and deduplicate repeated deliveries.
- Prevent unauthorized Production, secret, destructive, external, and paid actions.
- Detect task conflicts, loops, stalled work, budget exhaustion, and ambiguous side effects.
- Produce an owner-facing report containing the exact change, verification evidence, costs where applicable, and any required decision.

Until these criteria are demonstrated, the system must be described as planned, in development, or partially verified—not as a fully autonomous workforce.

## 9. Founder workload principle

The platform must be designed to reduce the founder's operational burden, not transfer the work of an entire human team onto the founder after their other employment and personal responsibilities. Routine authorized execution, coordination, diagnostics, testing, and reporting are responsibilities of the AI workforce as it becomes safely available. Owner attention should be requested only for genuine strategic choices, reserved approvals, or exceptional risks.
