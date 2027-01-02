import test from "node:test";
import assert from "node:assert/strict";

import {
  runDurableTaskRecoveryPass
} from "../src/agents/agent-task-recovery-pass.js";

const db = { prepare() { return {}; } };
const now = "2026-12-21T12:00:00.000Z";
const scan = {
  observedAt: now,
  count: 1,
  limit: 10,
  candidates: [{
    taskId: 17,
    agentId: "system_observer",
    leaseGeneration: 2,
    status: "queued",
    recoveryState: "retry_wait",
    reason: "retry_due",
    priority: 5,
    createdAt: "2026-12-21T11:00:00.000Z",
    dueAt: "2026-12-21T11:59:00.000Z"
  }]
};

test("default preview mode scans candidates without invoking coordinator", async () => {
  const calls = { scan: 0, coordinate: 0 };
  const result = await runDurableTaskRecoveryPass({
    db,
    now,
    scanCandidates: async args => { calls.scan += 1; assert.equal(args.limit, 10); return scan; },
    coordinateBatch: async () => { calls.coordinate += 1; }
  });

  assert.equal(result.mode, "preview");
  assert.equal(result.candidateCount, 1);
  assert.equal(result.recoveryInvoked, false);
  assert.equal(result.automaticTriggerEnabled, false);
  assert.equal(result.candidates[0].taskId, 17);
  assert.deepEqual(calls, { scan: 1, coordinate: 0 });
});

test("recover mode requires trusted task loader and handler registry before scanning", async () => {
  let scans = 0;
  await assert.rejects(runDurableTaskRecoveryPass({
    db,
    now,
    mode: "recover",
    scanCandidates: async () => { scans += 1; return scan; }
  }), /trusted loadTask and handlers/);
  assert.equal(scans, 0);
});

test("explicit recover mode passes only candidate identity to coordinator", async () => {
  let received;
  const result = await runDurableTaskRecoveryPass({
    db,
    now,
    mode: "recover",
    loadTask: async () => null,
    handlers: {},
    scanCandidates: async () => scan,
    coordinateBatch: async args => {
      received = args;
      return { processed: 1, batchSize: 1, automaticTriggerEnabled: false, results: [] };
    }
  });

  assert.equal(result.recoveryInvoked, true);
  assert.equal(result.automaticTriggerEnabled, false);
  assert.deepEqual(received.candidates, [{ taskId: 17, agentId: "system_observer", leaseGeneration: 2 }]);
  assert.equal(received.maxBatchSize, 10);
  assert.equal(received.now, now);
});

test("invalid mode, limits, and oversized scanner responses fail closed", async () => {
  await assert.rejects(runDurableTaskRecoveryPass({ db, mode: "automatic" }), /mode must be/);
  await assert.rejects(runDurableTaskRecoveryPass({ db, limit: 26 }), /between 1 and 25/);
  await assert.rejects(runDurableTaskRecoveryPass({
    db,
    limit: 1,
    scanCandidates: async () => ({ ...scan, candidates: [scan.candidates[0], scan.candidates[0]] })
  }), /exceeded the requested limit/);
});
