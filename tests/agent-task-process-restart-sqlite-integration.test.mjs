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
  prepareAgentTaskEffect,
  transitionAgentTaskEffect
} from "../src/agents/agent-task-effect-journal-store.js";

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
  initial.sqlite.exec(\`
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
  \`);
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
      /lease is stale, expired, or not owned/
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

    // The process disappears after durable dispatch intent, before a result is recorded.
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
  } finally {
    try { connection.sqlite.close(); } catch {}
    fixture.cleanup();
  }
});
