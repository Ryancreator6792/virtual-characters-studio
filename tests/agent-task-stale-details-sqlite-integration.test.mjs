import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import {
  getAgentTaskSummary,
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
      attempts INTEGER NOT NULL DEFAULT 1,
      recovery_state TEXT,
      next_attempt_at TEXT,
      lease_generation INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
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


test("real SQLite task summary uses lease health instead of old task start time", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, created_at, started_at, lease_expires_at, heartbeat_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  insert.run(1, "scriptwriter", "expired_recent_start", "processing",
    "2027-01-01 00:00:00", "2099-01-01 00:00:00", "2000-01-01 00:00:00", "2000-01-01 00:00:00");
  insert.run(2, "scriptwriter", "stale_heartbeat", "processing",
    "2027-01-01 00:00:00", "2099-01-01 00:00:00", "2099-01-02 00:00:00", "2000-01-01 00:00:00");
  insert.run(3, "scriptwriter", "missing_heartbeat", "processing",
    "2027-01-01 00:00:00", "2099-01-01 00:00:00", "2099-01-02 00:00:00", null);
  insert.run(4, "scriptwriter", "active_old_start", "processing",
    "2020-01-01 00:00:00", "2000-01-01 00:00:00", "2099-01-02 00:00:00", "2099-01-02 00:00:00");
  insert.run(5, "scriptwriter", "old_queued", "queued",
    "2000-01-01 00:00:00", null, null, null);

  const summary = await getAgentTaskSummary({ db });

  assert.equal(summary.totalTasks, 5);
  assert.equal(summary.staleTasks, 4);
  assert.equal(summary.expiredLeaseTasks, 1);
  assert.equal(summary.missingLeaseMetadataTasks, 1);
  assert.equal(summary.staleHeartbeatTasks, 1);
  const processing = summary.statuses.find(item => item.status === "processing");
  assert.equal(processing.staleTasks, 3);
  assert.equal(processing.expiredLeaseTasks, 1);
  assert.equal(processing.missingLeaseMetadataTasks, 1);
  assert.equal(processing.staleHeartbeatTasks, 1);

  sqlite.close();
});


test("real SQLite exposes bounded recovery context for stale tasks without lease credentials", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, recovery_state,
       next_attempt_at, lease_generation, created_at, started_at,
       lease_expires_at, heartbeat_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    91, "scriptwriter", "expired_recovery_context", "processing", 3,
    "awaiting_reconciliation", null, 7,
    "2027-01-01 00:00:00", "2027-01-01 00:01:00",
    "2000-01-01 00:00:00", "2000-01-01 00:00:00"
  );

  const report = await getStaleAgentTaskDetails({ db });
  const task = report.items.find(item => item.taskId === 91);

  assert.ok(task);
  assert.equal(task.staleReason, "expired_lease");
  assert.equal(task.attempts, 3);
  assert.equal(task.recoveryState, "awaiting_reconciliation");
  assert.equal(task.nextAttemptAt, null);
  assert.equal(task.leaseGeneration, 7);
  assert.equal(Object.hasOwn(task, "leaseToken"), false);
  assert.equal(Object.hasOwn(task, "lease_token"), false);

  sqlite.close();
});
