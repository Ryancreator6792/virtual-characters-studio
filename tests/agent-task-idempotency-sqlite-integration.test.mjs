import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { webcrypto } from "node:crypto";

import { createIdempotentAgentTask } from "../src/agents/agent-task-idempotency-store.js";

const legacyFixture = fs.readFileSync(
  new URL("./fixtures/durable-task-stage-a1-legacy-baseline.sql", import.meta.url),
  "utf8"
);
const migration = fs.readFileSync(
  new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url),
  "utf8"
);

function createSqliteD1Adapter() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(legacyFixture);
  sqlite.exec(migration);

  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async run() {
          const result = statement.run(...values);
          return {
            meta: {
              changes: Number(result.changes),
              last_row_id: Number(result.lastInsertRowid)
            }
          };
        },
        async first() {
          return statement.get(...values) ?? null;
        }
      };
    }
  };

  return { db, sqlite };
}

function request(db, overrides = {}) {
  return createIdempotentAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: "write_script",
    inputData: { topic: "SQLite concurrency proof", style: "cinematic" },
    idempotencyScope: "integration-test:workflow-v1",
    idempotencyKey: "workflow:42:screenplay:scriptwriter:write_script:v1",
    cryptoProvider: webcrypto,
    ...overrides
  });
}

test("real SQLite unique index creates one logical task for concurrent duplicate requests", async () => {
  const { db, sqlite } = createSqliteD1Adapter();
  try {
    const results = await Promise.all([
      request(db),
      request(db),
      request(db),
      request(db)
    ]);

    assert.equal(results.filter(result => result.created).length, 1);
    assert.equal(results.filter(result => result.reused).length, 3);
    assert.equal(new Set(results.map(result => result.task.id)).size, 1);

    const persisted = sqlite.prepare(
      "SELECT COUNT(*) AS count FROM agent_tasks WHERE idempotency_scope = ? AND idempotency_key = ?"
    ).get("integration-test:workflow-v1", "workflow:42:screenplay:scriptwriter:write_script:v1");
    assert.equal(persisted.count, 1);
  } finally {
    sqlite.close();
  }
});

test("real SQLite rejects reuse of the same scoped key with a different request fingerprint", async () => {
  const { db, sqlite } = createSqliteD1Adapter();
  try {
    const first = await request(db);
    await assert.rejects(
      () => request(db, { inputData: { topic: "Changed payload", style: "cinematic" } }),
      /Idempotency key conflict/
    );

    const rows = sqlite.prepare(
      "SELECT id, request_fingerprint FROM agent_tasks WHERE idempotency_scope = ? AND idempotency_key = ?"
    ).all("integration-test:workflow-v1", "workflow:42:screenplay:scriptwriter:write_script:v1");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, first.task.id);
    assert.match(rows[0].request_fingerprint, /^[a-f0-9]{64}$/);
  } finally {
    sqlite.close();
  }
});

test("real SQLite scopes the same key independently without changing legacy rows", async () => {
  const { db, sqlite } = createSqliteD1Adapter();
  try {
    const legacyBefore = sqlite.prepare(
      "SELECT id, status, attempts, input_data FROM agent_tasks ORDER BY id"
    ).all().map(row => ({ ...row }));

    const first = await request(db);
    const second = await request(db, { idempotencyScope: "integration-test:another-workflow-v1" });

    assert.notEqual(first.task.id, second.task.id);
    assert.equal(
      sqlite.prepare("SELECT COUNT(*) AS count FROM agent_tasks WHERE idempotency_key = ?")
        .get("workflow:42:screenplay:scriptwriter:write_script:v1").count,
      2
    );
    assert.deepEqual(
      sqlite.prepare("SELECT id, status, attempts, input_data FROM agent_tasks WHERE id <= 104 ORDER BY id")
        .all().map(row => ({ ...row })),
      legacyBefore
    );
  } finally {
    sqlite.close();
  }
});
