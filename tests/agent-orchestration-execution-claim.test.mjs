import test from "node:test";
import assert from "node:assert/strict";
import { claimAgentOrchestrationTask, getAgentOrchestrationAttempt } from "../src/agents/agent-orchestration-execution-claim.js";

const contract = { requiredTool: "logs_read", requiredPermission: "read_logs", autonomyClass: "read_only" };
const planReadback = { integrity: { verified: true, readOnly: true }, plan: {
  id: "plan-claim-001", status: "planned", deadlineAt: "2027-01-02T00:00:00.000Z",
  tasks: [{ taskId: "diagnose", maxAttempts: 3, capability: "error_triage", dependencies: [],
    assignedAgentId: null, requiresOwnerApproval: false, executionContract: contract }]
}};
const progressReadback = { planId: "plan-claim-001", eventVersion: 0,
  tasks: [{ taskId: "diagnose", status: "planned" }],
  integrity: { verified: true, readOnly: true }};
const assignmentReadback = { assignmentId: "assignment-001", planId: "plan-claim-001",
  taskId: "diagnose", agentId: "technology_operator", executionContract: contract,
  idempotencyKey: "assignment:plan-claim-001:diagnose",
  integrity: { verified: true, readOnly: true }};
const assignmentEventsReadback = { planId: "plan-claim-001",
  events: [{ planId: "plan-claim-001", taskId: "diagnose", assignmentId: "assignment-001",
    agentId: "technology_operator", idempotencyKey: "assignment:plan-claim-001:diagnose",
    executionContract: contract, sequence: 1 }],
  integrity: { verified: true, readOnly: true }};
const now = Date.parse("2026-12-30T12:00:00.000Z");
const uuid = (() => { let n = 0; return () => "00000000-0000-4000-8000-" + String(++n).padStart(12, "0"); })();

function dbFixture({ existing = null, stored = null } = {}) {
  const statements = [];
  const db = {
    prepare(sql) {
      let values = [];
      const statement = { bind(...args) { values = args; return statement; },
        async first() {
          statements.push({ kind: "first", sql, values });
          if (sql.includes("WHERE plan_id = ? AND idempotency_key = ?")) return existing;
          return stored;
        }};
      statements.push({ kind: "prepare", sql, values });
      return statement;
    },
    async batch(items) {
      statements.push({ kind: "batch", count: items.length });
      return [{ success: true }];
    }
  };
  return { db, statements };
}
function input(overrides = {}) {
  return { planReadback, progressReadback, assignmentReadback, assignmentEventsReadback,
    idempotencyKey: "claim:plan-claim-001:diagnose:1", now,
    cryptoProvider: { randomUUID: uuid }, ...overrides };
}
const storedAttempt = {
  attempt_id: "00000000-0000-4000-8000-000000000001",
  plan_id: "plan-claim-001", task_key: "diagnose", assignment_id: "assignment-001",
  agent_id: "technology_operator", attempt_number: 1,
  idempotency_key: "claim:plan-claim-001:diagnose:1", admission_event_version: 0,
  lease_token: "00000000-0000-4000-8000-000000000002", lease_generation: 1,
  lease_expires_at: new Date(now + 60_000).toISOString(), status: "claimed",
  created_at: "2026-12-30 12:00:00", updated_at: "2026-12-30 12:00:00"
};

test("creates a durable fenced claim without dispatching or executing", async () => {
  const fixture = dbFixture({ stored: storedAttempt });
  const result = await claimAgentOrchestrationTask(input({ db: fixture.db }));
  assert.equal(result.created, true);
  assert.equal(result.attempt.status, "claimed");
  assert.equal(result.attempt.leaseGeneration, 1);
  assert.equal(result.safety.executed, false);
  assert.equal(result.safety.toolInvoked, false);
  const batch = fixture.statements.find(item => item.kind === "batch");
  assert.equal(batch.count, 2);
  const insert = fixture.statements.find(item => item.kind === "prepare" && item.sql.includes("INSERT INTO agent_orchestration_attempts"));
  assert.match(insert.sql, /MAX\(event_sequence\)/);
  assert.match(insert.sql, /status IN \('claimed', 'running'\)/);
  assert.match(insert.sql, /MAX\(attempt_number\)/);
});

test("rejects stale or unverified admission evidence before database mutation", async () => {
  const fixture = dbFixture();
  await assert.rejects(() => claimAgentOrchestrationTask(input({
    db: fixture.db,
    progressReadback: { ...progressReadback, tasks: [{ taskId: "diagnose", status: "running" }] }
  })), /currently planned task/);
  assert.equal(fixture.statements.some(item => item.kind === "batch"), false);
});

test("rejects invalid lease bounds and missing idempotency", async () => {
  const fixture = dbFixture();
  await assert.rejects(() => claimAgentOrchestrationTask(input({ db: fixture.db, leaseDurationMs: 1 })), /lease duration is invalid/);
  await assert.rejects(() => claimAgentOrchestrationTask(input({ db: fixture.db, idempotencyKey: " " })), /idempotencyKey is invalid/);
});

test("reuses an identical idempotent claim and rejects conflicting reuse", async () => {
  const fixture = dbFixture({ existing: storedAttempt });
  const result = await claimAgentOrchestrationTask(input({ db: fixture.db }));
  assert.equal(result.reused, true);
  assert.equal(result.attempt.attemptId, storedAttempt.attempt_id);
  const conflict = dbFixture({ existing: { ...storedAttempt, task_key: "other-task" } });
  await assert.rejects(() => claimAgentOrchestrationTask(input({ db: conflict.db })), /conflicts with a different task claim/);
});

test("reads a persisted attempt without changing it", async () => {
  const fixture = dbFixture({ stored: storedAttempt });
  const result = await getAgentOrchestrationAttempt({
    db: fixture.db, planId: "plan-claim-001", taskId: "diagnose",
    attemptId: storedAttempt.attempt_id
  });
  assert.equal(result.attemptId, storedAttempt.attempt_id);
  assert.equal(result.status, "claimed");
});
