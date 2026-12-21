import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { commitAtomicAgentTaskFanOut } from "../src/agents/agent-task-atomic-fanout-store.js";

const migration = fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8");

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { if (values.length > 100) throw new Error("D1 supports at most 100 bound parameters per statement."); this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
}
class D1Adapter {
  constructor(native) { this.native = native; }
  prepare(sql) { return new Statement(this.native, sql); }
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
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, attempts, recovery_state, lease_token, lease_generation, lease_expires_at) VALUES ('scriptwriter', 'write_script', '{}', 'processing', 5, 1, 'ready', 'lease-token-for-parent-00000001', 4, '2027-01-01T00:10:00.000Z')").run();
  return { native, db: new D1Adapter(native) };
}
function makePlan(overrides = {}) {
  return {
    parent: { taskId: 1, agentId: "scriptwriter", leaseToken: "lease-token-for-parent-00000001", leaseGeneration: 4 },
    stage: { key: "shot-plan", version: "1" },
    children: [{
      agentId: "production_manager", taskType: "episode_shot_plan_create",
      projectId: null, characterId: null, contentId: null,
      inputDataJson: '{"sourceScreenplayTaskId":1}', priority: 4,
      idempotencyScope: "workflow-child-v1",
      idempotencyKey: "parent:1:stage:shot-plan:agent:production_manager:v1",
      requestFingerprint: "sha256:child-fingerprint-v1",
      eventId: "evt_fanout_child_0000000000001",
      eventType: "child_task_queued", eventDetails: '{"source":"atomic_parent_child_fanout"}',
      outboxDedupeKey: "dispatch_fanout_child_0000000000001",
      outboxEventType: "agent_task_dispatch", outboxPayload: '{"schemaVersion":"1"}'
    }],
    ...overrides
  };
}

test("commits parent stage, child task, event and outbox atomically", async () => {
  const { native, db } = setup();
  const result = await commitAtomicAgentTaskFanOut({ db, plan: makePlan(), now: "2026-12-19T10:00:00.000Z" });
  assert.equal(result.committed, true);
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, "shot-plan");
  const checkpoint = native.prepare("SELECT checkpoint_json FROM agent_tasks WHERE id=1").get().checkpoint_json;
  assert.equal(checkpoint, "{}");
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  native.close();
});

test("replay reuses child, event and outbox identities", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  await commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" });
  const replay = await commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:01.000Z" });
  assert.equal(replay.children[0].taskId, 2);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  native.close();
});


test("replay after parent lease recovery reuses original child event and outbox", async () => {
  const { native, db } = setup();
  const originalPlan = makePlan();
  const first = await commitAtomicAgentTaskFanOut({
    db,
    plan: originalPlan,
    now: "2026-12-19T10:00:00.000Z"
  });
  assert.equal(first.committed, true);

  native.prepare(
    "UPDATE agent_tasks SET lease_token = ?, lease_generation = ?, lease_expires_at = ? WHERE id = 1"
  ).run("lease-token-for-parent-00000002", 5, "2027-01-01T00:20:00.000Z");

  const recoveredPlan = makePlan({
    parent: {
      taskId: 1,
      agentId: "scriptwriter",
      leaseToken: "lease-token-for-parent-00000002",
      leaseGeneration: 5
    },
    stage: { key: "shot-plan", version: "2" }
  });
  const replay = await commitAtomicAgentTaskFanOut({
    db,
    plan: recoveredPlan,
    now: "2026-12-19T10:00:01.000Z"
  });

  assert.equal(replay.committed, true);
  assert.equal(replay.children[0].taskId, first.children[0].taskId);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  assert.equal(native.prepare("SELECT lease_generation FROM agent_task_events WHERE event_id = ?").get(originalPlan.children[0].eventId).lease_generation, 4);
  assert.equal(native.prepare("SELECT stage_version FROM agent_tasks WHERE id = 1").get().stage_version, "2");
  native.close();
});

test("conflicting child fingerprint rejects without writes", async () => {
  const { native, db } = setup();
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, idempotency_scope, idempotency_key, request_fingerprint, recovery_state) VALUES (?, ?, '{}', 'queued', 4, ?, ?, ?, 'ready')").run("production_manager", "episode_shot_plan_create", "workflow-child-v1", "parent:1:stage:shot-plan:agent:production_manager:v1", "sha256:old-fingerprint");
  await assert.rejects(() => commitAtomicAgentTaskFanOut({ db, plan: makePlan(), now: "2026-12-19T10:00:00.000Z" }), /different immutable input/);
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});

test("stale lease makes no partial changes", async () => {
  const { native, db } = setup();
  const plan = makePlan({ parent: { taskId: 1, agentId: "scriptwriter", leaseToken: "stale-lease-token-000000000000", leaseGeneration: 4 } });
  await assert.rejects(() => commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" }), /parent lease is stale/);
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});


test("replay accepts matching event provenance from an earlier lease generation", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  const child = plan.children[0];
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, idempotency_scope, idempotency_key, request_fingerprint, recovery_state) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, 'ready')")
    .run(child.agentId, child.taskType, child.inputDataJson, child.priority, child.idempotencyScope, child.idempotencyKey, child.requestFingerprint);
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type, lease_generation, stage_key, correlation_id, details_json) VALUES (?, 2, ?, 3, ?, ?, ?)")
    .run(child.eventId, child.eventType, plan.stage.key, String(plan.parent.taskId), child.eventDetails);
  const result = await commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" });
  assert.equal(result.committed, true);
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, plan.stage.key);
  assert.equal(native.prepare("SELECT lease_generation FROM agent_task_events WHERE event_id = ?").get(child.eventId).lease_generation, 3);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  native.close();
});

test("event identity collision with nullable correlation id rejects without writes", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  const child = plan.children[0];
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, idempotency_scope, idempotency_key, request_fingerprint, recovery_state) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, 'ready')")
    .run(child.agentId, child.taskType, child.inputDataJson, child.priority, child.idempotencyScope, child.idempotencyKey, child.requestFingerprint);
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type, stage_key, correlation_id, details_json) VALUES (?, 2, ?, ?, NULL, ?)")
    .run(child.eventId, child.eventType, plan.stage.key, child.eventDetails);
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" }),
    /event\/outbox identity conflicts/
  );
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});


test("event identity collision with nullable child identity rejects before committing parent", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  const child = plan.children[0];
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, recovery_state) VALUES (?, ?, ?, 'queued', ?, 'ready')")
    .run(child.agentId, child.taskType, child.inputDataJson, child.priority);
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type, stage_key, correlation_id, details_json) VALUES (?, 2, ?, ?, ?, ?)")
    .run(child.eventId, child.eventType, plan.stage.key, String(plan.parent.taskId), child.eventDetails);
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" }),
    /event\/outbox identity conflicts/
  );
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});


test("null child fingerprint is treated as an immutable identity conflict", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  const child = plan.children[0];
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, idempotency_scope, idempotency_key, request_fingerprint, recovery_state) VALUES (?, ?, ?, 'queued', ?, ?, ?, NULL, 'ready')")
    .run(child.agentId, child.taskType, child.inputDataJson, child.priority, child.idempotencyScope, child.idempotencyKey);
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" }),
    /different immutable input/
  );
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});

test("outbox event identity collision with a different task rejects before commit", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  const child = plan.children[0];
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, idempotency_scope, idempotency_key, request_fingerprint, recovery_state) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, 'ready')")
    .run(child.agentId, child.taskType, child.inputDataJson, child.priority, child.idempotencyScope, child.idempotencyKey, child.requestFingerprint);
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type, lease_generation, stage_key, correlation_id, details_json) VALUES (?, 2, ?, 4, ?, ?, ?)")
    .run(child.eventId, child.eventType, plan.stage.key, String(plan.parent.taskId), child.eventDetails);
  native.prepare("INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json) VALUES (?, 1, ?, ?, ?)")
    .run(child.eventId, child.outboxDedupeKey, child.outboxEventType, child.outboxPayload);
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" }),
    /event\/outbox identity conflicts/
  );
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  native.close();
});


test("same child fingerprint with different immutable columns is rejected", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  const child = plan.children[0];
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, status, priority, idempotency_scope, idempotency_key, request_fingerprint, recovery_state) VALUES (?, ?, ?, 'queued', ?, ?, ?, ?, 'ready')")
    .run(child.agentId, child.taskType, '{"different":true}', child.priority, child.idempotencyScope, child.idempotencyKey, child.requestFingerprint);
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan, now: "2026-12-19T10:00:00.000Z" }),
    /different immutable input/
  );
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});


test("malformed parent checkpoint is rejected without overwriting existing data", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_tasks SET checkpoint_json = ? WHERE id = 1").run("{not-json");
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan: makePlan(), now: "2026-12-19T10:00:00.000Z" }),
    /parent lease is stale/
  );
  const parent = native.prepare("SELECT stage_key, checkpoint_json FROM agent_tasks WHERE id=1").get();
  assert.equal(parent.stage_key, null);
  assert.equal(parent.checkpoint_json, "{not-json");
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});


test("duplicate event IDs and outbox dedupe keys are rejected before writes", async () => {
  const { native, db } = setup();
  const plan = makePlan();
  const original = plan.children[0];
  const duplicateEvent = {
    ...original,
    agentId: "visual_director",
    taskType: "visual_review",
    idempotencyKey: "parent:1:stage:shot-plan:agent:visual_director:v1",
    requestFingerprint: "sha256:other-child-fingerprint",
    outboxDedupeKey: "dispatch_other_child_0000000000001"
  };
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan: { ...plan, children: [original, duplicateEvent] }, now: "2026-12-19T10:00:00.000Z" }),
    /Duplicate event identity/
  );
  const duplicateDedupe = { ...duplicateEvent, eventId: "evt_other_fanout_child_0000000000001", outboxDedupeKey: original.outboxDedupeKey };
  await assert.rejects(
    () => commitAtomicAgentTaskFanOut({ db, plan: { ...plan, children: [original, duplicateDedupe] }, now: "2026-12-19T10:00:00.000Z" }),
    /Duplicate outbox dedupe identity/
  );
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});


test("maximum ten-child fan-out stays within D1's 100-bind statement limit", async () => {
  const { native, db } = setup();
  const base = makePlan().children[0];
  const children = Array.from({ length: 10 }, (_, index) => ({
    ...base,
    agentId: "agent_" + index,
    taskType: "task_type_" + index,
    idempotencyKey: "parent:1:stage:shot-plan:child:" + index,
    requestFingerprint: "sha256:child-fingerprint-" + index,
    eventId: "evt_fanout_child_" + String(index).padStart(16, "0"),
    outboxDedupeKey: "dispatch_fanout_child_" + String(index).padStart(16, "0")
  }));
  const result = await commitAtomicAgentTaskFanOut({
    db,
    plan: makePlan({ children }),
    now: "2026-12-19T10:00:00.000Z"
  });
  assert.equal(result.committed, true);
  assert.equal(result.children.length, 10);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 10);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 10);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 10);
  native.close();
});

test("later statement failure rolls back every preceding write", async () => {
  const { native, db } = setup();
  native.exec("CREATE TRIGGER force_event_failure BEFORE INSERT ON agent_task_events BEGIN SELECT RAISE(ABORT, 'forced event failure'); END;");
  await assert.rejects(() => commitAtomicAgentTaskFanOut({ db, plan: makePlan(), now: "2026-12-19T10:00:00.000Z" }), /forced event failure/);
  assert.equal(native.prepare("SELECT stage_key FROM agent_tasks WHERE id=1").get().stage_key, null);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks WHERE id<>1").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});
