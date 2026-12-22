import test from "node:test";
import assert from "node:assert/strict";

import {
  validateDurableTaskRecoveryDryRun
} from "../src/agents/agent-task-recovery-dry-run-validator.js";

const now = "2026-12-22T00:00:00.000Z";
function createDb(rows) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      assert.match(sql, /^\s*SELECT\s/i);
      assert.doesNotMatch(sql, /\b(UPDATE|INSERT|DELETE|REPLACE)\b/i);
      return {
        bind(id) {
          return { async first() { calls.push(id); return rows[id] ?? null; } };
        }
      };
    }
  };
}

test("dry run classifies candidates without mutation or execution hooks", async () => {
  const db = createDb({
    1: { id: 1, agent_role: "system_observer", status: "processing", recovery_state: null, lease_expires_at: "2026-12-21T23:00:00.000Z" },
    2: { id: 2, agent_role: "system_observer", status: "queued", recovery_state: "retry_wait", next_attempt_at: "2026-12-21T23:30:00.000Z" },
    3: { id: 3, agent_role: "system_observer", status: "queued", recovery_state: "retry_wait", next_attempt_at: "2026-12-22T01:00:00.000Z" },
    4: { id: 4, agent_role: "system_observer", status: "failed", recovery_state: "awaiting_reconciliation" }
  });
  const result = await validateDurableTaskRecoveryDryRun({
    db,
    now,
    candidates: [1, 2, 3, 4].map(taskId => ({ taskId, agentId: "system_observer" }))
  });

  assert.deepEqual(result.results.map(item => item.decision), [
    "requires_recovery_classification",
    "eligible_for_executor_preflight",
    "defer",
    "skip"
  ]);
  assert.equal(result.databaseMutations, false);
  assert.equal(result.coordinatorInvoked, false);
  assert.equal(result.executorInvoked, false);
  assert.equal(result.automaticTriggerEnabled, false);
  assert.deepEqual(db.calls, [1, 2, 3, 4]);
});

test("dry run fails closed for identity mismatch and missing task", async () => {
  const db = createDb({
    1: { id: 1, agent_role: "other_agent", status: "queued", recovery_state: "retry_wait" }
  });
  const result = await validateDurableTaskRecoveryDryRun({
    db,
    now,
    candidates: [
      { taskId: 1, agentId: "system_observer" },
      { taskId: 2, agentId: "system_observer" }
    ]
  });
  assert.deepEqual(result.results.map(item => item.reason), [
    "task_identity_mismatch",
    "task_not_found"
  ]);
});

test("dry run rejects invalid, duplicate, or oversized candidate batches", async () => {
  const db = createDb({});
  await assert.rejects(validateDurableTaskRecoveryDryRun({ db, candidates: [{ taskId: 0, agentId: "system_observer" }] }), /positive integer/);
  await assert.rejects(validateDurableTaskRecoveryDryRun({ db, candidates: [
    { taskId: 1, agentId: "system_observer" },
    { taskId: 1, agentId: "system_observer" }
  ] }), /duplicate task IDs/);
  await assert.rejects(validateDurableTaskRecoveryDryRun({ db, maxBatchSize: 1, candidates: [
    { taskId: 1, agentId: "system_observer" },
    { taskId: 2, agentId: "system_observer" }
  ] }), /exceeds maxBatchSize/);
});

test("dry run rejects invalid time and batch limits", async () => {
  const db = createDb({});
  await assert.rejects(validateDurableTaskRecoveryDryRun({ db, now: "invalid", candidates: [] }), /valid timestamp/);
  await assert.rejects(validateDurableTaskRecoveryDryRun({ db, maxBatchSize: 26, candidates: [] }), /between 1 and 25/);
});
