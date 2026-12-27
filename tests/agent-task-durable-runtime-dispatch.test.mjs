import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import { runAgentTask } from "../src/agents/agent-task-runner.js";

const migration = fs.readFileSync(
  new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url),
  "utf8"
);
const effectJournalMigration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);

class Statement {
  constructor(native, sql, onSql) {
    this.native = native;
    this.sql = sql;
    this.values = [];
    this.onSql = onSql;
  }
  bind(...values) { this.values = values; return this; }
  async first() { return this.native.prepare(this.sql).get(...this.values) ?? null; }
  async all() { return { results: this.native.prepare(this.sql).all(...this.values) }; }
  async run() {
    this.onSql(this.sql);
    const result = this.native.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}

class D1Adapter {
  constructor(native) {
    this.native = native;
    this.legacyClaimWrites = 0;
  }
  prepare(sql) {
    return new Statement(this.native, sql, statement => {
      if (/started_at\s*=\s*CURRENT_TIMESTAMP/i.test(statement)) {
        this.legacyClaimWrites += 1;
      }
    });
  }
  async batch(statements) {
    this.native.exec("BEGIN IMMEDIATE");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.native.exec("COMMIT");
      return results;
    } catch (error) {
      this.native.exec("ROLLBACK");
      throw error;
    }
  }
}

function setup() {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys = ON;");
  native.exec("CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE characters (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE content (id INTEGER PRIMARY KEY, name TEXT);");
  native.exec("CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, character_id INTEGER, content_id INTEGER, agent_role TEXT NOT NULL, task_type TEXT NOT NULL, input_data TEXT, output_data TEXT, status TEXT DEFAULT 'queued', priority INTEGER DEFAULT 5, attempts INTEGER DEFAULT 0, error_message TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, started_at TEXT, completed_at TEXT);");
  native.exec(migration);
  native.exec(effectJournalMigration);
  native.prepare(
    "INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, attempts, recovery_state) VALUES ('system_observer', 'agent_registry_snapshot', '{}', 'queued', 5, 0, 'ready')"
  ).run();
  return { native, db: new D1Adapter(native) };
}

test("server-side opt-in dispatches allowlisted observer task through durable executor before legacy claim", async () => {
  const { native, db } = setup();
  try {
    const result = await runAgentTask({
      db,
      env: { DURABLE_AGENT_EXECUTOR_ENABLED: "true" },
      taskId: 1,
      agentId: "system_observer"
    });

    assert.equal(result.executed, true);
    assert.equal(result.task.status, "completed");
    assert.equal(result.task.outputData.registryVersion, "1.1.0");
    assert.equal(result.task.outputData.totalAgents, 11);
    assert.equal(db.legacyClaimWrites, 0);

    const row = native.prepare(
      "SELECT status, recovery_state, lease_token, lease_generation, attempts FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(row.status, "completed");
    assert.equal(row.recovery_state, "ready");
    assert.equal(row.lease_token, null);
    assert.equal(row.lease_generation, 1);
    assert.equal(row.attempts, 1);
  } finally {
    native.close();
  }
});

test("durable dispatch remains disabled unless trusted server configuration is exactly true", async () => {
  const { native, db } = setup();
  try {
    const result = await runAgentTask({
      db,
      env: {},
      taskId: 1,
      agentId: "system_observer"
    });

    assert.equal(result.executed, true);
    assert.equal(result.task.status, "completed");
    assert.equal(db.legacyClaimWrites, 1);
    const row = native.prepare(
      "SELECT lease_generation, lease_token FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(row.lease_generation, 0);
    assert.equal(row.lease_token, null);
  } finally {
    native.close();
  }
});


test("durable opt-in cannot bypass owner approval for restricted tasks", async () => {
  const { native, db } = setup();
  try {
    native.prepare(
      "UPDATE agent_tasks SET agent_role = 'localization_manager', task_type = 'episode_subtitle_translation_create' WHERE id = 1"
    ).run();

    const result = await runAgentTask({
      db,
      env: {
        DURABLE_AGENT_EXECUTOR_ENABLED: "true"
      },
      taskId: 1,
      agentId: "localization_manager"
    });

    assert.equal(result.executed, false);
    assert.equal(result.reason, "owner_approval_required");
    assert.equal(result.authorization.allowed, false);
    assert.equal(result.authorization.requiresOwnerApproval, true);
    assert.equal(db.legacyClaimWrites, 0);

    const row = native.prepare(
      "SELECT status, lease_generation, lease_token, attempts FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(row.status, "queued");
    assert.equal(row.lease_generation, 0);
    assert.equal(row.lease_token, null);
    assert.equal(row.attempts, 0);
  } finally {
    native.close();
  }
});


test("durable screenplay, shot plan, and visual pack execute through atomic child fan-out", async () => {
  const { native, db } = setup();
  try {
    native.prepare(
      "UPDATE agent_tasks SET agent_role = 'scriptwriter', task_type = 'episode_screenplay_template_draft', input_data = ? WHERE id = 1"
    ).run(JSON.stringify({
      outline: {
        documentType: "episode_outline",
        schemaVersion: "1.1.0",
        title: "The Signal Beneath the City",
        topic: "A lost signal beneath an ancient city",
        genre: "Fantasy",
        targetAudience: "Young adults",
        language: "English",
        durationMinutes: 12
      }
    }));

    const result = await runAgentTask({
      db,
      env: { DURABLE_AGENT_EXECUTOR_ENABLED: "true" },
      taskId: 1,
      agentId: "scriptwriter"
    });

    assert.equal(result.executed, true);
    assert.equal(result.task.status, "completed");
    assert.equal(result.task.outputData.documentType, "episode_screenplay");
    assert.equal(result.task.outputData.generationMode, "deterministic_template");
    assert.equal(db.legacyClaimWrites, 0);

    const child = native.prepare(
      "SELECT id, agent_role, task_type, status, input_data, idempotency_scope, idempotency_key FROM agent_tasks WHERE id <> 1"
    ).get();
    assert.ok(child);
    assert.equal(child.agent_role, "production_manager");
    assert.equal(child.task_type, "episode_shot_plan_create");
    assert.equal(child.status, "queued");
    assert.equal(JSON.parse(child.input_data).sourceScreenplayTaskId, 1);
    assert.equal(child.idempotency_scope, "workflow-child-v1");
    assert.ok(child.idempotency_key);

    const event = native.prepare(
      "SELECT event_type, correlation_id, stage_key FROM agent_task_events WHERE task_id = ?"
    ).get(child.id);
    assert.equal(event.event_type, "child_task_queued");
    assert.equal(event.correlation_id, "1");
    assert.equal(event.stage_key, "screenplay-shot-plan");

    const outbox = native.prepare(
      "SELECT task_id, event_type, delivery_state FROM agent_task_outbox WHERE task_id = ?"
    ).get(child.id);
    assert.equal(outbox.event_type, "agent_task_dispatch");
    assert.equal(outbox.delivery_state, "pending");

    const parent = native.prepare(
      "SELECT status, stage_key, lease_token FROM agent_tasks WHERE id = 1"
    ).get();

    assert.equal(parent.status, "completed");
    assert.equal(parent.stage_key, "screenplay-shot-plan");
    assert.equal(parent.lease_token, null);

    const shotPlanResult = await runAgentTask({
      db,
      env: { DURABLE_AGENT_EXECUTOR_ENABLED: "true" },
      taskId: child.id,
      agentId: "production_manager"
    });

    assert.equal(shotPlanResult.executed, true, JSON.stringify(shotPlanResult));
    assert.equal(shotPlanResult.task.status, "completed");
    assert.equal(shotPlanResult.task.outputData.documentType, "episode_shot_plan");
    assert.equal(shotPlanResult.task.outputData.generationMode, "deterministic_transform");
    assert.equal(db.legacyClaimWrites, 0);

    const visualChild = native.prepare(
      "SELECT id, agent_role, task_type, status, input_data, idempotency_scope, idempotency_key FROM agent_tasks WHERE id NOT IN (1, ?)"
    ).get(child.id);
    assert.ok(visualChild);
    assert.equal(visualChild.agent_role, "visual_director");
    assert.equal(visualChild.task_type, "episode_visual_pack_create");
    assert.equal(visualChild.status, "queued");
    assert.equal(JSON.parse(visualChild.input_data).sourceShotPlanTaskId, child.id);
    assert.equal(visualChild.idempotency_scope, "workflow-child-v1");
    assert.ok(visualChild.idempotency_key);

    const visualEvent = native.prepare(
      "SELECT event_type, correlation_id, stage_key FROM agent_task_events WHERE task_id = ?"
    ).get(visualChild.id);
    assert.equal(visualEvent.event_type, "child_task_queued");
    assert.equal(visualEvent.correlation_id, String(child.id));
    assert.equal(visualEvent.stage_key, "shot-plan-visual-pack");

    const visualOutbox = native.prepare(
      "SELECT event_type, delivery_state FROM agent_task_outbox WHERE task_id = ?"
    ).get(visualChild.id);
    assert.equal(visualOutbox.event_type, "agent_task_dispatch");
    assert.equal(visualOutbox.delivery_state, "pending");

    const shotPlanParent = native.prepare(
      "SELECT status, stage_key, lease_token FROM agent_tasks WHERE id = ?"
    ).get(child.id);
    assert.equal(shotPlanParent.status, "completed");
    assert.equal(shotPlanParent.stage_key, "shot-plan-visual-pack");
    assert.equal(shotPlanParent.lease_token, null);

    const visualResult = await runAgentTask({
      db,
      env: { DURABLE_AGENT_EXECUTOR_ENABLED: "true" },
      taskId: visualChild.id,
      agentId: "visual_director"
    });

    assert.equal(visualResult.executed, true);
    assert.equal(visualResult.task.status, "completed");
    assert.equal(visualResult.task.outputData.documentType, "episode_visual_production_pack");
    assert.equal(visualResult.task.outputData.generationMode, "deterministic_transform");
    assert.equal(visualResult.task.outputData.productionSafety.mediaGenerationEnabled, false);
    assert.equal(visualResult.task.outputData.productionSafety.externalAiCallsEnabled, false);
    assert.equal(visualResult.task.outputData.productionSafety.paidGenerationEnabled, false);
    assert.equal(visualResult.task.outputData.productionSafety.publishingEnabled, false);
    assert.equal(visualResult.task.outputData.productionSafety.requiresHumanReview, true);

    const executionChild = native.prepare(
      "SELECT id, agent_role, task_type, status, input_data, idempotency_scope, idempotency_key FROM agent_tasks WHERE id NOT IN (1, ?, ?)"
    ).get(child.id, visualChild.id);
    assert.ok(executionChild);
    assert.equal(executionChild.agent_role, "visual_director");
    assert.equal(executionChild.task_type, "episode_visual_execution_plan_create");
    assert.equal(executionChild.status, "queued");
    assert.equal(JSON.parse(executionChild.input_data).sourceVisualPackTaskId, visualChild.id);
    assert.equal(executionChild.idempotency_scope, "workflow-child-v1");
    assert.ok(executionChild.idempotency_key);

    const executionEvent = native.prepare(
      "SELECT event_type, correlation_id, stage_key FROM agent_task_events WHERE task_id = ?"
    ).get(executionChild.id);
    assert.equal(executionEvent.event_type, "child_task_queued");
    assert.equal(executionEvent.correlation_id, String(visualChild.id));
    assert.equal(executionEvent.stage_key, "visual-pack-execution-plan");

    const executionOutbox = native.prepare(
      "SELECT event_type, delivery_state FROM agent_task_outbox WHERE task_id = ?"
    ).get(executionChild.id);
    assert.equal(executionOutbox.event_type, "agent_task_dispatch");
    assert.equal(executionOutbox.delivery_state, "pending");

    const visualParent = native.prepare(
      "SELECT status, stage_key, lease_token FROM agent_tasks WHERE id = ?"
    ).get(visualChild.id);
    assert.equal(visualParent.status, "completed");
    assert.equal(visualParent.stage_key, "visual-pack-execution-plan");
    assert.equal(visualParent.lease_token, null);

    const executionResult = await runAgentTask({
      db,
      env: { DURABLE_AGENT_EXECUTOR_ENABLED: "true" },
      taskId: executionChild.id,
      agentId: "visual_director"
    });
    assert.equal(executionResult.executed, true, JSON.stringify(executionResult));
    assert.equal(executionResult.task.status, "completed");
    assert.equal(executionResult.task.outputData.documentType, "episode_visual_execution_plan");
    assert.equal(executionResult.task.outputData.generationMode, "deterministic_transform");
    assert.equal(executionResult.task.outputData.executionPolicy.executionEnabled, false);
    assert.equal(executionResult.task.outputData.executionPolicy.generationEnabled, false);
    assert.equal(executionResult.task.outputData.executionPolicy.externalAiCallsEnabled, false);
    assert.equal(executionResult.task.outputData.executionPolicy.paidGenerationEnabled, false);
    assert.equal(executionResult.task.outputData.executionPolicy.publishingEnabled, false);
    assert.equal(executionResult.task.outputData.executionPolicy.requiresHumanReview, true);
    assert.equal(executionResult.task.outputData.executionSummary.approvedJobs, 0);
    assert.equal(db.legacyClaimWrites, 0);
  } finally {
    native.close();
  }
});

test("durable Scriptwriter outline atomically fans out one deterministic screenplay child", async () => {
  const { native, db } = setup();
  try {
    native.prepare(
      "UPDATE agent_tasks SET agent_role = 'scriptwriter', task_type = 'episode_outline_draft', input_data = ? WHERE id = 1"
    ).run(JSON.stringify({
      topic: "A lost signal beneath an ancient city",
      title: "The Signal Beneath the City",
      genre: "Fantasy",
      audience: "Young adults",
      durationMinutes: 12
    }));

    const result = await runAgentTask({
      db,
      env: { DURABLE_AGENT_EXECUTOR_ENABLED: "true" },
      taskId: 1,
      agentId: "scriptwriter"
    });

    assert.equal(result.executed, true);
    assert.equal(result.task.status, "completed");
    assert.equal(result.task.outputData.documentType, "episode_outline");
    assert.equal(result.task.outputData.topic, "A lost signal beneath an ancient city");
    assert.equal(db.legacyClaimWrites, 0);

    const child = native.prepare(
      "SELECT id, agent_role, task_type, status, input_data, idempotency_scope, idempotency_key FROM agent_tasks WHERE id <> 1"
    ).get();
    assert.ok(child);
    assert.equal(child.agent_role, "scriptwriter");
    assert.equal(child.task_type, "episode_screenplay_template_draft");
    assert.equal(child.status, "queued");
    assert.equal(JSON.parse(child.input_data).outline.documentType, "episode_outline");
    assert.equal(child.idempotency_scope, "workflow-child-v1");
    assert.ok(child.idempotency_key);

    const event = native.prepare(
      "SELECT event_type, correlation_id FROM agent_task_events WHERE task_id = ?"
    ).get(child.id);
    assert.equal(event.event_type, "child_task_queued");
    assert.equal(event.correlation_id, "1");

    const outbox = native.prepare(
      "SELECT task_id, event_type, delivery_state FROM agent_task_outbox WHERE task_id = ?"
    ).get(child.id);
    assert.equal(outbox.event_type, "agent_task_dispatch");
    assert.equal(outbox.delivery_state, "pending");

    const parent = native.prepare(
      "SELECT status, stage_key, lease_token FROM agent_tasks WHERE id = 1"
    ).get();
    assert.equal(parent.status, "completed");
    assert.equal(parent.stage_key, "outline-screenplay");
    assert.equal(parent.lease_token, null);
  } finally {
    native.close();
  }
});
