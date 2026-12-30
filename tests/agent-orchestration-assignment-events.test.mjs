import test from "node:test";
import assert from "node:assert/strict";
import { listAgentOrchestrationAssignmentEvents } from "../src/agents/agent-orchestration-assignment-events.js";

const contract = JSON.stringify({
  requiredTool: "logs_read",
  requiredPermission: "read_logs",
  autonomyClass: "read_only"
});
function row(sequence = 1) {
  return {
    event_id: "event-001",
    plan_id: "plan-001",
    task_key: "diagnose",
    assignment_id: "assignment-001",
    event_sequence: sequence,
    event_type: "assignment_created",
    agent_id: "technology_operator",
    actor: "system_orchestrator",
    reason_code: "contract_verified_assignment",
    contract_json: contract,
    idempotency_key: "assignment:plan-001:diagnose",
    delegator_role_id: "senior_engineering_agent",
    target_role_id: "debugging_agent",
    delegator_role_id: "senior_engineering_agent",
    target_role_id: "debugging_agent",
    created_at: "2026-12-30 00:00:00"
  };
}
function database(rows) {
  return {
    prepare() {
      return {
        bind() {
          return this;
        },
        async all() {
          return { results: rows };
        }
      };
    }
  };
}

test("reads verified assignment audit events in contiguous sequence", async () => {
  const result = await listAgentOrchestrationAssignmentEvents({
    db: database([row()]), planId: "plan-001"
  });
  assert.equal(result.eventCount, 1);
  assert.equal(result.events[0].assignmentId, "assignment-001");
  assert.equal(result.events[0].executionContract.requiredTool, "logs_read");
  assert.equal(result.events[0].delegatorRoleId, "senior_engineering_agent");
  assert.equal(result.events[0].targetRoleId, "debugging_agent");
  assert.deepEqual(result.integrity, { verified: true, readOnly: true });
});

test("fails closed when the assignment audit sequence has a gap", async () => {
  await assert.rejects(
    listAgentOrchestrationAssignmentEvents({
      db: database([row(2)]), planId: "plan-001"
    }),
    /invalid or out of sequence/
  );
});

test("fails closed when the stored execution contract is malformed", async () => {
  await assert.rejects(
    listAgentOrchestrationAssignmentEvents({
      db: database([{ ...row(), contract_json: "{invalid" }]), planId: "plan-001"
    }),
    /audit contract is invalid/
  );
});

test("rejects a foreign plan event", async () => {
  await assert.rejects(
    listAgentOrchestrationAssignmentEvents({
      db: database([{ ...row(), plan_id: "plan-foreign" }]), planId: "plan-001"
    }),
    /foreign plan event/
  );
});

test("requires a database and plan identity", async () => {
  await assert.rejects(listAgentOrchestrationAssignmentEvents({ planId: "plan-001" }), /D1 database/);
  await assert.rejects(listAgentOrchestrationAssignmentEvents({ db: database([]) }), /planId is required/);
});
