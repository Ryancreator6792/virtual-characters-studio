import test from "node:test";
import assert from "node:assert/strict";

import {
  createTrustedDurableQueueTaskExecutor
} from "../src/agents/agent-task-runner.js";

function emptyDb() {
  return {
    prepare() {
      return {
        bind() {
          return this;
        },
        async first() {
          return null;
        }
      };
    }
  };
}

test("trusted Queue executor is a closure over the private observer allowlist", async () => {
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db: emptyDb(),
    env: {},
    clock: () => "2026-12-19T12:00:00.000Z"
  });

  assert.equal(typeof executeTask, "function");
  const result = await executeTask({
    taskId: 1,
    agentId: "system_observer"
  });
  assert.equal(result.executed, false);
  assert.equal(result.reason, "task_not_found");
});

test("trusted Queue executor rejects malformed task identities before loading", async () => {
  let reads = 0;
  const db = {
    prepare() {
      reads += 1;
      return { bind() { return this; }, async first() { return null; } };
    }
  };
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db,
    clock: () => "2026-12-19T12:00:00.000Z"
  });

  await assert.rejects(
    executeTask({ taskId: 0, agentId: "system_observer" }),
    /valid taskId/
  );
  await assert.rejects(
    executeTask({ taskId: 1, agentId: " " }),
    /valid agentId/
  );
  assert.equal(reads, 0);
});

test("trusted Queue executor fails closed when its clock is invalid", async () => {
  let reads = 0;
  const db = {
    prepare() {
      reads += 1;
      return { bind() { return this; }, async first() { return null; } };
    }
  };
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db,
    clock: () => "not-a-timestamp"
  });

  await assert.rejects(
    executeTask({ taskId: 1, agentId: "system_observer" }),
    /trusted clock/
  );
  assert.equal(reads, 0);
});


import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

const durableMigration = fs.readFileSync(
  new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url),
  "utf8"
);
const effectJournalMigration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);

class LocalD1Statement {
  constructor(native, sql) {
    this.native = native;
    this.sql = sql;
    this.values = [];
  }
  bind(...values) {
    this.values = values;
    return this;
  }
  async first() {
    return this.native.prepare(this.sql).get(...this.values) ?? null;
  }
  async run() {
    const result = this.native.prepare(this.sql).run(...this.values);
    return {
      meta: {
        changes: Number(result.changes),
        last_row_id: Number(result.lastInsertRowid)
      }
    };
  }
}

class LocalD1Adapter {
  constructor(native) {
    this.native = native;
  }
  prepare(sql) {
    return new LocalD1Statement(this.native, sql);
  }
}

function createLocalDurableQueueDb() {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys = ON;");
  native.exec(`
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE characters (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE content (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER,
      character_id INTEGER,
      content_id INTEGER,
      agent_role TEXT NOT NULL,
      task_type TEXT NOT NULL,
      input_data TEXT,
      output_data TEXT,
      status TEXT DEFAULT 'queued',
      priority INTEGER DEFAULT 5,
      attempts INTEGER DEFAULT 0,
      error_message TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      started_at TEXT,
      completed_at TEXT
    );
  `);
  native.exec(durableMigration);
  native.exec(effectJournalMigration);
  native.prepare(`
    INSERT INTO agent_tasks (
      agent_role, task_type, input_data, status, priority, attempts, recovery_state
    ) VALUES (?, ?, ?, 'queued', 5, 0, 'ready')
  `).run("system_observer", "agent_registry_snapshot", "{}",);
  return { native, db: new LocalD1Adapter(native) };
}

test("trusted Queue executor runs its private allowlisted handler through isolated local D1", async () => {
  const { native, db } = createLocalDurableQueueDb();
  const executeTask = createTrustedDurableQueueTaskExecutor({
    db,
    env: {},
    clock: () => "2026-12-23T12:00:00.000Z"
  });
  let injectedHandlerCalled = false;

  const result = await executeTask({
    taskId: 1,
    agentId: "system_observer",
    handlers: {
      agent_registry_snapshot: async () => {
        injectedHandlerCalled = true;
        return { forged: true };
      }
    },
    loadTask: async () => ({ forged: true })
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");
  assert.equal(injectedHandlerCalled, false);
  assert.equal(result.task.leaseToken, undefined);
  assert.equal(result.task.leaseGeneration, undefined);

  const stored = native.prepare(
    "SELECT status, recovery_state, lease_token, lease_generation, output_data FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(stored.status, "completed");
  assert.equal(stored.recovery_state, "ready");
  assert.equal(stored.lease_token, null);
  assert.equal(stored.lease_generation, 1);

  const output = JSON.parse(stored.output_data);
  assert.equal(typeof output.registryVersion, "string");
  assert.ok(output.totalAgents >= 1);
  assert.ok(output.agents.some(agent => agent.id === "system_observer"));
  assert.equal(Object.hasOwn(output, "forged"), false);
  native.close();
});
