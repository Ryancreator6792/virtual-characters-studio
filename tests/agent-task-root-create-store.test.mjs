import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { webcrypto } from "node:crypto";
import { createAtomicIdempotentRootAgentTask } from "../src/agents/agent-task-root-create-store.js";
import { handleAgentTaskRoute } from "../src/agents/agent-task-route.js";

const migration = fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8");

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
  return { native, db: new D1Adapter(native) };
}
const request = (overrides = {}) => ({
  db: currentDb,
  creatorAgentId: "production_manager",
  agentId: "scriptwriter",
  taskType: "episode_outline_draft",
  inputData: { topic: "Atomic story", style: "cinematic" },
  idempotencyScope: "owner-admin-api-v1",
  idempotencyKey: "request-0001",
  cryptoProvider: webcrypto,
  ...overrides
});
let currentDb;

test("creates task, initial lifecycle event and dispatch outbox in one batch", async () => {
  const { native, db } = setup();
  currentDb = db;
  const result = await createAtomicIdempotentRootAgentTask(request());
  assert.equal(result.created, true);
  assert.equal(result.reused, false);
  assert.equal(result.task.status, "queued");
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  const event = native.prepare("SELECT * FROM agent_task_events").get();
  const outbox = native.prepare("SELECT * FROM agent_task_outbox").get();
  assert.equal(event.task_id, result.task.id);
  assert.equal(event.event_type, "task_created");
  assert.equal(outbox.task_id, result.task.id);
  assert.equal(outbox.event_id, result.eventId);
  assert.equal(outbox.delivery_state, "pending");
  assert.deepEqual(JSON.parse(outbox.payload_json), {
    version: 1, taskId: result.task.id, eventId: result.eventId
  });
  native.close();
});

test("replays the same key and payload without duplicating task, event or outbox", async () => {
  const { native, db } = setup();
  currentDb = db;
  const first = await createAtomicIdempotentRootAgentTask(request());
  const second = await createAtomicIdempotentRootAgentTask(request({ inputData: { style: "cinematic", topic: "Atomic story" } }));
  assert.equal(second.created, false);
  assert.equal(second.reused, true);
  assert.equal(second.task.id, first.task.id);
  assert.equal(second.eventId, first.eventId);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  native.close();
});

test("rejects reuse of a key with different immutable request data", async () => {
  const { native, db } = setup();
  currentDb = db;
  await createAtomicIdempotentRootAgentTask(request());
  await assert.rejects(
    () => createAtomicIdempotentRootAgentTask(request({ inputData: { topic: "Changed story" } })),
    /Idempotency key conflict/
  );
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  native.close();
});

test("keeps different idempotency scopes isolated", async () => {
  const { native, db } = setup();
  currentDb = db;
  const first = await createAtomicIdempotentRootAgentTask(request());
  const second = await createAtomicIdempotentRootAgentTask(request({ idempotencyScope: "owner-admin-api-v2" }));
  assert.notEqual(first.task.id, second.task.id);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 2);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 2);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 2);
  native.close();
});

test("rejects an event identity collision without inserting a root task", async () => {
  const { native, db } = setup();
  currentDb = db;
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data) VALUES ('scriptwriter', 'episode_outline_draft', '{}')").run();
  const digest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode("owner-admin-api-v1\u0000request-0001"));
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  const eventId = "task-created-v1-" + hash;
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type, lease_generation) VALUES (?, 1, 'different_event', 0)").run(eventId);
  await assert.rejects(() => createAtomicIdempotentRootAgentTask(request()), /Atomic task creation rejected/);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});

test("requires D1 batch support and a valid idempotency identity", async () => {
  const { db } = setup();
  await assert.rejects(() => createAtomicIdempotentRootAgentTask({ ...request(), db: { prepare: db.prepare.bind(db) } }), /atomic batch support/);
  await assert.rejects(() => createAtomicIdempotentRootAgentTask(request({ idempotencyKey: "" })), /idempotencyKey is required/);
});

test("rejects task types outside the durable executor allowlist before writing", async () => {
  const { native, db } = setup();
  currentDb = db;
  await assert.rejects(
    () => createAtomicIdempotentRootAgentTask(request({ taskType: "write_script" })),
    /Task type is not enabled for durable execution/
  );
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});

test("rejects an agent that does not match the durable task policy before writing", async () => {
  const { native, db } = setup();
  currentDb = db;
  await assert.rejects(
    () => createAtomicIdempotentRootAgentTask(request({ agentId: "production_manager" })),
    /Task type requires agent scriptwriter/
  );
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 0);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 0);
  native.close();
});

test("durable root route requires an idempotency key and replays safely", async () => {
  const { native, db } = setup();
  const env = {
    ADMIN_API_TOKEN: "route-test-token",
    DB: db,
    DURABLE_AGENT_EXECUTOR_ENABLED: "true",
    DURABLE_AGENT_ROOT_CREATE_ENABLED: "true",
    AI: { async run() { throw new Error("AI must not be called"); } }
  };
  const makeRequest = (key, topic = "Route story", taskType = "episode_outline_draft", agentId = "scriptwriter") => new Request("https://example.com/api/agent-tasks", {
    method: "POST",
    headers: {
      Authorization: "Bearer route-test-token",
      "Content-Type": "application/json",
      ...(key === null ? {} : { "Idempotency-Key": key })
    },
    body: JSON.stringify({
      agentId,
      taskType,
      inputData: { topic }
    })
  });

  const missing = await handleAgentTaskRoute(makeRequest(null), env);
  assert.equal(missing.status, 400);
  assert.equal((await missing.json()).reason, "idempotency_key_required");

  const unsupported = await handleAgentTaskRoute(makeRequest("route-invalid-type", "Invalid", "write_script"), env);
  assert.equal(unsupported.status, 400);

  const mismatchedAgent = await handleAgentTaskRoute(makeRequest("route-agent-mismatch", "Mismatch", "episode_outline_draft", "production_manager"), env);
  assert.equal(mismatchedAgent.status, 400);

  const first = await handleAgentTaskRoute(makeRequest("route-key-1"), env);
  assert.equal(first.status, 201);
  const firstBody = await first.json();
  assert.equal(firstBody.created, true);

  const replay = await handleAgentTaskRoute(makeRequest("route-key-1"), env);
  assert.equal(replay.status, 200);
  const replayBody = await replay.json();
  assert.equal(replayBody.reused, true);
  assert.equal(replayBody.task.id, firstBody.task.id);

  const conflict = await handleAgentTaskRoute(makeRequest("route-key-1", "Different"), env);
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).reason, "idempotency_conflict");

  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_tasks").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_events").get().n, 1);
  assert.equal(native.prepare("SELECT COUNT(*) AS n FROM agent_task_outbox").get().n, 1);
  native.close();
});
