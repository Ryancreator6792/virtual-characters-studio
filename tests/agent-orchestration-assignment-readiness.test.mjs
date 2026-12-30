import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAgentOrchestrationAssignmentReadiness } from "../src/agents/agent-orchestration-assignment-readiness.js";

function plan(tasks) {
  return {
    planReadback: {
      integrity: { verified: true, readOnly: true },
      plan: { id: "plan-001", tasks }
    }
  };
}

test("waits for dependencies before evaluating assignment readiness", () => {
  const result = evaluateAgentOrchestrationAssignmentReadiness(plan([
    { taskId: "diagnose", capability: "error_triage", dependencies: [], status: "planned" },
    { taskId: "fix", capability: "technical_documentation", dependencies: ["diagnose"], status: "planned",
      requiredTool: "logs_read", requiredPermission: "read_logs" }
  ]));
  assert.equal(result.decisions[0].readiness, "awaiting_tool_contract");
  assert.equal(result.decisions[1].readiness, "waiting_for_dependencies");
  assert.equal(result.safety.automaticAssignment, false);
});

test("identifies capability candidates but requires explicit tool and permission contracts", () => {
  const result = evaluateAgentOrchestrationAssignmentReadiness(plan([
    { taskId: "observe", capability: "system_health_monitoring", dependencies: [], status: "planned" }
  ]));
  assert.deepEqual(result.decisions[0].candidateAgentIds, ["system_observer"]);
  assert.equal(result.decisions[0].readiness, "awaiting_tool_contract");
  assert.equal(result.decisions[0].recommendedAgentId, null);
});

test("marks tasks requiring owner approval without recommending assignment", () => {
  const result = evaluateAgentOrchestrationAssignmentReadiness(plan([
    { taskId: "publish", capability: "publishing_preparation", dependencies: [],
      status: "owner_approval_required", requiresOwnerApproval: true,
      requiredTool: "publishing_read", requiredPermission: "read_publishing" }
  ]));
  assert.equal(result.decisions[0].readiness, "owner_approval_required");
  assert.equal(result.decisions[0].recommendedAgentId, null);
});

test("rejects unknown dependencies and invalid task graphs", () => {
  const result = evaluateAgentOrchestrationAssignmentReadiness(plan([
    { taskId: "build", capability: "technical_documentation", dependencies: ["missing"], status: "planned" }
  ]));
  assert.equal(result.decisions[0].reason, "unknown_dependency");
  assert.throws(() => evaluateAgentOrchestrationAssignmentReadiness(plan([
    { taskId: "same", capability: "error_triage", dependencies: ["same"], status: "planned" }
  ])), /dependency is invalid/);
});

test("fails closed when plan provenance is not verified", () => {
  const input = plan([
    { taskId: "diagnose", capability: "error_triage", dependencies: [], status: "planned" }
  ]);
  input.planReadback.integrity.verified = false;
  assert.throws(() => evaluateAgentOrchestrationAssignmentReadiness(input), /verified read-only plan snapshot/);
});
