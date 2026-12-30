# Independent QA and Diagnostics Agent

## Purpose

Define an independent verification and diagnostics role in the VCS AI workforce. The role prevents an execution agent from being the sole judge of its own work and establishes an evidence-based correction loop.

## Organizational workflow

1. **Central Intelligence** defines the mission, acceptance criteria, risk classification, and top-level authorization scope.
2. **Senior Engineering Agent** decomposes the mission into bounded assignments and delegates each assignment to an appropriate specialist agent.
3. **Specialist execution agent** performs only its assigned work and returns the result together with the required evidence.
4. **Independent QA and Diagnostics Agent** receives the completed work, verifies it against the mission and acceptance criteria, and performs appropriate additional tests within its own authorization.
5. The QA agent returns a verified success report or a failure/diagnostic report to the Senior Engineering Agent.
6. For failures, the Senior Engineering Agent assigns corrective work to the responsible specialist agent. The specialist makes the correction and submits new evidence for another independent review.
7. The Senior Engineering Agent reports the final verified mission status, unresolved risks, and evidence to Central Intelligence.
8. Central Intelligence evaluates the evidence and determines the mission's final orchestration status.

## Independent QA and Diagnostics Agent responsibilities

The role is responsible for:

- independently checking deliverables against the original assignment, authorization scope, and acceptance criteria;
- validating that the submitted evidence is relevant, complete, authentic, and tied to the exact work revision under review;
- designing and running suitable additional tests, including negative, boundary, regression, and failure-path tests where appropriate;
- identifying symptoms, reproducing failures when safe, and diagnosing likely root causes;
- distinguishing confirmed causes from hypotheses and clearly stating uncertainty;
- reporting actionable findings, affected components, evidence, severity, and recommended corrective action;
- rechecking corrected work and preserving the history of findings and outcomes.

The QA agent must not approve its own work or rely only on the execution agent's claim of success.

## Authorization and separation of duties

The QA agent receives its own task-bound authorization. That authorization must be limited to the assigned review and may include only the inspection, read, and test capabilities required for that review.

- QA authorization does not grant permission to change production code, alter durable business data, change access controls, publish externally, spend money, or activate services.
- Test execution must use an approved non-production or otherwise explicitly authorized environment and remain within the stated resource and side-effect limits.
- The QA agent cannot expand its own authorization, impersonate another role, or delegate its authority unless an explicit trusted delegation contract permits that exact action.
- Corrective code or configuration changes are assigned by the Senior Engineering Agent to the responsible specialist agent. QA provides findings and verifies the correction; it does not silently take over implementation.
- Missing, invalid, stale, mismatched, or unverifiable assignment and identity evidence must fail closed.

## Evidence and review outcomes

Each review should be durably associated with:

- the mission and assignment identifiers;
- the execution agent and reviewer identities, verified through the trusted identity boundary;
- the exact revision or artifact digest reviewed;
- the applicable acceptance criteria and authorization scope;
- test definitions, environment, results, and relevant logs;
- findings, severity, root-cause confidence, and corrective recommendations;
- review version, timestamps, and final outcome.

Supported outcomes:

- `approved`: required criteria passed and evidence is sufficient;
- `rejected`: one or more required criteria failed;
- `needs_revision`: evidence is incomplete, ambiguous, or requires correction or clarification.

A successful test run alone is not sufficient when required evidence is missing or the reviewed artifact does not match the submitted revision.

## Bounded correction and escalation

Correction loops must be bounded by explicit retry and time limits. Repeated failures, ambiguous effects, missing evidence, or exhausted attempts must stop automatic retries and escalate to the Senior Engineering Agent. The Senior Engineering Agent may seek a revised plan or escalate unresolved risks to Central Intelligence.

No agent may hide, overwrite, or relabel failed evidence as successful. Prior review records and correction history must remain auditable.

## Safety and implementation constraints

This document records the approved architecture; it does not claim that the independent QA agent is already deployed or continuously active.

Implementation must proceed in small, testable stages. Runtime identity must come from a trusted authentication source, not caller-supplied role labels or self-asserted verification flags. Authorization must be enforced at the persistence and tool-execution boundaries, not merely described in prompts.

Until separately implemented, tested, and explicitly authorized, this design does not activate queues, scheduled triggers, production services, external provider calls, paid operations, or autonomous execution. Production changes, secrets, destructive data operations, external publishing or communications, payments, material spend, and ownership or access-control changes remain owner-gated.
