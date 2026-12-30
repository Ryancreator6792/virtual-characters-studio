import test from "node:test";
import assert from "node:assert/strict";
import {
  assignAgentToOrchestrationTask,
  getAgentOrchestrationAssignment
} from "../src/agents/agent-orchestration-assignment-store.js";

function createDb() {
  const rows = [];
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          if (sql.includes("WHERE plan_id = ? AND idempotency_key = ?")) {
            return rows.find(row => row.plan_id === values[0] &&
              row.idempotency_key === values[1]) ?? null;
          }
          if (sql.includes("WHERE plan_id = ? AND task_key = ?")) {
            return rows.find(row => row.plan_id === values[0] &&
              row.task_key === values[1]) ?? null;
          }
          return null;
        },
        _sql: sql, _values: () => values
      };
    },
    async batch(statements) {
      for (const statement of statements) {
        const values = statement._values();
        const [assignmentId, planId, taskId, agentId, tool, permission,
          autonomy, contractJson, key, actor, reason, delegatorRoleId, targetRoleId] = values;
        if (rows.some(row => row.plan_id === planId && row.task_key === taskId)) continue;
        rows.push({
          assignment_id: assignmentId, plan_id: planId, task_key: taskId,
          agent_id: agentId, required_tool: tool, required_permission: permission,
          autonomy_class: autonomy, contract_json: contractJson,
          idempotency_key: key, assigned_by: actor, reason_code: reason,\n          delegator_role_id: delegatorRoleId, target_role_id: targetRoleId,
          created_at: "2026-12-30 00:00:00"
        });
      }
    }
  };
  return db;
}
const planReadback = {
  integrity: { verified: true, readOnly: true },
  plan: { id: "plan-001", tasks: [
    { taskId: "diagnose", capability: "error_triage", dependencies: [],
      status: "planned", assignedAgentId: null, requiresOwnerApproval: false,
      executionContract: { requiredTool: "logs_read", requiredPermission: "read_logs", autonomyClass: "read_only" } }
  ] }
};
const progressReadback = {
  planId: "plan-001", tasks: [{ taskId: "diagnose", status: "planned" }],
  eventVersion: 0, integrity: { verified: true, readOnly: true }
};
const readinessReadback = {
  planId: "plan-001",
  decisions: [{ taskId: "diagnose", readiness: "candidate_ready_for_assignment_review",
    candidateAgentIds: ["technology_operator"] }],
  safety: { readOnly: true, automaticAssignment: false, automaticExecution: false }
};
function uuidProvider() {
  return { randomUUID: () => "00000000-0000-4000-8000-000000000001" };
}
function input(db = createDb()) {
  return { db, planReadback, progressReadback, readinessReadback,
    taskId: "diagnose", agentId: "technology_operator", delegatorRoleId: "senior_engineering_agent",
    idempotencyKey: "assignment:plan-001:diagnose", cryptoProvider: uuidProvider() };
}

test("persists a contract-verified assignment without dispatching or executing work", async () => {
  const db = createDb();
  const result = await assignAgentToOrchestrationTask(input(db));
  assert.equal(result.created, true);
  assert.equal(result.assignment.agentId, "technology_operator");\n  assert.equal(result.assignment.delegatorRoleId, "senior_engineering_agent");\n  assert.equal(result.assignment.targetRoleId, "debugging_agent");
  assert.equal(result.assignment.executionContract.requiredTool, "logs_read");
  assert.deepEqual(result.safety, {
    dispatched: false, executed: false, externalProviderCalls: false
  });
  const readback = await getAgentOrchestrationAssignment({ db, planId: "plan-001", taskId: "diagnose" });
  assert.equal(readback.assignmentId, result.assignment.assignmentId);
  assert.equal(readback.integrity.verified, true);
});

test("replays an identical request idempotently", async () => {
  const db = createDb();
  const first = await assignAgentToOrchestrationTask(input(db));
  const replay = await assignAgentToOrchestrationTask(input(db));
  assert.equal(first.created, true);
  assert.equal(replay.reused, true);
  assert.equal(replay.assignment.assignmentId, first.assignment.assignmentId);
});

test("rejects a conflicting agent or execution contract", async () => {
  await assert.rejects(assignAgentToOrchestrationTask({
    ...input(), agentId: "quality_reviewer"
  }), /not a verified assignment candidate/);
  await assert.rejects(assignAgentToOrchestrationTask({
    ...input(), planReadback: { ...planReadback, plan: { ...planReadback.plan,
      tasks: [{ ...planReadback.plan.tasks[0], executionContract: null }] } }
  }), /explicit valid execution contract/);
});

test("rejects unregistered or unauthorized organizational role delegation", async () => {\n  await assert.rejects(assignAgentToOrchestrationTask({ ...input(), delegatorRoleId: "central_intelligence" }), /Organizational role delegation denied/);\n  await assert.rejects(assignAgentToOrchestrationTask({ ...input(), agentId: "technology_operator", delegatorRoleId: "project_technical_manager" }), /Organizational role delegation denied/);\n});\n\ntest("rejects incomplete dependencies and owner approval tasks", async () => {
  await assert.rejects(assignAgentToOrchestrationTask({
    ...input(), planReadback: { ...planReadback, plan: { ...planReadback.plan,
      tasks: [{ ...planReadback.plan.tasks[0], dependencies: ["prior"] }] } },
    progressReadback: { ...progressReadback, tasks: [
      { taskId: "diagnose", status: "planned" }, { taskId: "prior", status: "running" }
    ] }
  }), /task graph/);
  await assert.rejects(assignAgentToOrchestrationTask({
    ...input(), planReadback: { ...planReadback, plan: { ...planReadback.plan,
      tasks: [{ ...planReadback.plan.tasks[0], requiresOwnerApproval: true }] } }
  }), /Owner approval is required/);
});

test("fails closed for unverified readbacks and unavailable database batch support", async () => {
  await assert.rejects(assignAgentToOrchestrationTask({
    ...input(), progressReadback: { ...progressReadback,
      integrity: { verified: false, readOnly: true } }
  }), /verified read-only progress projection/);
  await assert.rejects(assignAgentToOrchestrationTask({
    ...input(), db: { prepare: () => ({}) }
  }), /atomic batch support/);
});
