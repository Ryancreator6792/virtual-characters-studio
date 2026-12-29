import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  runAllowlistedDurableAgentTask,
  getDurableExecutorAllowlist
} from "../src/agents/agent-task-durable-executor.js";

import {
  DURABLE_AGENT_TASK_ALLOWLIST
} from "../src/agents/agent-task-durable-allowlist.js";

import {
  getTaskAllocationRules
} from "../src/agents/agent-task-allocation-policy.js";

import {
  authorizeAgentTaskExecution
} from "../src/agents/agent-task-runtime-authorization.js";

const migration = fs.readFileSync(
  new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url),
  "utf8"
);
const effectJournalMigration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}

class D1Adapter {
  constructor(native) { this.native = native; }
  prepare(sql) { return new Statement(this.native, sql); }
}

function setup({ agentId = "system_observer", taskType = "task_queue_summary" } = {}) {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys = ON;");
  native.exec("CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE characters (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE content (id INTEGER PRIMARY KEY, name TEXT);");
  native.exec("CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, character_id INTEGER, content_id INTEGER, agent_role TEXT NOT NULL, task_type TEXT NOT NULL, input_data TEXT, output_data TEXT, status TEXT DEFAULT 'queued', priority INTEGER DEFAULT 5, attempts INTEGER DEFAULT 0, error_message TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, started_at TEXT, completed_at TEXT);");
  native.exec(migration);
  native.exec(effectJournalMigration);
  native.prepare(
    "INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, attempts, recovery_state) VALUES (?, ?, '{}', 'queued', 5, 0, 'ready')"
  ).run(agentId, taskType);

  const db = new D1Adapter(native);
  const loadTask = async ({ taskId }) => {
    const row = await db.prepare(
      "SELECT id, project_id, character_id, content_id, agent_role, task_type, input_data, output_data, status, priority, attempts FROM agent_tasks WHERE id = ? LIMIT 1"
    ).bind(taskId).first();
    if (!row) return null;
    return {
      id: row.id,
      projectId: row.project_id,
      characterId: row.character_id,
      contentId: row.content_id,
      agentId: row.agent_role,
      taskType: row.task_type,
      inputData: JSON.parse(row.input_data),
      outputData: row.output_data ? JSON.parse(row.output_data) : null,
      status: row.status,
      priority: row.priority,
      attempts: row.attempts
    };
  };
  return { native, db, loadTask };
}

const fixedNow = "2026-12-19T12:00:00.000Z";

test("durable executor exposes only the bounded Observer and Scriptwriter allowlist", () => {
  const expected = [
    { taskType: "system_health_check", agentId: "system_observer" },
    { taskType: "agent_registry_snapshot", agentId: "system_observer" },
    { taskType: "task_queue_summary", agentId: "system_observer" },
    { taskType: "episode_outline_draft", agentId: "scriptwriter" },
    { taskType: "episode_screenplay_template_draft", agentId: "scriptwriter" },
    { taskType: "episode_shot_plan_create", agentId: "production_manager" },
    { taskType: "episode_visual_pack_create", agentId: "visual_director" },
    { taskType: "episode_visual_execution_plan_create", agentId: "visual_director" }
  ];

  assert.equal(Object.isFrozen(DURABLE_AGENT_TASK_ALLOWLIST), true);
  assert.deepEqual(
    getDurableExecutorAllowlist(),
    Object.entries(DURABLE_AGENT_TASK_ALLOWLIST).map(([taskType, agentId]) => ({ taskType, agentId }))
  );
  assert.deepEqual(getDurableExecutorAllowlist(), expected);
});

test("every durable allowlist entry matches the runtime allocation policy", () => {
  const allocationRules = getTaskAllocationRules();

  for (const [taskType, agentId] of Object.entries(DURABLE_AGENT_TASK_ALLOWLIST)) {
    const rule = allocationRules.find(item => item.taskType === taskType);

    assert.ok(rule, `Missing runtime allocation rule for ${taskType}`);
    assert.equal(
      rule.agentId,
      agentId,
      `Durable allowlist agent mismatch for ${taskType}`
    );
  }
});

test("every durable allowlist entry passes runtime authorization without owner approval", () => {
  const allocationRules = getTaskAllocationRules();

  for (const [taskType, agentId] of Object.entries(DURABLE_AGENT_TASK_ALLOWLIST)) {
    const rule = allocationRules.find(item => item.taskType === taskType);

    assert.ok(rule, `Missing runtime allocation rule for ${taskType}`);
    assert.equal(rule.agentId, agentId);

    const authorization = authorizeAgentTaskExecution({
      taskType,
      agentId
    });

    assert.equal(
      authorization.allowed,
      true,
      `Durable task ${taskType} must pass runtime authorization: ${authorization.reason}`
    );
    assert.equal(authorization.requiresOwnerApproval, false);
    assert.equal(authorization.agentId, agentId);
    assert.equal(authorization.taskType, taskType);
    assert.equal(authorization.requiredCapability, rule.capability);
    assert.equal(authorization.requiredTool, rule.tool);
    assert.equal(authorization.requiredPermission, rule.permission);
  }
});

test("executes an allowlisted task with fenced heartbeat, checkpoint and completion", async () => {
  const { native, db, loadTask } = setup();
  let tick = 0;
  const clock = () => new Date(Date.parse(fixedNow) + (++tick * 1000)).toISOString();

  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async ({ db: handlerDb, task, heartbeat, checkpoint }) => {
        assert.equal(handlerDb, db);
        assert.equal(task.id, 1);
        assert.equal((await heartbeat()).renewed, true);
        assert.equal((await checkpoint({
          stageKey: "summary-read",
          stageVersion: "1",
          checkpoint: { cursor: "complete" }
        })).checkpointed, true);
        return { queued: 0, processing: 0 };
      }
    },
    now: fixedNow,
    clock
  });

  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");
  assert.equal(result.task.leaseToken, undefined);
  assert.equal(native.prepare("SELECT status FROM agent_tasks WHERE id=1").get().status, "completed");
  native.close();
});

test("provides the persisted checkpoint as a validated resume context after lease claim", async () => {
  const { native, db, loadTask } = setup();
  native.prepare(
    "UPDATE agent_tasks SET stage_key = ?, stage_version = ?, checkpoint_json = ? WHERE id = 1"
  ).run("story-outline", "2", JSON.stringify({
    completedSections: ["hook", "outline"],
    nextSection: "draft"
  }));

  let observedResume;
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async context => {
        observedResume = context.resume;
        return { queued: 0 };
      }
    },
    now: fixedNow,
    clock: () => "2026-12-19T12:00:01.000Z"
  });

  assert.equal(result.executed, true);
  assert.deepEqual(observedResume, {
    stageKey: "story-outline",
    stageVersion: "2",
    checkpoint: {
      completedSections: ["hook", "outline"],
      nextSection: "draft"
    }
  });
  assert.equal(Object.hasOwn(result.task, "checkpoint"), false);
  native.close();
});

test("invalid persisted checkpoint metadata is quarantined before handler execution", async () => {
  const { native, db, loadTask } = setup();
  native.prepare(
    "UPDATE agent_tasks SET stage_key = ?, stage_version = ?, checkpoint_json = ? WHERE id = 1"
  ).run("story-outline", "1", "[]");

  let handlerCalled = false;
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async () => {
        handlerCalled = true;
        return { queued: 0 };
      }
    },
    now: fixedNow,
    clock: () => "2026-12-19T12:00:01.000Z"
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "durable_checkpoint_invalid_requires_reconciliation");
  assert.equal(handlerCalled, false);
  const row = native.prepare(
    "SELECT status, recovery_state, lease_token FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(row.status, "failed");
  assert.equal(row.recovery_state, "awaiting_reconciliation");
  assert.equal(row.lease_token, null);
  native.close();
});

test("does not claim a task type outside the durable allowlist", async () => {
  const { native, db, loadTask } = setup({ agentId: "scriptwriter", taskType: "episode_screenplay_generate" });
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "scriptwriter",
    loadTask,
    handlers: { episode_outline_draft: async () => ({ draft: true }) },
    now: fixedNow
  });
  assert.equal(result.executed, false);
  assert.equal(result.reason, "durable_executor_task_not_allowlisted");
  assert.equal(native.prepare("SELECT status, attempts FROM agent_tasks WHERE id=1").get().status, "queued");
  assert.equal(native.prepare("SELECT attempts FROM agent_tasks WHERE id=1").get().attempts, 0);
  native.close();
});

test("missing durable handler is rejected without claiming or consuming an attempt", async () => {
  const { native, db, loadTask } = setup();

  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {},
    now: fixedNow
  });

  assert.equal(result.executed, false);
  assert.equal(result.reason, "durable_executor_handler_unavailable");

  const row = native.prepare(
    "SELECT status, attempts, lease_token, lease_generation FROM agent_tasks WHERE id = 1"
  ).get();

  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 0);
  assert.equal(row.lease_token, null);
  assert.equal(row.lease_generation, 0);

  native.close();
});

test("agent mismatch is rejected before a durable lease is claimed", async () => {
  const { native, db, loadTask } = setup();
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "technology_operator",
    loadTask,
    handlers: { task_queue_summary: async () => ({}) },
    now: fixedNow
  });
  assert.equal(result.reason, "agent_mismatch");
  assert.equal(native.prepare("SELECT status, attempts FROM agent_tasks WHERE id=1").get().status, "queued");
  assert.equal(native.prepare("SELECT attempts FROM agent_tasks WHERE id=1").get().attempts, 0);
  native.close();
});

test("revalidates the claimed database task type before invoking a handler", async () => {
  const { native, db, loadTask } = setup({ agentId: "scriptwriter", taskType: "episode_outline_draft" });
  let handlerCalled = false;
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "scriptwriter",
    loadTask: async args => ({ ...(await loadTask(args)), taskType: "episode_screenplay_template_draft" }),
    handlers: {
      episode_screenplay_template_draft: async () => {
        handlerCalled = true;
        return { queued: 0 };
      }
    },
    now: fixedNow,
    clock: () => "2026-12-19T12:00:01.000Z"
  });
  assert.equal(result.reason, "claimed_task_contract_mismatch");
  assert.equal(handlerCalled, false);
  const row = native.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id=1").get();
  assert.equal(row.status, "failed");
  assert.equal(row.recovery_state, "awaiting_reconciliation");
  native.close();
});

test("unknown handler outcome is quarantined for reconciliation, not retried", async () => {
  const { native, db, loadTask } = setup();
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: { task_queue_summary: async () => { throw new Error("simulated failure"); } },
    now: fixedNow,
    clock: () => "2026-12-19T12:00:01.000Z"
  });
  assert.equal(result.failed, true);
  assert.equal(result.reason, "task_requires_reconciliation");
  assert.equal(result.failureStage, "handler");
  const row = native.prepare("SELECT status, recovery_state, lease_token FROM agent_tasks WHERE id=1").get();
  assert.equal(row.status, "failed");
  assert.equal(row.recovery_state, "awaiting_reconciliation");
  assert.equal(row.lease_token, null);
  native.close();
});

test("stale executor never falls back to an unfenced legacy write", async () => {
  const { native, db, loadTask } = setup();
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async () => {
        native.prepare("UPDATE agent_tasks SET lease_token = ? WHERE id = 1").run("replacement-lease-token-000000000");
        return { queued: 0 };
      }
    },
    now: fixedNow,
    clock: () => "2026-12-19T12:00:01.000Z"
  });
  assert.equal(result.executed, false);
  assert.equal(result.reason, "durable_lease_lost");
  const row = native.prepare("SELECT status, lease_token FROM agent_tasks WHERE id=1").get();
  assert.equal(row.status, "processing");
  assert.equal(row.lease_token, "replacement-lease-token-000000000");
  native.close();
});


test("lease credentials stay server-side and are absent from handler context and result", async () => {
  const { native, db, loadTask } = setup();
  let observedContext;
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async context => {
        observedContext = context;
        return { queued: 0 };
      }
    },
    now: fixedNow,
    clock: () => "2026-12-19T12:00:01.000Z"
  });

  assert.equal(result.executed, true);
  assert.ok(observedContext);
  // The checkpoint callback is an intentional handler capability; only
  // checkpoint metadata must stay out of the task projection and result.
  assert.equal(typeof observedContext.checkpoint, "function");
  for (const forbiddenKey of ["leaseToken", "leaseGeneration", "leaseExpiresAt", "heartbeatAt", "leaseIdentity", "token", "generation"]) {
    assert.equal(Object.hasOwn(observedContext, forbiddenKey), false, forbiddenKey);
    assert.equal(Object.hasOwn(observedContext.task, forbiddenKey), false, "handler task " + forbiddenKey);
    assert.equal(Object.hasOwn(result, forbiddenKey), false, forbiddenKey);
    assert.equal(Object.hasOwn(result.task, forbiddenKey), false, "result task " + forbiddenKey);
  }
  assert.equal(Object.hasOwn(observedContext.task, "checkpoint"), false, "handler task checkpoint");
  assert.equal(Object.hasOwn(result.task, "checkpoint"), false, "result task checkpoint");

  const stored = native.prepare(
    "SELECT lease_token, lease_generation, status FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(stored.lease_token, null);
  assert.equal(stored.lease_generation, 1);
  assert.equal(stored.status, "completed");
  native.close();
});


test("automatically renews the durable task lease during long-running handlers", async () => {
  const { native, db, loadTask } = setup();
  let tick = 0;
  const clock = () => new Date(Date.parse(fixedNow) + (++tick * 100)).toISOString();
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async ({ signal }) => {
        await new Promise(resolve => setTimeout(resolve, 90));
        assert.equal(signal.aborted, false);
        return { queued: 0, heartbeatVerified: true };
      }
    },
    now: fixedNow,
    clock,
    leaseDurationMs: 1000,
    heartbeatIntervalMs: 15
  });
  assert.equal(result.executed, true);
  assert.equal(result.task.status, "completed");
  assert.ok(tick >= 2, "automatic heartbeat should advance the trusted clock");
  const row = native.prepare(
    "SELECT status, heartbeat_at, lease_expires_at FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(row.status, "completed");
  assert.equal(row.heartbeat_at, null);
  assert.equal(row.lease_expires_at, null);
  native.close();
});


test("rejects invalid heartbeat timing before claiming the durable task", async () => {
  const { native, db, loadTask } = setup();
  await assert.rejects(
    runAllowlistedDurableAgentTask({
      db,
      taskId: 1,
      agentId: "system_observer",
      loadTask,
      handlers: { task_queue_summary: async () => ({ queued: 0 }) },
      now: fixedNow,
      leaseDurationMs: 1000,
      heartbeatIntervalMs: 1000
    }),
    /heartbeatIntervalMs must be at least 10 and shorter than leaseDurationMs/
  );
  const row = native.prepare(
    "SELECT status, attempts, lease_token FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(row.status, "queued");
  assert.equal(row.attempts, 0);
  assert.equal(row.lease_token, null);
  native.close();
});


test("rejects invalid lease duration before loading or claiming a task", async () => {
  for (const leaseDurationMs of [999, 900001, 1.5, Number.NaN]) {
    const { native, db, loadTask } = setup();
    let loadCalled = false;
    await assert.rejects(
      runAllowlistedDurableAgentTask({
        db,
        taskId: 1,
        agentId: "system_observer",
        loadTask: async args => {
          loadCalled = true;
          return loadTask(args);
        },
        handlers: { task_queue_summary: async () => ({ queued: 0 }) },
        now: fixedNow,
        leaseDurationMs,
        heartbeatIntervalMs: 100
      }),
      /leaseDurationMs must be between 1000 and 900000/
    );
    assert.equal(loadCalled, false);
    const row = native.prepare(
      "SELECT status, attempts, lease_token FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(row.status, "queued");
    assert.equal(row.attempts, 0);
    assert.equal(row.lease_token, null);
    native.close();
  }
});

test("does not invoke a handler when the trusted cancellation signal is already aborted", async () => {
  const { native, db, loadTask } = setup();
  const controller = new AbortController();
  controller.abort();
  let handlerCalled = false;

  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async () => {
        handlerCalled = true;
        return { mustNotRun: true };
      }
    },
    signal: controller.signal,
    now: fixedNow,
    clock: () => "2026-12-19T12:00:00.500Z",
    leaseDurationMs: 1000,
    heartbeatIntervalMs: 100
  });

  assert.equal(handlerCalled, false);
  assert.equal(result.executed, false);
  assert.equal(result.failed, true);
  assert.equal(result.reason, "task_requires_reconciliation");
  const row = native.prepare(
    "SELECT status, recovery_state, output_data, lease_token FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(row.status, "failed");
  assert.equal(row.recovery_state, "awaiting_reconciliation");
  assert.equal(row.output_data, null);
  assert.equal(row.lease_token, null);
  native.close();
});

test("aborts a running handler and refuses completion when automatic heartbeat loses the lease", async () => {
  const { native, db, loadTask } = setup();
  let observedAbort = false;
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async ({ signal, db: handlerDb }) => {
        await handlerDb.prepare(
          "UPDATE agent_tasks SET lease_expires_at = ? WHERE id = ?"
        ).bind("2026-12-19T11:59:59.000Z", 1).run();
        await new Promise(resolve => {
          if (signal.aborted) return resolve();
          signal.addEventListener("abort", resolve, { once: true });
        });
        observedAbort = signal.aborted;
        return { mustNotComplete: true };
      }
    },
    now: fixedNow,
    clock: () => fixedNow,
    leaseDurationMs: 1000,
    heartbeatIntervalMs: 10
  });

  assert.equal(observedAbort, true);
  assert.equal(result.executed, false);
  assert.equal(result.reason, "durable_lease_lost");
  const row = native.prepare(
    "SELECT status, output_data, lease_token, lease_expires_at FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(row.status, "processing");
  assert.equal(row.output_data, null);
  assert.notEqual(row.lease_token, null);
  assert.equal(row.lease_expires_at, "2026-12-19T11:59:59.000Z");
  native.close();
});


test("manual heartbeat loss aborts the handler and prevents completion", async () => {
  const { native, db, loadTask } = setup();
  let observedAbort = false;
  const result = await runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async ({ signal, heartbeat, db: handlerDb }) => {
        await handlerDb.prepare(
          "UPDATE agent_tasks SET lease_expires_at = ? WHERE id = ?"
        ).bind("2026-12-19T11:59:59.000Z", 1).run();
        const renewal = await heartbeat();
        assert.equal(renewal.renewed, false);
        observedAbort = signal.aborted;
        return { mustNotComplete: true };
      }
    },
    now: fixedNow,
    clock: () => fixedNow,
    leaseDurationMs: 1000,
    heartbeatIntervalMs: 500
  });

  assert.equal(observedAbort, true);
  assert.equal(result.executed, false);
  assert.equal(result.reason, "durable_lease_lost");
  const row = native.prepare(
    "SELECT status, output_data, lease_token, lease_expires_at FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(row.status, "processing");
  assert.equal(row.output_data, null);
  assert.notEqual(row.lease_token, null);
  assert.equal(row.lease_expires_at, "2026-12-19T11:59:59.000Z");
  native.close();
});

test("caller cancellation during a running handler is reconciled without completion", async () => {
  const { native, db, loadTask } = setup();
  const controller = new AbortController();
  let handlerStarted = false;
  let observedAbort = false;
  const execution = runAllowlistedDurableAgentTask({
    db,
    taskId: 1,
    agentId: "system_observer",
    loadTask,
    handlers: {
      task_queue_summary: async ({ signal }) => {
        handlerStarted = true;
        await new Promise(resolve => {
          if (signal.aborted) return resolve();
          signal.addEventListener("abort", resolve, { once: true });
        });
        observedAbort = signal.aborted;
        return { mustNotComplete: true };
      }
    },
    signal: controller.signal,
    now: fixedNow,
    clock: () => "2026-12-19T12:00:00.500Z",
    leaseDurationMs: 1000,
    heartbeatIntervalMs: 500
  });

  while (!handlerStarted) await new Promise(resolve => setTimeout(resolve, 1));
  controller.abort();
  const result = await execution;

  assert.equal(observedAbort, true);
  assert.equal(result.executed, false);
  assert.equal(result.reason, "task_requires_reconciliation");
  const row = native.prepare(
    "SELECT status, recovery_state, output_data, lease_token FROM agent_tasks WHERE id = 1"
  ).get();
  assert.equal(row.status, "failed");
  assert.equal(row.recovery_state, "awaiting_reconciliation");
  assert.equal(row.output_data, null);
  assert.equal(row.lease_token, null);
  native.close();
});
