import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  claimAgentTaskWithLease,
  completeAgentTaskWithLease,
  scheduleAgentTaskRetryWithLease
} from "../src/agents/agent-task-lease-store.js";
import {
  prepareAgentTaskEffect,
  transitionAgentTaskEffect
} from "../src/agents/agent-task-effect-journal-store.js";

const migration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);
const token = "retry-race-worker-token-000000001";
const baseTime = Date.parse("2026-12-21T21:00:00.000Z");

function createDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(`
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
      1, 'scriptwriter', 'write_script', '{"topic":"retry-race"}',
      'queued', 5, 0, '2026-12-21T20:59:00.000Z', 'ready', 0
    );
  `);
  sqlite.exec(migration);

  function adapter() {
    return {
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
  }

  return { sqlite, db: adapter(), adapter };
}

test("active retry rechecks journal state atomically after a concurrent dispatch transition", async () => {
  const { sqlite, db, adapter } = createDatabase();
  try {
    const claimed = await claimAgentTaskWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 60000, tokenFactory: () => token
    });
    assert.equal(claimed.claimed, true);

    const effect = await prepareAgentTaskEffect({
      db, taskId: 1, operationKey: "draft:external-call",
      operationType: "provider.request", requestFingerprint: "e".repeat(64),
      attemptGeneration: claimed.lease.generation, leaseToken: token,
      provider: "synthetic-provider", now: baseTime + 100
    });
    assert.equal(effect.effect.state, "prepared");

    // Inject the competing, valid prepared -> dispatching transition after
    // retry has read the journal but immediately before its UPDATE executes.
    let injected = false;
    const racingDb = {
      prepare(sql) {
        const statement = db.prepare(sql);
        let values = [];
        return {
          bind(...args) { values = args; statement.bind(...args); return this; },
          async run() {
            if (!injected &&
                /UPDATE agent_tasks/i.test(sql) &&
                /status = 'queued'/i.test(sql) &&
                /recovery_state = 'retry_wait'/i.test(sql)) {
              injected = true;
              const dispatched = await transitionAgentTaskEffect({
                db, taskId: 1, effectId: effect.effect.id,
                leaseToken: token, leaseGeneration: claimed.lease.generation,
                expectedState: "prepared", nextState: "dispatching",
                now: baseTime + 400
              });
              assert.equal(dispatched.transitioned, true);
            }
            return statement.run();
          },
          async first() { return statement.first(); },
          async all() { return statement.all(); }
        };
      }
    };

    await assert.rejects(() => scheduleAgentTaskRetryWithLease({
      db: racingDb, taskId: 1, agentId: "scriptwriter",
      leaseToken: token, leaseGeneration: claimed.lease.generation,
      errorMessage: "synthetic transient interruption",
      now: baseTime + 300, baseDelayMs: 1000, maxDelayMs: 1000,
      random: () => 0
    }), /side-effect journal became unsafe/);

    assert.equal(injected, true);
    const task = sqlite.prepare(
      "SELECT status, recovery_state, lease_token, lease_generation FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(task.status, "processing");
    assert.equal(task.recovery_state, "ready");
    assert.equal(task.lease_token, token);
    assert.equal(task.lease_generation, claimed.lease.generation);

    const persistedEffect = sqlite.prepare(
      "SELECT state FROM agent_task_effects WHERE id = ?"
    ).get(effect.effect.id);
    assert.equal(persistedEffect.state, "dispatching");
  } finally {
    sqlite.close();
  }
});


test("task completion is atomically blocked when a concurrent side-effect dispatch is unresolved", async () => {
  const { sqlite, db } = createDatabase();
  try {
    const claimed = await claimAgentTaskWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 60000, tokenFactory: () => token
    });
    assert.equal(claimed.claimed, true);

    const effect = await prepareAgentTaskEffect({
      db, taskId: 1, operationKey: "draft:completion-race",
      operationType: "provider.request", requestFingerprint: "f".repeat(64),
      attemptGeneration: claimed.lease.generation, leaseToken: token,
      provider: "synthetic-provider", now: baseTime + 100
    });
    assert.equal(effect.effect.state, "prepared");

    let injected = false;
    const racingDb = {
      prepare(sql) {
        const statement = db.prepare(sql);
        return {
          bind(...args) { statement.bind(...args); return this; },
          async run() {
            if (!injected &&
                /UPDATE agent_tasks/i.test(sql) &&
                /status = 'completed'/i.test(sql)) {
              injected = true;
              const dispatched = await transitionAgentTaskEffect({
                db, taskId: 1, effectId: effect.effect.id,
                leaseToken: token, leaseGeneration: claimed.lease.generation,
                expectedState: "prepared", nextState: "dispatching",
                now: baseTime + 300
              });
              assert.equal(dispatched.transitioned, true);
            }
            return statement.run();
          },
          async first() { return statement.first(); },
          async all() { return statement.all(); }
        };
      }
    };

    await assert.rejects(() => completeAgentTaskWithLease({
      db: racingDb, taskId: 1, agentId: "scriptwriter",
      leaseToken: token, leaseGeneration: claimed.lease.generation,
      outputData: { result: "synthetic" }, now: baseTime + 400
    }), /side-effect journal has unresolved effects/);

    assert.equal(injected, true);
    const task = sqlite.prepare(
      "SELECT status, lease_token, lease_generation FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(task.status, "processing");
    assert.equal(task.lease_token, token);
    assert.equal(task.lease_generation, claimed.lease.generation);

    const persistedEffect = sqlite.prepare(
      "SELECT state FROM agent_task_effects WHERE id = ?"
    ).get(effect.effect.id);
    assert.equal(persistedEffect.state, "dispatching");
  } finally {
    sqlite.close();
  }
});


test("reconciled applied effects remain non-retryable after owner confirmation", async () => {
  const { sqlite, db } = createDatabase();
  try {
    const claimed = await claimAgentTaskWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 60000, tokenFactory: () => token
    });
    assert.equal(claimed.claimed, true);
    const effect = await prepareAgentTaskEffect({
      db, taskId: 1, operationKey: "draft:confirmed-applied",
      operationType: "provider.request", requestFingerprint: "a".repeat(64),
      attemptGeneration: claimed.lease.generation, leaseToken: token,
      provider: "synthetic-provider", now: baseTime + 100
    });
    for (const [expectedState, nextState, offset, extra] of [
      ["prepared", "dispatching", 200, {}],
      ["dispatching", "unknown", 300, {}],
      ["unknown", "reconciled_applied", 400, { providerOperationId: "synthetic-op-applied" }]
    ]) {
      const result = await transitionAgentTaskEffect({
        db, taskId: 1, effectId: effect.effect.id,
        leaseToken: token, leaseGeneration: claimed.lease.generation,
        expectedState, nextState, now: baseTime + offset, ...extra
      });
      assert.equal(result.transitioned, true);
    }

    await assert.rejects(() => scheduleAgentTaskRetryWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      leaseToken: token, leaseGeneration: claimed.lease.generation,
      errorMessage: "must not repeat an already-applied provider operation",
      now: baseTime + 500, baseDelayMs: 1000, maxDelayMs: 1000,
      random: () => 0
    }), /side-effect outcome requires reconciliation/);

    const task = sqlite.prepare(
      "SELECT status, recovery_state, lease_token FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(task.status, "processing");
    assert.equal(task.recovery_state, "ready");
    assert.equal(task.lease_token, token);
    assert.equal(sqlite.prepare(
      "SELECT state FROM agent_task_effects WHERE id = ?"
    ).get(effect.effect.id).state, "reconciled_applied");
  } finally {
    sqlite.close();
  }
});

test("reconciled not-applied effects are safe to retry under the current lease", async () => {
  const { sqlite, db } = createDatabase();
  try {
    const claimed = await claimAgentTaskWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      now: baseTime, leaseDurationMs: 60000, tokenFactory: () => token
    });
    assert.equal(claimed.claimed, true);
    const effect = await prepareAgentTaskEffect({
      db, taskId: 1, operationKey: "draft:confirmed-not-applied",
      operationType: "provider.request", requestFingerprint: "b".repeat(64),
      attemptGeneration: claimed.lease.generation, leaseToken: token,
      provider: "synthetic-provider", now: baseTime + 100
    });
    for (const [expectedState, nextState, offset] of [
      ["prepared", "dispatching", 200],
      ["dispatching", "unknown", 300],
      ["unknown", "reconciled_not_applied", 400]
    ]) {
      const result = await transitionAgentTaskEffect({
        db, taskId: 1, effectId: effect.effect.id,
        leaseToken: token, leaseGeneration: claimed.lease.generation,
        expectedState, nextState, now: baseTime + offset
      });
      assert.equal(result.transitioned, true);
    }

    const scheduled = await scheduleAgentTaskRetryWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      leaseToken: token, leaseGeneration: claimed.lease.generation,
      errorMessage: "confirmed provider operation was not applied",
      now: baseTime + 500, baseDelayMs: 1000, maxDelayMs: 1000,
      random: () => 0
    });
    assert.equal(scheduled.scheduled, true);
    assert.equal(scheduled.sideEffectOutcome, "not_applied");
    assert.equal(scheduled.unresolvedEffectCount, 0);
    assert.equal(scheduled.task.status, "queued");
    assert.equal(scheduled.task.recoveryState, "retry_wait");
    assert.equal(sqlite.prepare(
      "SELECT state FROM agent_task_effects WHERE id = ?"
    ).get(effect.effect.id).state, "reconciled_not_applied");
  } finally {
    sqlite.close();
  }
});
