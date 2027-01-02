import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import {
  getStaleAgentTaskDetails
} from "../src/agents/agent-task-store.js";

function createD1CompatibleDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      agent_role TEXT NOT NULL,
      task_type TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      started_at TEXT,
      lease_expires_at TEXT,
      heartbeat_at TEXT
    );
  `);

  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      return {
        all() {
          return { results: statement.all() };
        }
      };
    }
  };

  return { db, sqlite };
}

test("real SQLite reports the full stale count while limiting safe details", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();

  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, created_at, started_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  for (let id = 1; id <= 73; id += 1) {
    const createdAt = new Date(Date.UTC(2020, 0, 1, 0, id - 1))
      .toISOString()
      .replace("T", " ")
      .slice(0, 19);
    insert.run(
      id,
      "scriptwriter",
      "story_draft",
      "queued",
      createdAt,
      null
    );
  }

  insert.run(
    74,
    "scriptwriter",
    "fresh_draft",
    "queued",
    "2099-01-01 00:00:00",
    null
  );
  insert.run(
    75,
    "scriptwriter",
    "completed_draft",
    "completed",
    "2020-01-01 00:00:00",
    null
  );

  const report = await getStaleAgentTaskDetails({ db });

  assert.equal(report.totalCount, 73);
  assert.equal(report.returnedCount, 50);
  assert.equal(report.items.length, 50);
  assert.equal(report.hasMore, true);
  assert.equal(report.limit, 50);
  assert.equal(report.items[0].taskId, 1);
  assert.equal(report.items.at(-1).taskId, 50);
  assert.ok(report.items.every(item => item.status === "queued"));
  assert.equal(
    report.items.some(item => item.taskId === 74 || item.taskId === 75),
    false
  );

  sqlite.close();
});

test("real SQLite returns zero coverage metadata when no stale tasks exist", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();

  const report = await getStaleAgentTaskDetails({ db });

  assert.deepEqual(report, {
    items: [],
    totalCount: 0,
    returnedCount: 0,
    hasMore: false,
    limit: 50
  });

  sqlite.close();
});
