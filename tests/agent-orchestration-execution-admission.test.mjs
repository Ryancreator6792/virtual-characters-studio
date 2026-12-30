import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAgentOrchestrationExecutionAdmission } from "../src/agents/agent-orchestration-execution-admission.js";

const contract = {
  requiredTool: "logs_read",
  requiredPermission: "read_logs",
  autonomyClass: "read_only"
};
const planReadback = {
  integrity: { verified: true, readOnly: true },
  plan: {
    id: "plan-001",
    status: "planned",
    deadlineAt: "2027-01-02T00:00:00.000Z",
    tasks: [{
      taskId: "diagnose",
      maxAttempts: 3,
      capability: "error_triage",
      dependencies: [],
      status: "planned",
      assignedAgentId: null,
      requiresOwnerApproval: false,
      executionContract: contract
    }]
  }
};
const progressReadback = {
  planId: "plan-001",
  tasks: [{ taskId: "diagnose", status: "planned" }],
  eventVersion: 4,
  integrity: { verified: true, readOnly: true }
};
const assignmentReadback = {
  assignmentId: "assignment-001",
  planId: "plan-001",
  taskId: "diagnose",
  agentId: "technology_operator",
  delegatorRoleId: "senior_engineering_agent",
  targetRoleId: "debugging_agent",
  executionContract: contract,
  idempotencyKey: "assignment:plan-001:diagnose",
  integrity: { verified: true, readOnly: true }
};
const assignmentEventsReadback = {
  planId: "plan-001",
  events: [{
    planId: "plan-001",
    taskId: "diagnose",
    assignmentId: "assignment-001",
    agentId: "technology_operator",
    delegatorRoleId: "senior_engineering_agent",
    targetRoleId: "debugging_agent",
    idempotencyKey: "assignment:plan-001:diagnose",
    executionContract: contract,
    sequence: 1
  }],
  integrity: { verified: true, readOnly: true }
};
function input(overrides = {}) {
  return {
    planReadback,
    progressReadback,
    assignmentReadback,
    assignmentEventsReadback,
    now: Date.parse("2026-12-30T12:00:00.000Z"),
    ...overrides
  };
}

test("admits a currently planned task with matching assignment, audit, and live agent contract", () => {
  const result = evaluateAgentOrchestrationExecutionAdmission(input());
  assert.equal(result.admitted, true);
  assert.equal(result.agentId, "technology_operator");
  assert.equal(result.delegatorRoleId, "senior_engineering_agent");
  assert.equal(result.targetRoleId, "debugging_agent");
  assert.equal(result.executionContract.requiredTool, "logs_read");
  assert.deepEqual(result.safety, {
    readOnly: true,
    taskClaimed: false,
    dispatched: false,
    executed: false,
    toolInvoked: false,
    externalProviderCalls: false
  });
});

test("rejects stale task status and incomplete dependencies", () => {
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    progressReadback: { ...progressReadback,
      tasks: [{ taskId: "diagnose", status: "running" }] }
  })), /only a currently planned task/);
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    planReadback: { ...planReadback, plan: { ...planReadback.plan,
      tasks: [{ ...planReadback.plan.tasks[0], dependencies: ["prior"] }] } }
  })), /dependencies must be completed/);
});

test("rejects owner approval, expired plans, and mismatched execution contracts", () => {
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    planReadback: { ...planReadback, plan: { ...planReadback.plan,
      tasks: [{ ...planReadback.plan.tasks[0], requiresOwnerApproval: true }] } }
  })), /owner approval is required/);
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    now: Date.parse("2027-01-03T00:00:00.000Z")
  })), /deadline has expired/);
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    assignmentReadback: { ...assignmentReadback,
      executionContract: { ...contract, requiredTool: "project_read" } }
  })), /does not match the immutable task execution contract/);
});

test("rejects blocked and terminal orchestration plan lifecycle states", () => {
  for (const status of ["blocked", "owner_approval_required", "completed", "failed", "cancelled"]) {
    assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
      planReadback: { ...planReadback, plan: { ...planReadback.plan, status } }
    })), /not in an executable lifecycle state/);
  }
});

test("rejects missing or unauthorized organizational role delegation", () => {
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    assignmentReadback: { ...assignmentReadback, delegatorRoleId: "project_technical_manager" }
  })), /role delegation is missing, mismatched, or unauthorized/);
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    assignmentReadback: { ...assignmentReadback, targetRoleId: "qa_test_agent" }
  })), /role delegation is missing, mismatched, or unauthorized/);
});

test("rejects missing or conflicting assignment audit evidence", () => {
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    assignmentEventsReadback: { ...assignmentEventsReadback, events: [] }
  })), /exactly one assignment audit event/);
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    assignmentEventsReadback: { ...assignmentEventsReadback,
      events: [{ ...assignmentEventsReadback.events[0], assignmentId: "foreign" }] }
  })), /audit event does not match/);
});

test("rejects disabled or contract-incompatible agents and unverified readbacks", () => {
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    assignmentReadback: { ...assignmentReadback, agentId: "quality_reviewer", targetRoleId: "qa_test_agent" }
  })), /live registry contract/);
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    progressReadback: { ...progressReadback,
      integrity: { verified: false, readOnly: true } }
  })), /verified read-only progress projection/);
  assert.throws(() => evaluateAgentOrchestrationExecutionAdmission(input({
    assignmentEventsReadback: { ...assignmentEventsReadback,
      integrity: { verified: false, readOnly: true } }
  })), /verified assignment audit stream/);
});
