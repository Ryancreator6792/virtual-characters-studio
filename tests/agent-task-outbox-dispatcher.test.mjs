import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { dispatchNextAgentTaskOutbox } from "../src/agents/agent-task-outbox-dispatcher.js";

const migration = fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8");

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}
class D1Adapter {
  constructor(native) { this.native = native; }
  prepare(sql) { return new Statement(this.native, sql); }
  async batch(statements) {
    this.native.exec("BEGIN");
    try {
      const results = statements.map(statement => {
        const result = this.native.prepare(statement.sql).run(...statement.values);
        return { meta: { changes: Number(result.changes) } };
      });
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
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, recovery_state) VALUES ('system_observer', 'task_queue_summary', '{}', 'ready')").run();
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, ?, ?)")
    .run("evt_orchestrator_0001", 1, "task_ready");
  native.prepare("INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json, available_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run("evt_orchestrator_0001", 1, "task:1:dispatch:v1", "agent_task_dispatch", JSON.stringify({ version: 1, taskId: 1, eventId: "evt_orchestrator_0001" }), "2026-12-19T10:00:00.000Z");
  return { native, db: new D1Adapter(native) };
}
const fixedCrypto = { getRandomValues(bytes) { bytes.fill(9); return bytes; }, subtle: webcrypto.subtle };
const now = "2026-12-19T10:00:00.000Z";
const clock = () => now;
const retryAt = async ({ attemptCount, now: base }) => new Date(Date.parse(base) + attemptCount * 60_000).toISOString();

test("returns idle without calling the transport when no event is due", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET available_at = ?").run("2026-12-19T10:01:00.000Z");
  let published = false;
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt, cryptoProvider: fixedCrypto,
    publish: async () => { published = true; }
  });
  assert.deepEqual(result, { dispatched: false, reason: "no_due_event" });
  assert.equal(published, false);
  native.close();
});

test("publishes stable dedupe identity then fenced-acknowledges without exposing lease data", async () => {
  const { native, db } = setup();
  let envelope;
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt, cryptoProvider: fixedCrypto,
    publish: async value => { envelope = value; }
  });
  assert.deepEqual(envelope, {
    eventId: "evt_orchestrator_0001",
    taskId: 1,
    idempotencyKey: "task:1:dispatch:v1",
    eventType: "agent_task_dispatch",
    payloadJson: '{"version":1,"taskId":1,"eventId":"evt_orchestrator_0001"}'
  });
  assert.equal(Object.hasOwn(envelope, "lease_token"), false);
  assert.equal(result.dispatched, true);
  assert.equal(result.acknowledged, true);
  assert.equal(result.reason, "delivered");
  assert.equal(Object.hasOwn(result, "leaseToken"), false);
  const row = native.prepare("SELECT delivery_state, lease_token FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "delivered");
  assert.equal(row.lease_token, null);
  native.close();
});

test("schedules a bounded retry when transport rejects the delivery", async () => {
  const { native, db } = setup();
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt, cryptoProvider: fixedCrypto,
    publish: async () => { throw new Error("transport failure"); }
  });
  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "retry_scheduled");
  const row = native.prepare("SELECT delivery_state, available_at, lease_token FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "pending");
  assert.equal(row.available_at, "2026-12-19T10:01:00.000Z");
  assert.equal(row.lease_token, null);
  native.close();
});

test("does not release a delivery when retry policy cannot produce a valid time", async () => {
  const { native, db } = setup();
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt: async () => "not-a-date", cryptoProvider: fixedCrypto,
    publish: async () => { throw new Error("ambiguous transport outcome"); }
  });
  assert.equal(result.reason, "retry_policy_unavailable");
  const row = native.prepare("SELECT delivery_state, lease_token FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "delivering");
  assert.equal(row.lease_token, "09".repeat(24));
  native.close();
});

test("does not acknowledge after the delivery lease expires during transport", async () => {
  const { native, db } = setup();
  let currentTime = now;
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock: () => currentTime, retryAt, leaseMs: 1000,
    cryptoProvider: fixedCrypto,
    publish: async () => { currentTime = "2026-12-19T10:00:01.001Z"; }
  });
  assert.equal(result.dispatched, true);
  assert.equal(result.acknowledged, false);
  assert.equal(result.reason, "published_ack_lost");
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "delivering");
  native.close();
});

test("reports published-but-ack-lost when another dispatcher replaces ownership", async () => {
  const { native, db } = setup();
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt, cryptoProvider: fixedCrypto,
    publish: async () => {
      native.prepare("UPDATE agent_task_outbox SET lease_token = ?, lease_expires_at = ?")
        .run("a".repeat(48), "2026-12-19T10:05:00.000Z");
    }
  });
  assert.equal(result.dispatched, true);
  assert.equal(result.acknowledged, false);
  assert.equal(result.reason, "published_ack_lost");
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "delivering");
  native.close();
});

test("reports and audits terminal dead-letter after the final dispatcher delivery attempt", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET attempt_count = 7").run();
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt, maxAttempts: 8, cryptoProvider: fixedCrypto,
    publish: async () => { throw new Error("final transport failure"); }
  });
  assert.equal(result.dispatched, false);
  assert.equal(result.reason, "dead_lettered");
  assert.equal(result.attemptCount, 8);
  const row = native.prepare("SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "dead_letter");
  assert.equal(row.lease_token, null);
  assert.equal(row.lease_expires_at, null);
  assert.equal(row.attempt_count, 8);
  const audit = native.prepare("SELECT event_type, correlation_id, details_json FROM agent_task_events WHERE event_type = ?").get("outbox_dead_lettered");
  assert.equal(audit.event_type, "outbox_dead_lettered");
  assert.equal(audit.correlation_id, "evt_orchestrator_0001");
  assert.deepEqual(JSON.parse(audit.details_json), {
    outboxEventId: "evt_orchestrator_0001",
    attemptCount: 8,
    reason: "max_attempts_exhausted"
  });
  const task = native.prepare("SELECT status, recovery_state, error_message FROM agent_tasks WHERE id = 1").get();
  assert.equal(task.status, "failed");
  assert.equal(task.recovery_state, "dead_letter");
  assert.match(task.error_message, /outbox exhausted/);
  native.close();
});

test("requires trusted transport, clock, and explicit retry policy", async () => {
  const { native, db } = setup();
  await assert.rejects(() => dispatchNextAgentTaskOutbox({ db, retryAt, clock }), /publish function/);
  await assert.rejects(() => dispatchNextAgentTaskOutbox({ db, publish: async () => {}, clock }), /retryAt policy/);
  await assert.rejects(() => dispatchNextAgentTaskOutbox({ db, publish: async () => {}, retryAt, clock: 1 }), /clock function/);
  native.close();
});

test("dispatcher preserves the claimed lease when final-attempt audit insertion collides", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET attempt_count = 7").run();
  const auditId = "outbox_dlq_v1_" + createHash("sha256")
    .update("vcs-agent-task-outbox-dead-letter-v1:evt_orchestrator_0001")
    .digest("hex");
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, 1, 'unrelated_event')")
    .run(auditId);

  await assert.rejects(() => dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt, maxAttempts: 8, cryptoProvider: fixedCrypto,
    publish: async () => { throw new Error("final transport failure"); }
  }));

  const row = native.prepare(
    "SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox"
  ).get();
  assert.equal(row.delivery_state, "delivering");
  assert.equal(row.lease_token, "09".repeat(24));
  assert.equal(row.lease_expires_at, "2026-12-19T10:00:30.000Z");
  assert.equal(row.attempt_count, 8);
  assert.equal(
    native.prepare("SELECT event_type FROM agent_task_events WHERE event_id = ?").get(auditId).event_type,
    "unrelated_event"
  );
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM agent_task_events WHERE event_type = ?").get("outbox_dead_lettered").count,
    0
  );
  native.close();
});

test("keeps the lease fenced when the post-publish acknowledgement clock is invalid", async () => {
  const { native, db } = setup();
  let clockCalls = 0;
  let publishCalls = 0;
  await assert.rejects(() => dispatchNextAgentTaskOutbox({
    db,
    now,
    clock: () => {
      clockCalls += 1;
      return "invalid-clock-value";
    },
    retryAt,
    cryptoProvider: fixedCrypto,
    publish: async () => { publishCalls += 1; }
  }), /clock result must be a valid timestamp/);

  assert.equal(publishCalls, 1);
  assert.equal(clockCalls, 1);
  const row = native.prepare(
    "SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox"
  ).get();
  assert.equal(row.delivery_state, "delivering");
  assert.equal(row.lease_token, "09".repeat(24));
  assert.equal(row.lease_expires_at, "2026-12-19T10:00:30.000Z");
  assert.equal(row.attempt_count, 1);
  native.close();
});

test("keeps the lease fenced when the post-failure retry clock is invalid", async () => {
  const { native, db } = setup();
  let clockCalls = 0;
  let publishCalls = 0;
  const result = await dispatchNextAgentTaskOutbox({
    db,
    now,
    clock: () => {
      clockCalls += 1;
      return "invalid-clock-value";
    },
    retryAt,
    cryptoProvider: fixedCrypto,
    publish: async () => {
      publishCalls += 1;
      throw new Error("ambiguous transport outcome");
    }
  });

  assert.deepEqual(result, {
    dispatched: false,
    reason: "retry_policy_unavailable",
    eventId: "evt_orchestrator_0001",
    attemptCount: 1
  });
  assert.equal(publishCalls, 1);
  assert.equal(clockCalls, 1);
  const row = native.prepare(
    "SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox"
  ).get();
  assert.equal(row.delivery_state, "delivering");
  assert.equal(row.lease_token, "09".repeat(24));
  assert.equal(row.lease_expires_at, "2026-12-19T10:00:30.000Z");
  assert.equal(row.attempt_count, 1);
  native.close();
});


test("prevents a stale publisher from acknowledging after an expired lease is reclaimed", async () => {
  const { native, db } = setup();
  let firstNow = now;
  let secondNow = "2026-12-19T10:00:30.001Z";
  let cryptoCalls = 0;
  const rotatingCrypto = {
    getRandomValues(bytes) {
      cryptoCalls += 1;
      bytes.fill(cryptoCalls === 1 ? 9 : 8);
      return bytes;
    },
    subtle: webcrypto.subtle
  };

  let releaseFirstPublish;
  let signalFirstPublishStarted;
  const firstPublishStarted = new Promise(resolve => {
    signalFirstPublishStarted = resolve;
  });
  const firstPublish = new Promise(resolve => {
    releaseFirstPublish = resolve;
  });

  const firstDispatch = dispatchNextAgentTaskOutbox({
    db,
    now: firstNow,
    clock: () => firstNow,
    retryAt,
    cryptoProvider: rotatingCrypto,
    publish: async () => {
      signalFirstPublishStarted();
      await firstPublish;
    }
  });

  await firstPublishStarted;
  const secondDispatch = await dispatchNextAgentTaskOutbox({
    db,
    now: secondNow,
    clock: () => secondNow,
    retryAt,
    cryptoProvider: rotatingCrypto,
    publish: async () => {}
  });

  assert.deepEqual(secondDispatch, {
    dispatched: true,
    acknowledged: true,
    reason: "delivered",
    eventId: "evt_orchestrator_0001",
    attemptCount: 2
  });

  firstNow = "2026-12-19T10:00:31.001Z";
  releaseFirstPublish();
  const firstResult = await firstDispatch;

  assert.deepEqual(firstResult, {
    dispatched: true,
    acknowledged: false,
    reason: "published_ack_lost",
    eventId: "evt_orchestrator_0001",
    attemptCount: 1
  });
  const row = native.prepare(
    "SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox"
  ).get();
  assert.equal(row.delivery_state, "delivered");
  assert.equal(row.lease_token, null);
  assert.equal(row.lease_expires_at, null);
  assert.equal(row.attempt_count, 2);
  assert.equal(cryptoCalls, 2);
  native.close();
});


test("prevents a stale failed publisher from releasing a reclaimed lease for retry", async () => {
  const { native, db } = setup();
  let firstNow = now;
  const secondNow = "2026-12-19T10:00:30.001Z";
  let cryptoCalls = 0;
  const rotatingCrypto = {
    getRandomValues(bytes) {
      cryptoCalls += 1;
      bytes.fill(cryptoCalls === 1 ? 9 : 8);
      return bytes;
    },
    subtle: webcrypto.subtle
  };

  let rejectFirstPublish;
  let signalFirstPublishStarted;
  const firstPublishStarted = new Promise(resolve => {
    signalFirstPublishStarted = resolve;
  });
  const firstPublish = new Promise((resolve, reject) => {
    rejectFirstPublish = reject;
  });

  let releaseSecondPublish;
  let signalSecondPublishStarted;
  const secondPublishStarted = new Promise(resolve => {
    signalSecondPublishStarted = resolve;
  });
  const secondPublish = new Promise(resolve => {
    releaseSecondPublish = resolve;
  });

  const firstDispatch = dispatchNextAgentTaskOutbox({
    db,
    now,
    clock: () => firstNow,
    retryAt,
    cryptoProvider: rotatingCrypto,
    publish: async () => {
      signalFirstPublishStarted();
      await firstPublish;
    }
  });

  await firstPublishStarted;
  const secondDispatch = dispatchNextAgentTaskOutbox({
    db,
    now: secondNow,
    clock: () => secondNow,
    retryAt,
    cryptoProvider: rotatingCrypto,
    publish: async () => {
      signalSecondPublishStarted();
      await secondPublish;
    }
  });

  await secondPublishStarted;
  firstNow = "2026-12-19T10:00:31.001Z";
  rejectFirstPublish(new Error("late transport failure"));
  const firstResult = await firstDispatch;

  assert.deepEqual(firstResult, {
    dispatched: false,
    reason: "lease_lost",
    eventId: "evt_orchestrator_0001",
    attemptCount: 1
  });
  const claimedRow = native.prepare(
    "SELECT delivery_state, lease_token, lease_expires_at, attempt_count, available_at FROM agent_task_outbox"
  ).get();
  assert.equal(claimedRow.delivery_state, "delivering");
  assert.equal(claimedRow.lease_token, "08".repeat(24));
  assert.equal(claimedRow.lease_expires_at, "2026-12-19T10:01:00.001Z");
  assert.equal(claimedRow.attempt_count, 2);
  assert.equal(claimedRow.available_at, "2026-12-19T10:00:00.000Z");

  releaseSecondPublish();
  const secondResult = await secondDispatch;
  assert.deepEqual(secondResult, {
    dispatched: true,
    acknowledged: true,
    reason: "delivered",
    eventId: "evt_orchestrator_0001",
    attemptCount: 2
  });
  assert.equal(cryptoCalls, 2);
  const finalRow = native.prepare(
    "SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox"
  ).get();
  assert.equal(finalRow.delivery_state, "delivered");
  assert.equal(finalRow.lease_token, null);
  assert.equal(finalRow.lease_expires_at, null);
  assert.equal(finalRow.attempt_count, 2);
  native.close();
});


test("keeps the outbox lease fenced when retry policy returns a past timestamp", async () => {
  const { native, db } = setup();
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt: async () => "2026-12-19T09:59:59.999Z",
    cryptoProvider: fixedCrypto,
    publish: async () => { throw new Error("transport failure"); }
  });
  assert.equal(result.reason, "retry_policy_unavailable");
  const row = native.prepare("SELECT delivery_state, lease_token, available_at FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "delivering");
  assert.equal(row.lease_token, "09".repeat(24));
  assert.equal(row.available_at, now);
  native.close();
});

test("keeps the outbox lease fenced when retry policy exceeds the 15-minute maximum", async () => {
  const { native, db } = setup();
  const result = await dispatchNextAgentTaskOutbox({
    db, now, clock, retryAt: async () => "2026-12-19T10:15:00.001Z",
    cryptoProvider: fixedCrypto,
    publish: async () => { throw new Error("transport failure"); }
  });
  assert.equal(result.reason, "retry_policy_unavailable");
  const row = native.prepare("SELECT delivery_state, lease_token, available_at FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "delivering");
  assert.equal(row.lease_token, "09".repeat(24));
  assert.equal(row.available_at, now);
  native.close();
});
