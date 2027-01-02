import test from "node:test";
import assert from "node:assert/strict";

import {
  coordinateDurableTaskRecoveryBatch
} from "../src/agents/agent-task-recovery-coordinator.js";

const now = "2026-12-21T12:00:00.000Z";
const db = { prepare() { return {}; } };

function task(overrides = {}) {
  return {
    id: 1,
    agentId: "system_observer",
    status: "queued",
    recoveryState: "ready",
    leaseGeneration: 1,
    nextAttemptAt: null,
    ...overrides
  };
}

function harness(tasks) {
  const calls = { recover: [], execute: [] };
  return {
    calls,
    loadTask: async ({ taskId }) => tasks.get(taskId) ?? null,
    recoverExpired: async args => {
      calls.recover.push(args);
      return { recovered: true, decision: "reclaim_ready", nextAttemptAt: "2026-12-21T12:00:30.000Z" };
    },
    executeTask: async args => {
      calls.execute.push(args);
      return { executed: true };
    }
  };
}


async function coordinate(args) {
  return coordinateDurableTaskRecoveryBatch({
    verifyEvidence: async () => ({ verified: true }),
    ...args
  });
}

test("expired processing lease is classified but never executed in the same pass", async () => {
  const h = harness(new Map([[1, task({ status: "processing" })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now
  });
  assert.equal(result.results[0].action, "recovery_classified");
  assert.equal(h.calls.recover.length, 1);
  assert.equal(h.calls.execute.length, 0);
  assert.equal(result.automaticTriggerEnabled, false);
});

test("processing tasks outside ready recovery state are skipped before evidence or mutation", async () => {
  const h = harness(new Map([[1, task({ status: "processing", recoveryState: "awaiting_reconciliation" })]]));
  let evidenceChecks = 0;
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now,
    verifyEvidence: async () => { evidenceChecks += 1; return { verified: true }; }
  });
  assert.equal(result.results[0].action, "skipped");
  assert.equal(result.results[0].reason, "task_not_recovery_eligible");
  assert.equal(evidenceChecks, 0);
  assert.equal(h.calls.recover.length, 0);
  assert.equal(h.calls.execute.length, 0);
});

test("due retry_wait task is delegated to the existing allowlisted executor", async () => {
  const h = harness(new Map([[1, task({
    recoveryState: "retry_wait",
    nextAttemptAt: "2026-12-21T11:59:59.000Z"
  })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now
  });
  assert.equal(result.results[0].action, "execution_attempted");
  assert.equal(h.calls.execute.length, 1);
  assert.equal(h.calls.recover.length, 0);
});

test("future retry_wait task is deferred without invoking the executor", async () => {
  const h = harness(new Map([[1, task({
    recoveryState: "retry_wait",
    nextAttemptAt: "2026-12-21T12:00:01.000Z"
  })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now
  });
  assert.equal(result.results[0].reason, "retry_not_due");
  assert.equal(h.calls.execute.length, 0);
});

test("awaiting reconciliation task is never executed", async () => {
  const h = harness(new Map([[1, task({
    status: "failed",
    recoveryState: "awaiting_reconciliation"
  })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now
  });
  assert.equal(result.results[0].reason, "reconciliation_required");
  assert.equal(h.calls.execute.length, 0);
  assert.equal(h.calls.recover.length, 0);
});

test("stale lease generation is skipped before evidence checks or mutation", async () => {
  const h = harness(new Map([[1, task({ status: "processing", leaseGeneration: 8 })]]));
  let evidenceChecks = 0;
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 7 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now,
    verifyEvidence: async () => { evidenceChecks += 1; return { verified: true }; }
  });
  assert.equal(result.results[0].action, "skipped");
  assert.equal(result.results[0].reason, "lease_generation_changed");
  assert.equal(evidenceChecks, 0);
  assert.equal(h.calls.recover.length, 0);
  assert.equal(h.calls.execute.length, 0);
});

test("identity mismatch is skipped before any mutation", async () => {
  const h = harness(new Map([[1, task({ agentId: "technology_operator" })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now
  });
  assert.equal(result.results[0].reason, "task_identity_mismatch");
  assert.equal(h.calls.recover.length, 0);
  assert.equal(h.calls.execute.length, 0);
});

test("a preflight read failure prevents every recovery and execution mutation", async () => {
  const calls = { recover: 0, execute: 0 };
  let loads = 0;
  const loadTask = async ({ taskId }) => {
    loads += 1;
    if (taskId === 2) throw new Error("simulated task read failure");
    return task({ id: taskId, status: "processing" });
  };

  await assert.rejects(coordinate({
    db,
    candidates: [
      { taskId: 1, agentId: "system_observer", leaseGeneration: 1 },
      { taskId: 2, agentId: "system_observer", leaseGeneration: 1 }
    ],
    loadTask,
    recoverExpired: async () => { calls.recover += 1; return { recovered: true }; },
    executeTask: async () => { calls.execute += 1; return { executed: true }; },
    now
  }), /simulated task read failure/);

  assert.equal(loads, 2);
  assert.equal(calls.recover, 0);
  assert.equal(calls.execute, 0);
});

test("duplicate IDs and oversized batches are rejected before task loading", async () => {
  let loads = 0;
  const loadTask = async () => { loads += 1; return task(); };
  await assert.rejects(coordinate({
    db,
    candidates: [
      { taskId: 1, agentId: "system_observer", leaseGeneration: 1 },
      { taskId: 1, agentId: "system_observer", leaseGeneration: 1 }
    ],
    loadTask,
    now
  }), /duplicate task IDs/);
  await assert.rejects(coordinate({
    db,
    candidates: Array.from({ length: 3 }, (_, i) => ({ taskId: i + 1, agentId: "system_observer", leaseGeneration: 1 })),
    loadTask,
    maxBatchSize: 2,
    now
  }), /exceeds maxBatchSize/);
  assert.equal(loads, 0);
});

test("missing lease generation is rejected before task loading", async () => {
  let loads = 0;
  await assert.rejects(coordinate({
    db,
    candidates: [{ taskId: 1, agentId: "system_observer" }],
    loadTask: async () => { loads += 1; return task(); },
    now
  }), /candidate leaseGeneration must be a non-negative integer/);
  assert.equal(loads, 0);
});

test("invalid candidate list and unsafe batch bounds fail closed", async () => {
  await assert.rejects(coordinate({
    db, candidates: [{ taskId: 0, agentId: "system_observer" }],
    loadTask: async () => null, now
  }), /positive integer/);
  await assert.rejects(coordinate({
    db, candidates: [], loadTask: async () => null, maxBatchSize: 26, now
  }), /between 1 and 25/);
});

test("active lease classification cannot be followed by task execution", async () => {
  const h = harness(new Map([[1, task({ status: "processing" })]]));
  h.recoverExpired = async args => {
    h.calls.recover.push(args);
    return { recovered: false, reason: "lease_active" };
  };
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now
  });
  assert.equal(result.results[0].recovery.reason, "lease_active");
  assert.equal(h.calls.execute.length, 0);
});


test("resolved reconciliation evidence does not make a quarantined task executable", async () => {
  // Effect resolution is evidence-only: the task remains failed/awaiting_reconciliation.
  // The normal recovery coordinator must continue to ignore it, even after the
  // unknown effect has become reconciled_not_applied and its reconciliation lease
  // has been released.
  const h = harness(new Map([[1, task({
    status: "failed",
    recoveryState: "awaiting_reconciliation",
    reconciliationEffectState: "reconciled_not_applied",
    reconciliationLeaseToken: null
  })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now
  });
  assert.equal(result.results[0].action, "skipped");
  assert.equal(result.results[0].reason, "reconciliation_required");
  assert.equal(h.calls.execute.length, 0);
  assert.equal(h.calls.recover.length, 0);
});


test("both reconciled terminal outcomes remain quarantined from normal recovery", async () => {
  const tasks = new Map([
    [1, task({
      status: "failed",
      recoveryState: "awaiting_reconciliation",
      reconciliationEffectState: "reconciled_applied",
      reconciliationLeaseToken: null
    })],
    [2, task({
      id: 2,
      status: "failed",
      recoveryState: "awaiting_reconciliation",
      reconciliationEffectState: "reconciled_not_applied",
      reconciliationLeaseToken: null
    })]
  ]);
  const h = harness(tasks);
  const result = await coordinate({
    db,
    candidates: [
      { taskId: 1, agentId: "system_observer", leaseGeneration: 1 },
      { taskId: 2, agentId: "system_observer", leaseGeneration: 1 }
    ],
    loadTask: h.loadTask,
    recoverExpired: h.recoverExpired,
    executeTask: h.executeTask,
    now
  });
  assert.deepEqual(result.results.map(item => item.reason), [
    "reconciliation_required",
    "reconciliation_required"
  ]);
  assert.equal(h.calls.execute.length, 0);
  assert.equal(h.calls.recover.length, 0);
});


test("invalid recovery evidence blocks expired-lease classification", async () => {
  const h = harness(new Map([[1, task({ status: "processing" })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now,
    verifyEvidence: async () => ({ verified: false, issues: [{ code: "effect_event_chain_discontinuity" }] })
  });
  assert.equal(result.results[0].action, "skipped");
  assert.equal(result.results[0].reason, "recovery_evidence_invalid");
  assert.equal(h.calls.recover.length, 0);
  assert.equal(h.calls.execute.length, 0);
});

test("invalid recovery audit evidence blocks due retry execution", async () => {
  const h = harness(new Map([[1, task({
    recoveryState: "retry_wait",
    nextAttemptAt: "2026-12-21T11:59:59.000Z"
  })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now,
    verifyEvidence: async () => ({ verified: false, issues: [{ code: "recovery_state_missing_audit_evidence" }] })
  });
  assert.equal(result.results[0].action, "skipped");
  assert.equal(result.results[0].reason, "recovery_evidence_invalid");
  assert.equal(h.calls.execute.length, 0);
  assert.equal(h.calls.recover.length, 0);
});

test("unavailable recovery evidence verifier fails closed", async () => {
  const h = harness(new Map([[1, task({ status: "processing" })]]));
  const result = await coordinate({
    db, candidates: [{ taskId: 1, agentId: "system_observer", leaseGeneration: 1 }],
    loadTask: h.loadTask, recoverExpired: h.recoverExpired, executeTask: h.executeTask, now,
    verifyEvidence: async () => { throw new Error("private evidence query failure"); }
  });
  assert.equal(result.results[0].action, "skipped");
  assert.equal(result.results[0].reason, "recovery_evidence_unavailable");
  assert.equal(h.calls.recover.length, 0);
  assert.equal(h.calls.execute.length, 0);
});
