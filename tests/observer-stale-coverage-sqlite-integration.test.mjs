import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { runObserverChecks } from "../src/agents/observer-checks.js";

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

  return {
    sqlite,
    db: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        return {
          async first() {
            return statement.get();
          },
          async all() {
            return { results: statement.all() };
          }
        };
      }
    }
  };
}

test("System Observer preserves complete stale totals when SQLite detail output is bounded", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at, lease_expires_at, heartbeat_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      1,
      createdAt,
      null,
      null,
      null,
      null
    );
  }

  insert.run(
    74,
    "scriptwriter",
    "fresh_draft",
    "queued",
    1,
    "2099-01-01 00:00:00",
    null,
    null,
    null,
    null
  );
  insert.run(
    75,
    "scriptwriter",
    "completed_draft",
    "completed",
    1,
    "2020-01-01 00:00:00",
    "2020-01-01 00:01:00",
    "2020-01-01 00:02:00",
    null,
    null
  );

  let aiCalls = 0;
  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: {
        async run() {
          aiCalls += 1;
          throw new Error("System Observer must not invoke AI.");
        }
      }
    }
  });

  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.mode, "read_only");
  assert.equal(report.operations.taskQueue.totalTasks, 75);
  assert.equal(report.operations.taskQueue.staleTasks, 73);
  assert.equal(report.operations.taskQueue.staleTaskDetails.length, 50);
  assert.deepEqual(
    report.operations.taskQueue.staleTaskDetailsCoverage,
    {
      totalCount: 73,
      returnedCount: 50,
      hasMore: true,
      limit: 50
    }
  );

  const coverageFinding = report.findings.find(
    item => item.source === "agent_task_details_coverage"
  );
  assert.ok(coverageFinding);
  assert.equal(coverageFinding.severity, "info");
  assert.equal(coverageFinding.requiresHumanReview, false);
  assert.match(coverageFinding.description, /50 of 73 stale task detail/);
  assert.match(
    coverageFinding.description,
    /aggregate stale task count remains complete/i
  );

  assert.equal(aiCalls, 0);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});


test("System Observer counts queued and processing stale tasks independently in real SQLite", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at, lease_expires_at, heartbeat_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (let id = 1; id <= 73; id += 1) {
    const queued = id <= 37;
    const createdAt = queued
      ? "2020-01-01 00:00:00"
      : "2026-12-24 00:00:00";
    const startedAt = queued ? null : "2020-01-01 00:00:00";
    insert.run(
      id,
      id % 2 === 0 ? "scriptwriter" : "production_manager",
      queued ? "story_draft" : "production_plan",
      queued ? "queued" : "processing",
      1,
      createdAt,
      startedAt,
      null,
      queued ? null : "2099-01-01 00:00:00",
      queued ? null : "2020-01-01 00:00:00"
    );
  }

  insert.run(
    74,
    "scriptwriter",
    "fresh_queued",
    "queued",
    1,
    "2099-01-01 00:00:00",
    null,
    null
  );
  insert.run(
    75,
    "production_manager",
    "fresh_processing",
    "processing",
    1,
    "2026-12-24 00:00:00",
    "2099-01-01 00:00:00",
    null,
    "2099-01-01 00:00:00",
    "2099-01-01 00:00:00"
  );

  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: { async run() { throw new Error("AI must remain unused."); } }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(queue.totalTasks, 75);
  assert.equal(queue.staleTasks, 73);
  assert.equal(queue.staleTaskDetailsCoverage.totalCount, 73);
  assert.equal(queue.staleTaskDetails.length, 50);

  const queued = queue.byStatus.find(item => item.status === "queued");
  const processing = queue.byStatus.find(item => item.status === "processing");
  assert.equal(queued.taskCount, 38);
  assert.equal(queued.staleTasks, 37);
  assert.equal(processing.taskCount, 37);
  assert.equal(processing.staleTasks, 36);

  assert.equal(
    queue.staleTaskDetails.some(item => item.taskId === 74 || item.taskId === 75),
    false
  );
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});

test("System Observer applies stale thresholds consistently with safe SQLite timestamp margins", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const boundaries = sqlite.prepare(`
    SELECT
      datetime('now', '-24 hours') AS queued_exact,
      datetime('now', '-24 hours', '+60 seconds') AS queued_newer,
      datetime('now', '-24 hours', '-60 seconds') AS queued_older,
      datetime('now', '-30 minutes') AS processing_exact,
      datetime('now', '-30 minutes', '+60 seconds') AS processing_newer,
      datetime('now', '-30 minutes', '-60 seconds') AS processing_older
  `).get();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at, lease_expires_at, heartbeat_at)
    VALUES (?, ?, ?, ?, 1, ?, ?, NULL, ?, ?)
  `);

  const futureLease = "2099-01-01 00:00:00";
  insert.run(1, "scriptwriter", "queued_exact", "queued", boundaries.queued_exact, null, null, null);
  insert.run(2, "scriptwriter", "queued_newer", "queued", boundaries.queued_newer, null, null, null);
  insert.run(3, "scriptwriter", "queued_older", "queued", boundaries.queued_older, null, null, null);
  insert.run(4, "production_manager", "processing_exact", "processing", boundaries.processing_newer, boundaries.processing_exact, futureLease, "2020-01-01 00:00:00");
  insert.run(5, "production_manager", "processing_newer", "processing", boundaries.processing_newer, boundaries.processing_newer, futureLease, boundaries.processing_newer);
  insert.run(6, "production_manager", "processing_older", "processing", boundaries.processing_newer, boundaries.processing_older, futureLease, "2020-01-01 00:00:00");

  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: { async run() { throw new Error("System Observer must not invoke AI."); } }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(queue.totalTasks, 6);
  assert.equal(queue.staleTasks, 4);
  assert.equal(queue.staleTaskDetailsCoverage.totalCount, 4);
  assert.equal(queue.staleTaskDetails.length, 4);

  const queued = queue.byStatus.find(item => item.status === "queued");
  const processing = queue.byStatus.find(item => item.status === "processing");
  assert.equal(queued.taskCount, 3);
  assert.equal(queued.staleTasks, 2);
  assert.equal(processing.taskCount, 3);
  assert.equal(processing.staleTasks, 2);

  assert.deepEqual(
    queue.staleTaskDetails.map(item => item.taskId).sort((a, b) => a - b),
    [1, 3, 4, 6]
  );
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});

test("System Observer excludes invalid timestamps and processing tasks without a start time", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at, lease_expires_at, heartbeat_at)
    VALUES (?, ?, ?, ?, 1, ?, ?, NULL, ?, ?)
  `);

  const futureLease = "2099-01-01 00:00:00";
  const freshHeartbeat = "2099-01-01 00:00:00";
  insert.run(1, "scriptwriter", "invalid_queued_date", "queued", "not-a-date", null, null, null);
  insert.run(2, "production_manager", "missing_processing_start", "processing", "2020-01-01 00:00:00", null, futureLease, freshHeartbeat);
  insert.run(3, "production_manager", "invalid_processing_start", "processing", "2020-01-01 00:00:00", "not-a-date", futureLease, freshHeartbeat);
  insert.run(4, "scriptwriter", "valid_stale_queued", "queued", "2020-01-01 00:00:00", null, null, null);
  insert.run(5, "production_manager", "valid_stale_processing", "processing", "2020-01-01 00:00:00", "2020-01-01 00:00:00", futureLease, "2020-01-01 00:00:00");

  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: { async run() { throw new Error("System Observer must not invoke AI."); } }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(queue.totalTasks, 5);
  assert.equal(queue.staleTasks, 2);
  assert.equal(queue.staleTaskDetailsCoverage.totalCount, 2);
  assert.equal(queue.staleTaskDetails.length, 2);
  assert.deepEqual(
    queue.staleTaskDetails.map(item => item.taskId).sort((a, b) => a - b),
    [4, 5]
  );

  const queued = queue.byStatus.find(item => item.status === "queued");
  const processing = queue.byStatus.find(item => item.status === "processing");
  assert.equal(queued.taskCount, 2);
  assert.equal(queued.staleTasks, 1);
  assert.equal(processing.taskCount, 3);
  assert.equal(processing.staleTasks, 1);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});


test("System Observer preserves SQLite stale aggregates when detail retrieval fails", async () => {
  const { sqlite } = createD1CompatibleDatabase();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, 1, ?, ?, NULL)
  `);

  insert.run(1, "scriptwriter", "stale_queued", "queued", "2020-01-01 00:00:00", null);
  insert.run(2, "production_manager", "stale_processing", "processing", "2020-01-01 00:00:00", "2020-01-01 00:00:00");
  insert.run(3, "scriptwriter", "fresh_queued", "queued", "2099-01-01 00:00:00", null);

  const queries = [];
  const db = {
    prepare(sql) {
      queries.push(sql);
      const statement = sqlite.prepare(sql);
      return {
        async first() {
          return statement.get();
        },
        async all() {
          if (sql.includes("AS stale_since")) {
            throw new Error("PRIVATE stale detail query failure");
          }
          return { results: statement.all() };
        }
      };
    }
  };

  let aiCalls = 0;
  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: {
        async run() {
          aiCalls += 1;
          throw new Error("System Observer must not invoke AI.");
        }
      }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.mode, "read_only");
  assert.equal(queue.totalTasks, 3);
  assert.equal(queue.staleTasks, 2);
  assert.deepEqual(queue.staleTaskDetails, []);
  assert.deepEqual(queue.staleTaskDetailsCoverage, {
    totalCount: 0,
    returnedCount: 0,
    hasMore: false,
    limit: 50
  });

  const finding = report.findings.find(
    item => item.source === "agent_task_details"
  );
  assert.ok(finding);
  assert.equal(finding.severity, "warning");
  assert.equal(finding.requiresHumanReview, true);
  assert.match(finding.description, /summary remains available/i);
  assert.equal(JSON.stringify(report).includes("PRIVATE"), false);

  assert.equal(queries.some(sql => sql.includes("stale_since")), true);
  assert.equal(aiCalls, 0);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});

test("System Observer marks task summary unavailable when the SQLite aggregate query fails", async () => {
  const { sqlite } = createD1CompatibleDatabase();
  const queries = [];
  const db = {
    prepare(sql) {
      queries.push(sql);
      const statement = sqlite.prepare(sql);
      return {
        async first() {
          return statement.get();
        },
        async all() {
          if (sql.includes("GROUP BY status, agent_role")) {
            throw new Error("PRIVATE task summary query failure");
          }
          return { results: statement.all() };
        }
      };
    }
  };

  let aiCalls = 0;
  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: {
        async run() {
          aiCalls += 1;
          throw new Error("System Observer must not invoke AI.");
        }
      }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.mode, "read_only");
  assert.equal(report.checks.find(item => item.name === "D1 database connectivity").status, "healthy");
  assert.equal(report.checks.find(item => item.name === "Agent task queue").status, "degraded");
  assert.equal(queue.summaryAvailable, false);
  assert.equal(queue.totalTasks, 0);
  assert.equal(queue.staleTasks, 0);
  assert.deepEqual(queue.staleTaskDetails, []);

  const taskFinding = report.findings.find(item => item.source === "agent_tasks");
  assert.ok(taskFinding);
  assert.match(taskFinding.description, /could not read the consolidated task observability summary/i);

  const performanceFinding = report.findings.find(item => item.source === "agent_performance");
  assert.ok(performanceFinding);
  assert.equal(JSON.stringify(report).includes("PRIVATE"), false);
  assert.equal(queries.some(sql => sql.includes("GROUP BY status, agent_role")), true);
  assert.equal(aiCalls, 0);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});

test("System Observer distinguishes a genuinely empty SQLite task queue from an unavailable summary", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();

  let aiCalls = 0;
  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: {
        async run() {
          aiCalls += 1;
          throw new Error("System Observer must not invoke AI.");
        }
      }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(report.systemStatus, "healthy");
  assert.equal(report.mode, "read_only");
  assert.equal(report.checks.find(item => item.name === "D1 database connectivity").status, "healthy");
  assert.equal(report.checks.find(item => item.name === "Agent task queue").status, "healthy");
  assert.equal(queue.summaryAvailable, true);
  assert.equal(queue.totalTasks, 0);
  assert.equal(queue.retriedTasks, 0);
  assert.equal(queue.staleTasks, 0);
  assert.deepEqual(queue.byStatus, []);
  assert.deepEqual(queue.staleTaskDetails, []);
  assert.deepEqual(queue.staleTaskDetailsCoverage, {
    totalCount: 0,
    returnedCount: 0,
    hasMore: false,
    limit: 50
  });
  assert.equal(
    report.findings.some(item =>
      item.source === "agent_tasks" || item.source === "agent_performance"
    ),
    false
  );
  assert.equal(aiCalls, 0);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});

test("System Observer degrades the task queue when SQLite contains an unrecognized task status", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, 1, ?, NULL, NULL)
  `).run(
    1,
    "scriptwriter",
    "unexpected_task_state",
    "paused",
    "2026-12-24 00:00:00"
  );

  let aiCalls = 0;
  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: {
        async run() {
          aiCalls += 1;
          throw new Error("System Observer must not invoke AI.");
        }
      }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(report.systemStatus, "degraded");
  assert.equal(report.mode, "read_only");
  assert.equal(
    report.checks.find(item => item.name === "Agent task queue").status,
    "degraded"
  );
  assert.equal(queue.totalTasks, 1);
  assert.deepEqual(queue.byStatus.map(item => item.status), ["paused"]);

  const finding = report.findings.find(
    item => item.source === "agent_tasks_unknown_status"
  );
  assert.ok(finding);
  assert.equal(finding.severity, "warning");
  assert.equal(finding.requiresHumanReview, true);
  assert.match(finding.description, /1 task\(s\).*unrecognized status/i);
  assert.match(finding.description, /no task was modified or retried/i);
  assert.equal(aiCalls, 0);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});

test("System Observer preserves recognized task aggregates alongside multiple unrecognized statuses", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, 1, ?, NULL, NULL)
  `);

  insert.run(1, "scriptwriter", "draft", "queued", "2099-01-01 00:00:00");
  insert.run(2, "scriptwriter", "draft", "completed", "2026-12-24 00:00:00");
  insert.run(3, "scriptwriter", "draft", "paused", "2026-12-24 00:00:00");
  insert.run(4, "scriptwriter", "draft", "suspended", "2026-12-24 00:00:00");

  const report = await runObserverChecks({ env: { DB: db } });
  const queue = report.operations.taskQueue;

  assert.equal(report.systemStatus, "degraded");
  assert.equal(queue.totalTasks, 4);
  assert.deepEqual(
    Object.fromEntries(queue.byStatus.map(item => [item.status, item.taskCount])),
    { queued: 1, completed: 1, paused: 1, suspended: 1 }
  );

  const unknownFinding = report.findings.find(
    item => item.source === "agent_tasks_unknown_status"
  );
  assert.ok(unknownFinding);
  assert.match(unknownFinding.description, /2 task\(s\).*unrecognized status/i);
  assert.equal(unknownFinding.requiresHumanReview, true);
  assert.equal(report.actionsTaken.length, 0);
  sqlite.close();
});


test("System Observer treats non-canonical task status casing as unrecognized", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, 1, ?, NULL, NULL)
  `).run(
    1,
    "scriptwriter",
    "noncanonical_status",
    "QUEUED",
    "2099-01-01 00:00:00"
  );

  const report = await runObserverChecks({ env: { DB: db } });
  const queue = report.operations.taskQueue;
  const finding = report.findings.find(
    item => item.source === "agent_tasks_unknown_status"
  );

  assert.equal(report.systemStatus, "degraded");
  assert.equal(queue.totalTasks, 1);
  assert.deepEqual(queue.byStatus.map(item => item.status), ["QUEUED"]);
  assert.ok(finding);
  assert.equal(finding.requiresHumanReview, true);
  assert.match(finding.description, /1 task\(s\).*unrecognized status/i);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});


test("System Observer does not classify non-canonical FAILED casing as a failed task", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, 1, ?, NULL, NULL)
  `).run(
    1,
    "scriptwriter",
    "noncanonical_failed_status",
    "FAILED",
    "2099-01-01 00:00:00"
  );

  const report = await runObserverChecks({ env: { DB: db } });
  const queue = report.operations.taskQueue;

  assert.equal(report.systemStatus, "degraded");
  assert.equal(queue.totalTasks, 1);
  assert.deepEqual(queue.byStatus.map(item => item.status), ["FAILED"]);
  assert.equal(
    report.findings.some(item => item.source === "agent_tasks"),
    false
  );

  const unknownFinding = report.findings.find(
    item => item.source === "agent_tasks_unknown_status"
  );
  assert.ok(unknownFinding);
  assert.equal(unknownFinding.requiresHumanReview, true);
  assert.match(unknownFinding.description, /1 task\(s\).*unrecognized status/i);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});


test("System Observer flags tasks with blank agent roles and preserves queue totals", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at)
    VALUES (?, ?, ?, ?, 1, ?, NULL, NULL)
  `).run(1, "", "unassigned_task", "queued", "2099-01-01 00:00:00");

  const report = await runObserverChecks({ env: { DB: db } });
  const queue = report.operations.taskQueue;
  const finding = report.findings.find(
    item => item.source === "agent_tasks_unattributed"
  );

  assert.equal(report.systemStatus, "degraded");
  assert.equal(queue.totalTasks, 1);
  assert.equal(queue.unattributedTasks, 1);
  assert.ok(finding);
  assert.equal(finding.severity, "warning");
  assert.equal(finding.requiresHumanReview, true);
  assert.match(finding.description, /1 task\(s\).*without a usable agent role/i);
  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});


test("System Observer stale details match lease-health aggregates and expose safe recovery evidence", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const insert = sqlite.prepare(`
    INSERT INTO agent_tasks
      (id, agent_role, task_type, status, attempts, created_at, started_at, completed_at, lease_expires_at, heartbeat_at)
    VALUES (?, ?, ?, ?, 1, ?, ?, NULL, ?, ?)
  `);

  insert.run(1, "scriptwriter", "expired_with_recent_start", "processing",
    "2027-01-01 00:00:00", "2099-01-01 00:00:00", "2000-01-01 00:00:00", "2000-01-01 00:00:00");
  insert.run(2, "production_manager", "stale_heartbeat", "processing",
    "2027-01-01 00:00:00", "2099-01-01 00:00:00", "2099-01-02 00:00:00", "2000-01-01 00:00:00");
  insert.run(3, "scriptwriter", "missing_lease_metadata", "processing",
    "2027-01-01 00:00:00", "2099-01-01 00:00:00", null, null);
  insert.run(4, "production_manager", "active_lease_old_start", "processing",
    "2020-01-01 00:00:00", "2000-01-01 00:00:00", "2099-01-02 00:00:00", "2099-01-02 00:00:00");
  insert.run(5, "scriptwriter", "old_queued", "queued",
    "2000-01-01 00:00:00", null, null, null);

  const report = await runObserverChecks({
    env: {
      DB: db,
      AI: { async run() { throw new Error("System Observer must not invoke AI."); } }
    }
  });

  const queue = report.operations.taskQueue;
  assert.equal(queue.staleTasks, 4);
  assert.equal(queue.staleTaskDetailsCoverage.totalCount, 4);
  assert.equal(queue.staleTaskDetails.length, 4);

  const detailsById = new Map(queue.staleTaskDetails.map(item => [item.taskId, item]));
  assert.equal(detailsById.get(1).staleReason, "expired_lease");
  assert.equal(detailsById.get(1).leaseExpiresAt, "2000-01-01 00:00:00");
  assert.equal(detailsById.get(2).staleReason, "stale_heartbeat");
  assert.equal(detailsById.get(2).heartbeatAt, "2000-01-01 00:00:00");
  assert.equal(detailsById.get(3).staleReason, "missing_lease_metadata");
  assert.equal(detailsById.get(5).staleReason, "queued_age");
  assert.equal(detailsById.has(4), false);

  assert.deepEqual(report.actionsTaken, []);
  sqlite.close();
});
