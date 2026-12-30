# VCS AI-Native Workforce: Current-State Inventory and Implementation Plan

**Status:** Engineering plan based on source inspection of main at `29d04544e505c426cfad09d580180d4e14a8270b`.
**Owner:** VCS founder and sole human owner.
**Scope:** Build the first end-to-end autonomous engineering workforce slice without enabling Production operations.

## 1. Executive finding

VCS already has meaningful foundations for an agent workforce: an agent registry, capability and permission checks, task allocation rules, durable task leases and checkpoints, deterministic fan-out, transactional outbox/inbox patterns, queue consumer contracts, recovery, provider adapters, and extensive tests.

However, these foundations do not yet constitute the requested autonomous organization. The current implementation is primarily a set of bounded task handlers and a durable execution substrate. It does not yet provide a general-purpose Chief Engineering Orchestrator that can interpret an engineering goal, build and maintain a dependency graph, select specialist agents dynamically, use authorized engineering tools to inspect and modify a repository, diagnose failures, iterate within a finite budget, and obtain independent QA before reporting completion.

The next work must connect and extend existing foundations rather than rebuild them.

## 2. Verified current-state inventory

The following findings were checked against source and the existing runtime integration contract at the baseline commit named above.

| Capability | Existing foundation | Verified boundary |
|---|---|---|
| Agent identities | `src/agents/agent-registry.js` | Static registry with roles, capabilities, tools, permissions, approval actions, retry limits, and autonomy labels. |
| Task creation and lifecycle | `agent-task-engine.js` and durable task stores | Legacy task lifecycle plus a separate durable path; not every workflow is migrated. |
| Task allocation | `agent-task-allocation-policy.js`, readiness evaluator and route | Policy-based allocation recommendation; readiness route is explicitly read-only and automatic assignment/execution are false. |
| Durable execution | `agent-task-durable-executor.js` | Fenced lease, heartbeat, checkpoint, completion/failure, and a bounded allowlist of eight task types. |
| Durable delegation | `agent-task-fanout-planner.js`, atomic fan-out store | Deterministic, bounded fan-out for known workflow stages; not a general dynamic engineering planner. |
| Queue and recovery | Queue message, inbox/outbox, consumer and recovery modules | Durable delivery and recovery foundations exist. Runtime activation and general execution remain separately gated. |
| Agent context | `agent-context-store.js` | Loads bounded project/character context; not a general cross-task engineering memory or knowledge system. |
| Provider abstraction | `src/ai/provider-registry.js` and adapter executor | Provider registry and adapter boundary exist. OpenAI, Anthropic, and Google entries are disabled; Cloudflare and mock are enabled in the registry. This does not authorize paid provider activation. |
| Independent QA | Quality reviewer role and existing validators/tests | Domain-specific review exists, but a mandatory independent engineering QA gate for arbitrary code changes is not yet established. |
| Engineering tool execution | Existing GitHub and CI workflows in the repository | No general VCS agent tool gateway is yet established for scoped repository inspection, branch edits, commits, PR lifecycle, and CI repair. |
| Central orchestration | Existing production manager and task fan-out components | No verified general Chief Engineering Orchestrator that owns end-to-end engineering goals, task graphs, dynamic delegation, bounded remediation loops, and final evidence reports. |

The durable runtime integration contract is authoritative for the current bounded allowlist and the distinction between code presence and activated Queue/runtime behavior. Do not infer that a module's existence means it is enabled in a deployed environment.

## 3. Critical gaps to close

1. **Goal intake and planning:** a versioned task contract must capture the requested outcome, acceptance tests, scope, risk class, budget, deadline, and owner approval requirements.
2. **Dependency-aware orchestration:** the Chief Engineering Orchestrator must create a durable task graph, assign each node to an eligible agent, track prerequisites, and prevent cycles and conflicting file ownership.
3. **Agent execution contract:** each specialist needs a typed input/output contract, explicit tool grants, bounded execution, cancellation, checkpoint, and structured failure classifications.
4. **Engineering tool gateway:** repository reads, branch creation, patch application, test execution, PR creation, check inspection, and permitted merge operations must be exposed through narrow auditable tools. Tools must not inherit broad credentials or unrestricted shell access.
5. **Root-cause and remediation loop:** failed tests/checks must be converted into evidence-backed diagnoses and bounded corrective attempts. Each attempt must record the hypothesis, patch, test result, and reason to continue or stop.
6. **Independent QA:** a separate agent/stage must review the resulting diff and evidence, rerun or inspect required checks, and reject unsupported completion claims.
7. **Durable memory and evidence:** persist task history, plans, assignments, tool results, diffs, check evidence, costs, and final reports with provenance and retention boundaries.
8. **Operational control plane:** add queue age, agent health, stalled-task, budget, retry, conflict, and escalation visibility.
9. **Runtime activation discipline:** keep Production, paid providers, secrets, broad Queue activation, and irreversible actions gated. Prove one narrow Nonprod engineering workflow first.

## 4. First implementation slice: bounded autonomous engineering task

The first useful workforce release must complete one safe class of engineering work end-to-end in an isolated Nonprod workflow:

1. Accept a structured engineering task and persist it with an idempotency key.
2. Have the Orchestrator create a small dependency graph and assign a read-only diagnostic task.
3. Have the diagnostic agent inspect the allowed repository/workflow evidence and produce a structured root-cause report.
4. Have the Engineering Agent apply a narrowly scoped change in a dedicated branch using a restricted repository tool.
5. Run only the allowlisted local/repository checks associated with that change.
6. If a check fails, permit a finite remediation loop with a fixed attempt and cost ceiling; stop on ambiguity, repeated failure, scope expansion, or an owner-gated action.
7. Have an independent QA agent inspect the diff and test evidence. QA must be a distinct execution identity and may reject the change.
8. Create a PR only after the QA gate passes. Merge only when the repository policy and required checks permit it; keep Production and Cloudflare actions outside this first slice.
9. Persist the final evidence and send the owner a concise report containing the PR, exact head SHA, checks, changed files, retry count, and any unresolved risks.

The founder should not need to perform routine diagnosis, code edits, test reruns, or task coordination in this slice. Owner intervention is reserved for policy-gated actions or genuine exceptions.

## 5. Required architecture components

- **Orchestrator:** task intake, plan generation, dependency graph, assignment, state transitions, budgets, deadlines, and escalation.
- **Agent Runtime:** isolated execution context, typed messages, cancellation, lease/checkpoint integration, and tool mediation.
- **Agent Registry:** versioned role/capability/tool/permission contracts with default-deny behavior.
- **Tool Gateway:** narrowly scoped GitHub, CI, repository, diagnostics, and approved infrastructure adapters.
- **Memory and Evidence Store:** durable task history, provenance, artifacts, and immutable audit events.
- **Policy Engine:** risk classification, owner approval, spending limits, tenant boundaries, and action authorization.
- **Independent QA:** separate reviewer identity, diff/test review, policy checks, and evidence-based acceptance.
- **Observability:** agent heartbeat, task graph state, queue health, retries, cost, stalled work, and exception alerts.

## 6. Safety invariants

- Model output is untrusted input, never authorization.
- Agent role labels do not grant tools; every tool call is checked against a server-side permission contract.
- No agent may grant itself new capabilities, edit its own policy, or approve its own high-impact work.
- Repository and CI credentials are least-privilege, scoped, short-lived where supported, and never exposed to model context.
- All code changes occur on isolated branches and are auditable.
- Retry budgets, timeouts, concurrency, and cost ceilings are enforced outside the model.
- Uncertain external outcomes are reconciled before retry; never duplicate paid or irreversible side effects.
- Production, secrets, data destruction, external publishing, payments, material spend, access-control changes, and organizational ownership changes remain owner-gated.
- Queue activation, Worker deployment, remote D1 migrations, and Production cutover are separate operational changes and are not authorized by this plan.
- Completion requires independent, machine-verifiable evidence.

## 7. Delivery gates

### Gate A — Contracts and orchestration core
Deliver typed task/plan/agent result schemas, a durable task graph, dependency and cycle validation, agent selection, conflict detection, bounded budgets, and policy checks. Prove these with deterministic tests before model-driven execution.

### Gate B — Read-only engineering agent
Connect a read-only diagnostic agent to scoped repository and CI evidence. Prove that it can identify known seeded failures and produce evidence-linked root-cause reports without write access.

### Gate C — Isolated engineering remediation
Add restricted branch/patch/test tools in Nonprod. Prove one seeded failure can be fixed, tested, and recorded within a finite retry budget.

### Gate D — Independent QA and PR lifecycle
Add a separate QA identity, evidence checks, PR creation, and protected merge handling. No agent can bypass required checks.

### Gate E — Durable autonomous operation
Prove restart recovery, duplicate delivery, stalled-task detection, concurrency safety, cost accounting, and owner reporting before expanding the task class or activating additional runtime infrastructure.

## 8. Explicit non-claims

This plan does not claim that the autonomous workforce, general engineering orchestrator, repository-editing agents, or continuous background monitoring are already implemented. It does not activate Queue consumers, schedules, paid AI providers, or Production systems. Each capability must be implemented and verified at its own delivery gate.

## 9. Success measure

The primary measure is not the number of agents or PRs. It is the percentage of eligible, bounded tasks that the workforce completes end-to-end with verified quality, no unauthorized side effects, predictable cost, and minimal founder intervention.
