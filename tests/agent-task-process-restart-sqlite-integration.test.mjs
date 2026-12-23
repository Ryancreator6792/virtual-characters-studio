import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import {
  claimAgentTaskWithLease,
  checkpointAgentTaskLease,
  completeAgentTaskWithLease,
  recoverExpiredAgentTaskLease
} from "../src/agents/agent-task-lease-store.js";
import {
  getAgentTaskEffect,
  prepareAgentTaskEffect,
  transitionAgentTaskEffect
} from "../src/agents/agent-task-effect-journal-store.js";
import { getAgentTaskSideEffectOutcome } from "../src/agents/agent-task-side-effect-outcome.js";

const migration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);

const tokenA = "restart-worker-a-000000000000001";
const tokenB = "restart-worker-b-000000000000002";
const baseTime = Date.parse("2026-12-21T20:00:00.000Z");

function createDurableDatabase() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-durable-restart-"));
  const databasePath = path.join(directory, "stage-a1.sqlite");

  function open() {
    const sqlite = new DatabaseSync(databasePath);
    sqlite.exec("PRAGMA foreign_keys = ON;");
    const db = {
      prepare(sql) {
        let values = [];
        const statement = sqlite.prepare(sql);
        return {
          bind(...args) { values = args; return this; },
          async run() {
            const result = statement.run(...values);
            return { meta: { changes: Number(result.changes) } };
          },
          async first() { return statement.get(...values) ?? null; },
          async all() { return { results: statement.all(...values) }; }
        };
      }
    };
    return { db, sqlite };
  }

  const initial = open();
  initial.sqlite.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      project_id INTEGER,
      character_id INTEGER,
      content_id INTEGER,
      agent_role TEXT NOT NULL,
      task_type TEXT NOT NULL,
      input_data TEXT,
      output_data TEXT,
      status TEXT NOT NULL,
      priority INTEGER NOT NULL DEFAULT 5,
      attempts INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      recovery_state TEXT NOT NULL DEFAULT 'ready',
      lease_token TEXT,
      lease_generation INTEGER NOT NULL DEFAULT 0,
      lease_expires_at TEXT,
      heartbeat_at TEXT,
      next_attempt_at TEXT,
      stage_key TEXT,
      stage_version TEXT,
      checkpoint_json TEXT
    );

    INSERT INTO agent_tasks (
      id, agent_role, task_type, input_data, status, priority,
      attempts, created_at, recovery_state, lease_generation
    ) VALUES (
      1, 'scriptwriter', 'write_script', '{"topic":"restart-test"}',
      'queued', 5, 0, '2026-12-21T19:59:00.000Z', 'ready', 0
    );
  `);
  initial.sqlite.exec(migration);
  initial.sqlite.close();

  return {
    open,
    cleanup() {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  };
}

test("a safe interrupted task resumes its durable checkpoint after database reopen", async () => {
  const fixture = createDurableDatabase();
  let connection = fixture.open();

  try {
    const firstClaim = await claimAgentTaskWithLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      now: baseTime,
      leaseDurationMs: 1000,
      tokenFactory: () => tokenA
    });
    assert.equal(firstClaim.claimed, true);
    assert.equal(firstClaim.lease.generation, 1);

    const saved = await checkpointAgentTaskLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      leaseToken: tokenA,
      leaseGeneration: 1,
      stageKey: "draft",
      stageVersion: "1",
      checkpoint: { completedSections: ["hook"], outputRef: "draft://checkpoint-1" },
      now: baseTime + 500
    });
    assert.equal(saved.checkpointed, true);

    // Simulate abrupt process loss: close the only database connection.
    connection.sqlite.close();
    connection = fixture.open();

    const recovered = await recoverExpiredAgentTaskLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      now: baseTime + 2000,
      baseDelayMs: 1000,
      maxDelayMs: 1000,
      random: () => 0
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "reclaim_ready");
    assert.equal(recovered.retryScheduled, true);

    const secondClaim = await claimAgentTaskWithLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      now: baseTime + 2001,
      leaseDurationMs: 1000,
      tokenFactory: () => tokenB
    });
    assert.equal(secondClaim.claimed, true);
    assert.equal(secondClaim.lease.generation, 3);
    assert.deepEqual(secondClaim.task.checkpoint, {
      completedSections: ["hook"],
      outputRef: "draft://checkpoint-1"
    });
    assert.equal(secondClaim.task.stageKey, "draft");
    assert.equal(secondClaim.task.stageVersion, "1");

    await assert.rejects(
      () => completeAgentTaskWithLease({
        db: connection.db,
        taskId: 1,
        agentId: "scriptwriter",
        leaseToken: tokenA,
        leaseGeneration: 1,
        outputData: { result: "stale worker must not commit" },
        now: baseTime + 2002
      }),
      /lease is stale, expired, not owned/
    );

    const completed = await completeAgentTaskWithLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      leaseToken: tokenB,
      leaseGeneration: 3,
      outputData: { result: "resumed from checkpoint" },
      now: baseTime + 2003
    });
    assert.equal(completed.completed, true);
    assert.equal(completed.task.status, "completed");
    assert.deepEqual(completed.task.checkpoint, {
      completedSections: ["hook"],
      outputRef: "draft://checkpoint-1"
    });
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});

test("an interrupted dispatch remains quarantined for reconciliation after database reopen", async () => {
  const fixture = createDurableDatabase();
  let connection = fixture.open();

  try {
    const claimed = await claimAgentTaskWithLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      now: baseTime,
      leaseDurationMs: 1000,
      tokenFactory: () => tokenA
    });
    assert.equal(claimed.claimed, true);

    const effect = await prepareAgentTaskEffect({
      db: connection.db,
      taskId: 1,
      operationKey: "stage-draft:provider-call",
      operationType: "provider.request",
      requestFingerprint: "c".repeat(64),
      attemptGeneration: claimed.lease.generation,
      leaseToken: tokenA,
      provider: "test-provider",
      now: baseTime + 100
    });
    const dispatching = await transitionAgentTaskEffect({
      db: connection.db,
      taskId: 1,
      effectId: effect.effect.id,
      leaseToken: tokenA,
      leaseGeneration: claimed.lease.generation,
      expectedState: "prepared",
      nextState: "dispatching",
      now: baseTime + 200
    });
    assert.equal(dispatching.transitioned, true);

    // Simulate a provider that commits the external effect but whose response is lost.
    // This is deliberately local and synthetic: no real provider or network is called.
    let providerRequestCount = 0;
    const providerSideEffects = new Map();
    const syntheticProvider = {
      async submit({ operationKey, payload }) {
        providerRequestCount += 1;
        providerSideEffects.set(operationKey, { payload, committed: true });
        throw new Error("synthetic response lost after provider commit");
      }
    };
    await assert.rejects(
      () => syntheticProvider.submit({
        operationKey: "stage-draft:provider-call",
        payload: { draft: "synthetic accepted content" }
      }),
      /response lost after provider commit/
    );
    assert.equal(providerRequestCount, 1);
    assert.equal(providerSideEffects.size, 1);

    // The process disappears after provider acceptance but before VCS records a result.
    connection.sqlite.close();
    connection = fixture.open();

    const recovered = await recoverExpiredAgentTaskLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      now: baseTime + 2000,
      random: () => 0
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "awaiting_reconciliation");
    assert.equal(recovered.retryScheduled, false);
    assert.equal(recovered.sideEffectOutcome, "unknown");
    assert.equal(recovered.unresolvedEffectCount, 1);

    const blockedClaim = await claimAgentTaskWithLease({
      db: connection.db,
      taskId: 1,
      agentId: "scriptwriter",
      now: baseTime + 3000,
      leaseDurationMs: 1000,
      tokenFactory: () => tokenB
    });
    assert.equal(blockedClaim.claimed, false);
    assert.equal(blockedClaim.task.status, "failed");
    assert.equal(blockedClaim.task.recoveryState, "awaiting_reconciliation");

    // Recovery must not dispatch again while the provider outcome is ambiguous.
    assert.equal(providerRequestCount, 1);
    assert.equal(providerSideEffects.size, 1);
    assert.deepEqual(providerSideEffects.get("stage-draft:provider-call"), {
      payload: { draft: "synthetic accepted content" },
      committed: true
    });

    // A dedicated reconciliation lease is granted by this SQLite test fixture.
    // This does not exercise or activate a production claim path.
    const reconciliationGeneration = claimed.lease.generation + 2;
    const leaseAdoption = connection.sqlite.prepare(`
      UPDATE agent_tasks
      SET status = 'processing', recovery_state = 'ready',
          lease_token = ?, lease_generation = ?,
          lease_expires_at = ?, heartbeat_at = ?
      WHERE id = ? AND status = 'failed'
    `).run(
      tokenB,
      reconciliationGeneration,
      new Date(baseTime + 10000).toISOString(),
      new Date(baseTime + 3001).toISOString(),
      1
    );
    assert.equal(Number(leaseAdoption.changes), 1);
    const adoptedTask = connection.sqlite.prepare(
      "SELECT status, lease_token, lease_generation, lease_expires_at FROM agent_tasks WHERE id = ?"
    ).get(1);
    assert.equal(adoptedTask.status, "processing");
    assert.equal(adoptedTask.lease_token, tokenB);
    assert.equal(adoptedTask.lease_generation, reconciliationGeneration);

    let providerLookupCount = 0;
    const reconciliationProvider = {
      async lookupByOperationKey(operationKey) {
        providerLookupCount += 1;
        const existing = providerSideEffects.get(operationKey);
        return existing?.committed
          ? { status: "applied", operationId: "synthetic-provider-operation-1" }
          : { status: "not_found" };
      }
    };
    const providerStatus = await reconciliationProvider.lookupByOperationKey(
      "stage-draft:provider-call"
    );
    assert.deepEqual(providerStatus, {
      status: "applied",
      operationId: "synthetic-provider-operation-1"
    });

    const leaseProof = connection.sqlite.prepare(`
      SELECT status, lease_token, lease_generation, lease_expires_at,
             CASE WHEN lease_expires_at > ? THEN 1 ELSE 0 END AS lease_is_live
      FROM agent_tasks WHERE id = ?
    `).get(new Date(baseTime + 4000).toISOString(), 1);
    const effectProof = connection.sqlite.prepare(`
      SELECT state, attempt_generation, last_lease_generation
      FROM agent_task_effects WHERE id = ?
    `).get(effect.effect.id);
    assert.equal(leaseProof.status, "processing");
    assert.equal(leaseProof.lease_token, tokenB);
    assert.equal(leaseProof.lease_generation, reconciliationGeneration);
    assert.equal(leaseProof.lease_expires_at, new Date(baseTime + 10000).toISOString());
    assert.equal(leaseProof.lease_is_live, 1);
    assert.equal(effectProof.state, "dispatching");
    assert.equal(effectProof.attempt_generation, claimed.lease.generation);
    assert.ok(effectProof.last_lease_generation <= reconciliationGeneration);

    // Recovery adopts the ambiguous dispatch as unknown under the new fenced lease.
    const markedUnknown = await transitionAgentTaskEffect({
      db: connection.db,
      taskId: 1,
      effectId: effect.effect.id,
      leaseToken: tokenB,
      leaseGeneration: reconciliationGeneration,
      expectedState: "dispatching",
      nextState: "unknown",
      now: baseTime + 3900
    });
    assert.equal(markedUnknown.transitioned, true);
    assert.equal(markedUnknown.effect.state, "unknown");

    const reconciled = await transitionAgentTaskEffect({
      db: connection.db,
      taskId: 1,
      effectId: effect.effect.id,
      leaseToken: tokenB,
      leaseGeneration: reconciliationGeneration,
      expectedState: "unknown",
      nextState: "reconciled_applied",
      providerOperationId: providerStatus.operationId,
      now: baseTime + 4000
    });
    assert.equal(reconciled.transitioned, true);
    assert.equal(reconciled.effect.state, "reconciled_applied");
    assert.equal(reconciled.effect.attemptGeneration, 1);
    assert.equal(reconciled.effect.lastLeaseGeneration, reconciliationGeneration);

    const persistedEffect = await getAgentTaskEffect({
      db: connection.db,
      taskId: 1,
      operationKey: "stage-draft:provider-call"
    });
    assert.equal(persistedEffect.state, "reconciled_applied");
    assert.equal(persistedEffect.providerOperationId, "synthetic-provider-operation-1");

    const outcome = await getAgentTaskSideEffectOutcome({
      db: connection.db,
      taskId: 1
    });
    assert.equal(outcome.outcome, "applied");
    assert.equal(outcome.unresolvedEffectCount, 0);

    const events = await connection.db.prepare(`
      SELECT from_state, to_state, attempt_generation
      FROM agent_task_effect_events
      WHERE task_id = ?
      ORDER BY rowid ASC
    `).bind(1).all();
    assert.deepEqual(events.results.map(({ from_state, to_state, attempt_generation }) => ({
      from_state, to_state, attempt_generation
    })), [
      { from_state: null, to_state: "prepared", attempt_generation: 1 },
      { from_state: "prepared", to_state: "dispatching", attempt_generation: 1 },
      { from_state: "dispatching", to_state: "unknown", attempt_generation: reconciliationGeneration },
      { from_state: "unknown", to_state: "reconciled_applied", attempt_generation: reconciliationGeneration }
    ]);

    // A status lookup resolves the ambiguity without a second provider submission.
    assert.equal(providerLookupCount, 1);
    assert.equal(providerRequestCount, 1);
    assert.equal(providerSideEffects.size, 1);
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("concurrent worker checkpoint and completion preserve one atomic task row", async () => {
  const fixture = createDurableDatabase();
  const workerA = fixture.open();
  const workerB = fixture.open();

  try {
    const claimed = await claimAgentTaskWithLease({
      db: workerA.db,
      taskId: 1,
      agentId: "scriptwriter",
      now: baseTime,
      leaseDurationMs: 60000,
      tokenFactory: () => tokenA
    });
    assert.equal(claimed.claimed, true);

    const checkpointA = {
      completedSections: ["hook", "outline"],
      writer: "worker-a"
    };
    const checkpointB = {
      completedSections: ["hook", "outline", "draft"],
      writer: "worker-b"
    };

    const [saveA, saveB, completion] = await Promise.all([
      checkpointAgentTaskLease({
        db: workerA.db,
        taskId: 1,
        agentId: "scriptwriter",
        leaseToken: tokenA,
        leaseGeneration: claimed.lease.generation,
        stageKey: "draft-a",
        stageVersion: "1",
        checkpoint: checkpointA,
        now: baseTime + 100
      }),
      checkpointAgentTaskLease({
        db: workerB.db,
        taskId: 1,
        agentId: "scriptwriter",
        leaseToken: tokenA,
        leaseGeneration: claimed.lease.generation,
        stageKey: "draft-b",
        stageVersion: "1",
        checkpoint: checkpointB,
        now: baseTime + 101
      }),
      completeAgentTaskWithLease({
        db: workerA.db,
        taskId: 1,
        agentId: "scriptwriter",
        leaseToken: tokenA,
        leaseGeneration: claimed.lease.generation,
        outputData: { result: "completed" },
        now: baseTime + 102
      })
    ]);

    assert.equal(completion.completed, true);
    assert.equal(saveA.checkpointed, true);
    assert.equal(saveB.checkpointed, true);
    assert.equal(completion.task.status, "completed");
    assert.ok(
      JSON.stringify(completion.task.checkpoint) === JSON.stringify(checkpointA) ||
      JSON.stringify(completion.task.checkpoint) === JSON.stringify(checkpointB)
    );
    assert.ok(["draft-a", "draft-b"].includes(completion.task.stageKey));

    const lateCheckpoint = await checkpointAgentTaskLease({
      db: workerB.db,
      taskId: 1,
      agentId: "scriptwriter",
      leaseToken: tokenA,
      leaseGeneration: claimed.lease.generation,
      stageKey: "late-write",
      stageVersion: "1",
      checkpoint: { corrupted: true },
      now: baseTime + 103
    });
    assert.equal(lateCheckpoint.checkpointed, false);

    const finalRow = await workerB.db.prepare(
      "SELECT status, checkpoint_json, stage_key FROM agent_tasks WHERE id = ?"
    ).bind(1).first();
    assert.equal(finalRow.status, "completed");
    assert.ok(
      finalRow.checkpoint_json === JSON.stringify(checkpointA) ||
      finalRow.checkpoint_json === JSON.stringify(checkpointB)
    );
    assert.ok(["draft-a", "draft-b"].includes(finalRow.stage_key));
  } finally {
    workerA.sqlite.close();
    workerB.sqlite.close();
    fixture.cleanup();
  }
});


test("expired lease after reconciled-applied survives restart without automatic retry", async () => {
  const fixture = createDurableDatabase();
  let connection = fixture.open();
  try {
    const claimed = await claimAgentTaskWithLease({
      db: connection.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 1000, tokenFactory: () => tokenA
    });
    assert.equal(claimed.claimed, true);
    const effect = await prepareAgentTaskEffect({
      db: connection.db, taskId: 1,
      operationKey: "restart:reconciled-applied",
      operationType: "provider.request",
      requestFingerprint: "d".repeat(64),
      attemptGeneration: claimed.lease.generation,
      leaseToken: tokenA, provider: "synthetic-provider",
      now: baseTime + 100
    });
    for (const [expectedState, nextState, offset, extra] of [
      ["prepared", "dispatching", 200, {}],
      ["dispatching", "unknown", 300, {}],
      ["unknown", "reconciled_applied", 400, {
        providerOperationId: "synthetic-applied-after-restart"
      }]
    ]) {
      const transition = await transitionAgentTaskEffect({
        db: connection.db, taskId: 1, effectId: effect.effect.id,
        leaseToken: tokenA, leaseGeneration: claimed.lease.generation,
        expectedState, nextState, now: baseTime + offset, ...extra
      });
      assert.equal(transition.transitioned, true);
    }

    connection.sqlite.close();
    connection = fixture.open();
    const recovered = await recoverExpiredAgentTaskLease({
      db: connection.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime + 2000, random: () => 0
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "awaiting_reconciliation");
    assert.equal(recovered.retryScheduled, false);
    assert.equal(recovered.sideEffectOutcome, "applied");
    assert.equal(recovered.task.status, "failed");
    assert.equal(recovered.task.recoveryState, "awaiting_reconciliation");
    assert.equal((await getAgentTaskEffect({
      db: connection.db, taskId: 1,
      operationKey: "restart:reconciled-applied"
    })).state, "reconciled_applied");

    const blocked = await claimAgentTaskWithLease({
      db: connection.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime + 3000, leaseDurationMs: 1000,
      tokenFactory: () => tokenB
    });
    assert.equal(blocked.claimed, false);
    assert.equal(blocked.task.recoveryState, "awaiting_reconciliation");
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});

test("expired lease after reconciled-not-applied survives restart and safely resumes", async () => {
  const fixture = createDurableDatabase();
  let connection = fixture.open();
  try {
    const claimed = await claimAgentTaskWithLease({
      db: connection.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 1000, tokenFactory: () => tokenA
    });
    assert.equal(claimed.claimed, true);
    const effect = await prepareAgentTaskEffect({
      db: connection.db, taskId: 1,
      operationKey: "restart:reconciled-not-applied",
      operationType: "provider.request",
      requestFingerprint: "e".repeat(64),
      attemptGeneration: claimed.lease.generation,
      leaseToken: tokenA, provider: "synthetic-provider",
      now: baseTime + 100
    });
    for (const [expectedState, nextState, offset] of [
      ["prepared", "dispatching", 200],
      ["dispatching", "unknown", 300],
      ["unknown", "reconciled_not_applied", 400]
    ]) {
      const transition = await transitionAgentTaskEffect({
        db: connection.db, taskId: 1, effectId: effect.effect.id,
        leaseToken: tokenA, leaseGeneration: claimed.lease.generation,
        expectedState, nextState, now: baseTime + offset
      });
      assert.equal(transition.transitioned, true);
    }

    connection.sqlite.close();
    connection = fixture.open();
    const recovered = await recoverExpiredAgentTaskLease({
      db: connection.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime + 2000, random: () => 0
    });
    assert.equal(recovered.recovered, true);
    assert.equal(recovered.decision, "reclaim_ready");
    assert.equal(recovered.retryScheduled, true);
    assert.equal(recovered.sideEffectOutcome, "not_applied");
    assert.equal(recovered.task.status, "queued");
    assert.equal(recovered.task.recoveryState, "retry_wait");
    assert.equal((await getAgentTaskEffect({
      db: connection.db, taskId: 1,
      operationKey: "restart:reconciled-not-applied"
    })).state, "reconciled_not_applied");

    const resumed = await claimAgentTaskWithLease({
      db: connection.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime + 2001, leaseDurationMs: 1000,
      tokenFactory: () => tokenB
    });
    assert.equal(resumed.claimed, true);
    assert.equal(resumed.task.status, "processing");
    assert.equal(resumed.lease.generation, claimed.lease.generation + 2);
    assert.equal((await getAgentTaskEffect({
      db: connection.db, taskId: 1,
      operationKey: "restart:reconciled-not-applied"
    })).state, "reconciled_not_applied");
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("concurrent recovery after restart schedules one retry for reconciled-not-applied effect", async () => {
  const fixture = createDurableDatabase();
  let setup = fixture.open();
  let recoveryA;
  let recoveryB;
  try {
    const claimed = await claimAgentTaskWithLease({
      db: setup.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 1000, tokenFactory: () => tokenA
    });
    assert.equal(claimed.claimed, true);
    const effect = await prepareAgentTaskEffect({
      db: setup.db, taskId: 1,
      operationKey: "restart:concurrent-reconciled-not-applied",
      operationType: "provider.request",
      requestFingerprint: "f".repeat(64),
      attemptGeneration: claimed.lease.generation,
      leaseToken: tokenA, provider: "synthetic-provider",
      now: baseTime + 100
    });
    for (const [expectedState, nextState, offset] of [
      ["prepared", "dispatching", 200],
      ["dispatching", "unknown", 300],
      ["unknown", "reconciled_not_applied", 400]
    ]) {
      const transition = await transitionAgentTaskEffect({
        db: setup.db, taskId: 1, effectId: effect.effect.id,
        leaseToken: tokenA, leaseGeneration: claimed.lease.generation,
        expectedState, nextState, now: baseTime + offset
      });
      assert.equal(transition.transitioned, true);
    }

    setup.sqlite.close();
    setup = null;
    recoveryA = fixture.open();
    recoveryB = fixture.open();

    const results = await Promise.all([
      recoverExpiredAgentTaskLease({
        db: recoveryA.db, taskId: 1, agentId: "scriptwriter",
        now: baseTime + 2000, random: () => 0
      }),
      recoverExpiredAgentTaskLease({
        db: recoveryB.db, taskId: 1, agentId: "scriptwriter",
        now: baseTime + 2000, random: () => 0
      })
    ]);

    assert.equal(results.filter((result) => result.recovered).length, 1);
    assert.equal(results.filter((result) => !result.recovered).length, 1);
    const winner = results.find((result) => result.recovered);
    const loser = results.find((result) => !result.recovered);
    assert.equal(winner.decision, "reclaim_ready");
    assert.equal(winner.retryScheduled, true);
    assert.equal(winner.sideEffectOutcome, "not_applied");
    assert.equal(loser.reason, "lease_changed_or_already_recovered");
    assert.equal(winner.task.status, "queued");
    assert.equal(winner.task.recoveryState, "retry_wait");
    assert.equal(winner.task.leaseGeneration, claimed.lease.generation + 1);

    const persisted = await getAgentTaskEffect({
      db: recoveryA.db, taskId: 1,
      operationKey: "restart:concurrent-reconciled-not-applied"
    });
    assert.equal(persisted.state, "reconciled_not_applied");

    const resumed = await claimAgentTaskWithLease({
      db: recoveryB.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime + 2001, leaseDurationMs: 1000,
      tokenFactory: () => tokenB
    });
    assert.equal(resumed.claimed, true);
    assert.equal(resumed.lease.generation, claimed.lease.generation + 2);
    assert.equal((await getAgentTaskEffect({
      db: recoveryA.db, taskId: 1,
      operationKey: "restart:concurrent-reconciled-not-applied"
    })).state, "reconciled_not_applied");
  } finally {
    try { setup?.sqlite.close(); } catch {}
    try { recoveryA?.sqlite.close(); } catch {}
    try { recoveryB?.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});


test("concurrent recovery after restart quarantines reconciled-applied effect exactly once", async () => {
  const fixture = createDurableDatabase();
  let setup = fixture.open();
  let recoveryA;
  let recoveryB;
  try {
    const claimed = await claimAgentTaskWithLease({
      db: setup.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 1000, tokenFactory: () => tokenA
    });
    assert.equal(claimed.claimed, true);
    const effect = await prepareAgentTaskEffect({
      db: setup.db, taskId: 1,
      operationKey: "restart:concurrent-reconciled-applied",
      operationType: "provider.request",
      requestFingerprint: "a".repeat(64),
      attemptGeneration: claimed.lease.generation,
      leaseToken: tokenA, provider: "synthetic-provider",
      now: baseTime + 100
    });
    for (const [expectedState, nextState, offset, extra] of [
      ["prepared", "dispatching", 200, {}],
      ["dispatching", "unknown", 300, {}],
      ["unknown", "reconciled_applied", 400, {
        providerOperationId: "synthetic-concurrent-applied-operation"
      }]
    ]) {
      const transition = await transitionAgentTaskEffect({
        db: setup.db, taskId: 1, effectId: effect.effect.id,
        leaseToken: tokenA, leaseGeneration: claimed.lease.generation,
        expectedState, nextState, now: baseTime + offset, ...extra
      });
      assert.equal(transition.transitioned, true);
    }

    setup.sqlite.close();
    setup = null;
    recoveryA = fixture.open();
    recoveryB = fixture.open();

    const results = await Promise.all([
      recoverExpiredAgentTaskLease({
        db: recoveryA.db, taskId: 1, agentId: "scriptwriter",
        now: baseTime + 2000, random: () => 0
      }),
      recoverExpiredAgentTaskLease({
        db: recoveryB.db, taskId: 1, agentId: "scriptwriter",
        now: baseTime + 2000, random: () => 0
      })
    ]);

    assert.equal(results.filter((result) => result.recovered).length, 1);
    assert.equal(results.filter((result) => !result.recovered).length, 1);
    const winner = results.find((result) => result.recovered);
    const loser = results.find((result) => !result.recovered);
    assert.equal(winner.decision, "awaiting_reconciliation");
    assert.equal(winner.retryScheduled, false);
    assert.equal(winner.sideEffectOutcome, "applied");
    assert.equal(loser.reason, "lease_changed_or_already_recovered");
    assert.equal(winner.task.status, "failed");
    assert.equal(winner.task.recoveryState, "awaiting_reconciliation");
    assert.equal(winner.task.leaseGeneration, claimed.lease.generation + 1);

    const persisted = await getAgentTaskEffect({
      db: recoveryA.db, taskId: 1,
      operationKey: "restart:concurrent-reconciled-applied"
    });
    assert.equal(persisted.state, "reconciled_applied");
    assert.equal(persisted.providerOperationId, "synthetic-concurrent-applied-operation");

    const blocked = await claimAgentTaskWithLease({
      db: recoveryB.db, taskId: 1, agentId: "scriptwriter",
      now: baseTime + 2001, leaseDurationMs: 1000,
      tokenFactory: () => tokenB
    });
    assert.equal(blocked.claimed, false);
    assert.equal(blocked.task.status, "failed");
    assert.equal(blocked.task.recoveryState, "awaiting_reconciliation");
    assert.equal((await getAgentTaskEffect({
      db: recoveryA.db, taskId: 1,
      operationKey: "restart:concurrent-reconciled-applied"
    })).state, "reconciled_applied");
  } finally {
    try { setup?.sqlite.close(); } catch {}
    try { recoveryA?.sqlite.close(); } catch {}
    try { recoveryB?.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});
