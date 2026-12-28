import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { webcrypto } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import {
  claimNextAgentTaskOutbox,
  markAgentTaskOutboxDelivered,
  releaseAgentTaskOutboxForRetry
} from "../src/agents/agent-task-outbox-dispatch-store.js";

const migration = fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8");

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async run() {
    const result = this.db.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
  async all() {
    return { results: this.db.prepare(this.sql).all(...this.values) };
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
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data, recovery_state) VALUES ('scriptwriter', 'write_script', '{}', 'ready')").run();
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES ('evt_dispatch_test_0001', 1, 'test')").run();
  native.prepare("INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json, available_at) VALUES ('evt_dispatch_test_0001', 1, 'dedupe-test-0001', 'agent_task_dispatch', '{\"v\":1}', '2026-12-19T10:00:00.000Z')").run();
  return { native, db: new D1Adapter(native) };
}
const fixedCrypto = { getRandomValues(bytes) { bytes.fill(7); return bytes; }, subtle: webcrypto.subtle };


test("returns a bounded read-only dead-letter inventory without sensitive outbox data", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET delivery_state='dead_letter', attempt_count=8, payload_json=?, dedupe_key=?")
    .run('{"secret":"PRIVATE PAYLOAD"}', "PRIVATE DEDUPE KEY");
  native.prepare("UPDATE agent_tasks SET status='failed', recovery_state='dead_letter', lease_token=?, error_message=?")
    .run("PRIVATE LEASE TOKEN", "PRIVATE ERROR");
  const { getDeadLetterAgentTaskOutboxReport } = await import("../src/agents/agent-task-outbox-dispatch-store.js");
  const report = await getDeadLetterAgentTaskOutboxReport({ db, now: "2026-12-24T10:00:00.000Z" });
  assert.equal(report.observedAt, "2026-12-24T10:00:00.000Z");
  assert.equal(report.source, "agent_task_outbox + agent_tasks");
  assert.equal(report.returnedItems, 1);
  assert.equal(report.items[0].eventId, "evt_dispatch_test_0001");
  assert.equal(report.items[0].attemptCount, 8);
  assert.equal(report.items[0].task.recoveryState, "dead_letter");
  assert.equal(report.safety.readOnly, true);
  assert.equal(report.safety.databaseWrites, false);
  assert.doesNotMatch(JSON.stringify(report), /PRIVATE PAYLOAD|PRIVATE DEDUPE KEY|PRIVATE LEASE TOKEN|PRIVATE ERROR/);
  native.close();
});

test("validates dead-letter inventory limits and does not write", async () => {
  const { native, db } = setup();
  const { getDeadLetterAgentTaskOutboxReport } = await import("../src/agents/agent-task-outbox-dispatch-store.js");
  await assert.rejects(() => getDeadLetterAgentTaskOutboxReport({ db, limit: 51 }), /limit is invalid/);
  native.prepare("UPDATE agent_task_outbox SET delivery_state='dead_letter'").run();
  const report = await getDeadLetterAgentTaskOutboxReport({ db, limit: 1 });
  assert.equal(report.limit, 1);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "dead_letter");
  native.close();
});

test("claims one due pending event with a bounded lease and increments attempts", async () => {
  const { native, db } = setup();
  const claimed = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", leaseMs: 5000, cryptoProvider: fixedCrypto });
  assert.equal(claimed.event_id, "evt_dispatch_test_0001");
  assert.equal(claimed.attempt_count, 1);
  assert.equal(claimed.lease_expires_at, "2026-12-19T10:00:05.000Z");
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "delivering");
  native.close();
});

test("rejects an outbox delivery lease shorter than one second", async () => {
  const { native, db } = setup();
  await assert.rejects(
    () => claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", leaseMs: 999, cryptoProvider: fixedCrypto }),
    /leaseMs must be between 1000 and 300000/
  );
  assert.equal(native.prepare("SELECT delivery_state, attempt_count FROM agent_task_outbox").get().delivery_state, "pending");
  assert.equal(native.prepare("SELECT attempt_count FROM agent_task_outbox").get().attempt_count, 0);
  native.close();
});

test("does not claim an event before its available_at time", async () => {
  const { native, db } = setup();
  const claimed = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T09:59:59.000Z", cryptoProvider: fixedCrypto });
  assert.equal(claimed, null);
  native.close();
});

test("expired delivery lease can be reclaimed with a new fencing token", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET delivery_state='delivering', lease_token=?, lease_expires_at=?, attempt_count=1").run("a".repeat(48), "2026-12-19T10:00:00.000Z");
  const claimed = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:01.000Z", cryptoProvider: fixedCrypto });
  assert.equal(claimed.attempt_count, 2);
  assert.equal(claimed.lease_token, "07".repeat(24));
  native.close();
});

test("stale worker cannot acknowledge after its lease has been replaced", async () => {
  const { native, db } = setup();
  const first = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", leaseMs: 1000, cryptoProvider: fixedCrypto });
  native.prepare("UPDATE agent_task_outbox SET lease_token=?, lease_expires_at=?").run("b".repeat(48), "2026-12-19T10:01:00.000Z");
  const ack = await markAgentTaskOutboxDelivered({ db, eventId: first.event_id, leaseToken: first.lease_token, now: "2026-12-19T10:00:01.000Z" });
  assert.equal(ack, false);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "delivering");
  native.close();
});

test("valid worker can acknowledge delivery exactly once", async () => {
  const { native, db } = setup();
  const claim = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", cryptoProvider: fixedCrypto });
  const ack = await markAgentTaskOutboxDelivered({ db, eventId: claim.event_id, leaseToken: claim.lease_token, now: "2026-12-19T10:00:01.000Z" });
  assert.equal(ack, true);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "delivered");
  assert.equal(native.prepare("SELECT lease_token FROM agent_task_outbox").get().lease_token, null);
  native.close();
});

test("failed event is rescheduled with caller-supplied retry time", async () => {
  const { native, db } = setup();
  const claim = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", cryptoProvider: fixedCrypto });
  const released = await releaseAgentTaskOutboxForRetry({
    db, eventId: claim.event_id, leaseToken: claim.lease_token,
    now: "2026-12-19T10:00:01.000Z", retryAt: "2026-12-19T10:01:00.000Z"
  });
  assert.equal(released, true);
  const row = native.prepare("SELECT delivery_state, available_at, lease_token FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "pending");
  assert.equal(row.available_at, "2026-12-19T10:01:00.000Z");
  assert.equal(row.lease_token, null);
  native.close();
});

test("delivery moves to dead letter at the configured attempt limit", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET attempt_count=7").run();
  const claim = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", cryptoProvider: fixedCrypto });
  const released = await releaseAgentTaskOutboxForRetry({
    db, eventId: claim.event_id, leaseToken: claim.lease_token,
    now: "2026-12-19T10:00:01.000Z", retryAt: "2026-12-19T10:01:00.000Z", maxAttempts: 8,
    cryptoProvider: fixedCrypto
  });
  assert.equal(released, true);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "dead_letter");
  native.close();
});

test("expired worker cannot release an event after lease expiry", async () => {
  const { native, db } = setup();
  const claim = await claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", leaseMs: 1000, cryptoProvider: fixedCrypto });
  const released = await releaseAgentTaskOutboxForRetry({
    db, eventId: claim.event_id, leaseToken: claim.lease_token,
    now: "2026-12-19T10:00:01.000Z", retryAt: "2026-12-19T10:01:00.000Z"
  });
  assert.equal(released, false);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "delivering");
  native.close();
});


test("an expired final-attempt lease is dead-lettered instead of being claimed again", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET delivery_state='delivering', lease_token=?, lease_expires_at=?, attempt_count=8")
    .run("c".repeat(48), "2026-12-19T10:00:00.000Z");
  const claimed = await claimNextAgentTaskOutbox({
    db, now: "2026-12-19T10:00:01.000Z", maxAttempts: 8, cryptoProvider: fixedCrypto
  });
  assert.equal(claimed, null);
  const row = native.prepare("SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "dead_letter");
  assert.equal(row.lease_token, null);
  assert.equal(row.lease_expires_at, null);
  assert.equal(row.attempt_count, 8);
  const audit = native.prepare("SELECT event_type, correlation_id, details_json FROM agent_task_events WHERE event_type = ?").get("outbox_dead_lettered");
  assert.equal(audit.event_type, "outbox_dead_lettered");
  assert.equal(audit.correlation_id, "evt_dispatch_test_0001");
  assert.deepEqual(JSON.parse(audit.details_json), { outboxEventId: "evt_dispatch_test_0001", attemptCount: 8, reason: "max_attempts_exhausted" });
  const task = native.prepare("SELECT status, recovery_state, error_message FROM agent_tasks WHERE id = 1").get();
  assert.equal(task.status, "failed");
  assert.equal(task.recovery_state, "dead_letter");
  assert.match(task.error_message, /outbox exhausted/);
  native.close();
});

test("a pending event already at its attempt cap is dead-lettered before claim", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET attempt_count=8").run();
  const claimed = await claimNextAgentTaskOutbox({
    db, now: "2026-12-19T10:00:00.000Z", maxAttempts: 8, cryptoProvider: fixedCrypto
  });
  assert.equal(claimed, null);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "dead_letter");
  assert.equal(native.prepare("SELECT COUNT(*) AS count FROM agent_task_events WHERE event_type = ?").get("outbox_dead_lettered").count, 1);
  native.close();
});

test("dead-letters a non-dispatch outbox event without changing task lifecycle", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET event_type = ?, attempt_count = 8")
    .run("non_dispatch_notification");
  const claimed = await claimNextAgentTaskOutbox({
    db, now: "2026-12-19T10:00:00.000Z", maxAttempts: 8, cryptoProvider: fixedCrypto
  });
  assert.equal(claimed, null);
  const task = native.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id = 1").get();
  assert.equal(task.status, "queued");
  assert.equal(task.recovery_state, "ready");
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "dead_letter");
  native.close();
});

test("rejects an oversized lease duration and missing secure randomness", async () => {
  const { native, db } = setup();
  await assert.rejects(() => claimNextAgentTaskOutbox({ db, leaseMs: 300001, cryptoProvider: fixedCrypto }), /leaseMs must be between 1000 and 300000/);
  await assert.rejects(() => claimNextAgentTaskOutbox({ db, cryptoProvider: null }), /secure random source/);
  native.close();
});


test("terminal retry failure atomically records its dead-letter audit event", async () => {
  const { native, db } = setup();
  const claim = await claimNextAgentTaskOutbox({
    db, now: "2026-12-19T10:00:00.000Z", maxAttempts: 1, cryptoProvider: fixedCrypto
  });
  const released = await releaseAgentTaskOutboxForRetry({
    db,
    eventId: claim.event_id,
    leaseToken: claim.lease_token,
    now: "2026-12-19T10:00:01.000Z",
    retryAt: "2026-12-19T10:01:00.000Z",
    maxAttempts: 1,
    cryptoProvider: fixedCrypto
  });
  assert.equal(released, true);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "dead_letter");
  const audit = native.prepare("SELECT event_type, correlation_id, details_json FROM agent_task_events WHERE event_type = ?").get("outbox_dead_lettered");
  assert.equal(audit.correlation_id, claim.event_id);
  assert.deepEqual(JSON.parse(audit.details_json), {
    outboxEventId: claim.event_id,
    attemptCount: 1,
    reason: "max_attempts_exhausted"
  });
  const task = native.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id = 1").get();
  assert.equal(task.status, "failed");
  assert.equal(task.recovery_state, "dead_letter");
  native.close();
});

test("dead-letter audit identity collision rolls back the outbox state transition", async () => {
  const { native, db } = setup();
  const { createHash } = await import("node:crypto");
  const auditId = "outbox_dlq_v1_" + createHash("sha256")
    .update("vcs-agent-task-outbox-dead-letter-v1:evt_dispatch_test_0001")
    .digest("hex");
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, 1, 'unrelated_event')")
    .run(auditId);
  native.prepare("UPDATE agent_task_outbox SET attempt_count = 8").run();

  await assert.rejects(() => claimNextAgentTaskOutbox({
    db,
    now: "2026-12-19T10:00:00.000Z",
    maxAttempts: 8,
    cryptoProvider: fixedCrypto
  }));
  const row = native.prepare("SELECT delivery_state, attempt_count FROM agent_task_outbox").get();
  assert.equal(row.delivery_state, "pending");
  assert.equal(row.attempt_count, 8);
  assert.equal(native.prepare("SELECT event_type FROM agent_task_events WHERE event_id = ?").get(auditId).event_type, "unrelated_event");
  native.close();
});

test("claimed final-attempt audit identity collision rolls back the terminal transition", async () => {
  const { native, db } = setup();
  const claim = await claimNextAgentTaskOutbox({
    db,
    now: "2026-12-19T10:00:00.000Z",
    maxAttempts: 1,
    cryptoProvider: fixedCrypto
  });
  const { createHash } = await import("node:crypto");
  const auditId = "outbox_dlq_v1_" + createHash("sha256")
    .update("vcs-agent-task-outbox-dead-letter-v1:evt_dispatch_test_0001")
    .digest("hex");
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, 1, 'unrelated_event')")
    .run(auditId);

  await assert.rejects(() => releaseAgentTaskOutboxForRetry({
    db,
    eventId: claim.event_id,
    leaseToken: claim.lease_token,
    now: "2026-12-19T10:00:01.000Z",
    retryAt: "2026-12-19T10:01:00.000Z",
    maxAttempts: 1,
    cryptoProvider: fixedCrypto
  }));

  const row = native.prepare(
    "SELECT delivery_state, lease_token, lease_expires_at, attempt_count FROM agent_task_outbox"
  ).get();
  assert.equal(row.delivery_state, "delivering");
  assert.equal(row.lease_token, claim.lease_token);
  assert.equal(row.lease_expires_at, claim.lease_expires_at);
  assert.equal(row.attempt_count, 1);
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

test("concurrent exhausted-outbox cleanup creates one audit event and one terminal transition", async () => {
  const { native, db } = setup();
  native.prepare("UPDATE agent_task_outbox SET attempt_count = 8").run();
  await Promise.all([
    claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", maxAttempts: 8, cryptoProvider: fixedCrypto }),
    claimNextAgentTaskOutbox({ db, now: "2026-12-19T10:00:00.000Z", maxAttempts: 8, cryptoProvider: fixedCrypto })
  ]);
  assert.equal(native.prepare("SELECT delivery_state FROM agent_task_outbox").get().delivery_state, "dead_letter");
  assert.equal(native.prepare("SELECT COUNT(*) AS count FROM agent_task_events WHERE event_type = ?").get("outbox_dead_lettered").count, 1);
  native.close();
});


function seedChildOutbox(native, { parentStatus = "processing", correlationId = "1", detailsJson = '{"parentTaskId":1}', attemptCount = 0 } = {}) {
  native.prepare("UPDATE agent_tasks SET status = ? WHERE id = 1").run(parentStatus);
  native.prepare("UPDATE agent_task_outbox SET delivery_state = 'delivered' WHERE event_id = 'evt_dispatch_test_0001'").run();
  native.prepare(
    "INSERT INTO agent_tasks (id, agent_role, task_type, input_data, status, priority, attempts, recovery_state) " +
    "VALUES (2, 'production_manager', 'episode_shot_plan_create', '{}', 'queued', 5, 0, 'ready')"
  ).run();
  native.prepare(
    "INSERT INTO agent_task_events (event_id, task_id, event_type, correlation_id, details_json) " +
    "VALUES ('evt_child_dispatch_0001', 2, 'child_task_queued', ?, ?)"
  ).run(correlationId, detailsJson);
  native.prepare(
    "INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json, available_at, attempt_count) " +
    "VALUES ('evt_child_dispatch_0001', 2, 'dedupe-child-0001', 'agent_task_dispatch', '{\"schemaVersion\":\"1\"}', '2026-12-19T10:00:00.000Z', ?)"
  ).run(attemptCount);
}

test("holds child outbox delivery until its correlated parent is completed", async () => {
  const { native, db } = setup();
  seedChildOutbox(native, { parentStatus: "processing", correlationId: "1" });

  const blocked = await claimNextAgentTaskOutbox({
    db,
    now: "2026-12-19T10:00:00.000Z",
    cryptoProvider: fixedCrypto
  });
  assert.equal(blocked, null);
  const pending = native.prepare(
    "SELECT delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = 'evt_child_dispatch_0001'"
  ).get();
  assert.equal(pending.delivery_state, "pending");
  assert.equal(pending.attempt_count, 0);

  native.prepare("UPDATE agent_tasks SET status = 'completed', completed_at = ? WHERE id = 1")
    .run("2026-12-19T10:00:01.000Z");
  const released = await claimNextAgentTaskOutbox({
    db,
    now: "2026-12-19T10:00:02.000Z",
    cryptoProvider: fixedCrypto
  });
  assert.equal(released.event_id, "evt_child_dispatch_0001");
  assert.equal(released.task_id, 2);
  assert.equal(released.attempt_count, 1);
  native.close();
});

test("does not dead-letter an exhausted child event while its parent is still processing", async () => {
  const { native, db } = setup();
  seedChildOutbox(native, {
    parentStatus: "processing",
    correlationId: "1",
    attemptCount: 8
  });

  const blocked = await claimNextAgentTaskOutbox({
    db,
    now: "2026-12-19T10:00:00.000Z",
    maxAttempts: 8,
    cryptoProvider: fixedCrypto
  });
  assert.equal(blocked, null);
  let childOutbox = native.prepare(
    "SELECT delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = 'evt_child_dispatch_0001'"
  ).get();
  assert.equal(childOutbox.delivery_state, "pending");
  assert.equal(childOutbox.attempt_count, 8);
  assert.equal(
    native.prepare("SELECT status FROM agent_tasks WHERE id = 2").get().status,
    "queued"
  );

  native.prepare("UPDATE agent_tasks SET status = 'completed', completed_at = ? WHERE id = 1")
    .run("2026-12-19T10:00:01.000Z");
  const afterParentCompletion = await claimNextAgentTaskOutbox({
    db,
    now: "2026-12-19T10:00:02.000Z",
    maxAttempts: 8,
    cryptoProvider: fixedCrypto
  });
  assert.equal(afterParentCompletion, null);
  childOutbox = native.prepare(
    "SELECT delivery_state, attempt_count FROM agent_task_outbox WHERE event_id = 'evt_child_dispatch_0001'"
  ).get();
  assert.equal(childOutbox.delivery_state, "dead_letter");
  assert.equal(childOutbox.attempt_count, 8);
  assert.equal(
    native.prepare("SELECT status, recovery_state FROM agent_tasks WHERE id = 2").get().status,
    "failed"
  );
  assert.equal(
    native.prepare("SELECT COUNT(*) AS count FROM agent_task_events WHERE event_type = 'outbox_dead_lettered'").get().count,
    1
  );
  native.close();
});

test("malformed or missing child-parent correlation identities fail closed", async () => {
  for (const candidate of [
    { correlationId: null },
    { correlationId: "" },
    { correlationId: "not-a-task-id" },
    { correlationId: "01" },
    { correlationId: "999" },
    { correlationId: "1", detailsJson: '{"parentTaskId":2}' },
    { correlationId: "1", detailsJson: "{not-json" }
  ]) {
    const { native, db } = setup();
    seedChildOutbox(native, { parentStatus: "completed", ...candidate });

    const claimed = await claimNextAgentTaskOutbox({
      db,
      now: "2026-12-19T10:00:00.000Z",
      cryptoProvider: fixedCrypto
    });
    assert.equal(claimed, null, String(candidate.correlationId));
    assert.equal(
      native.prepare("SELECT delivery_state FROM agent_task_outbox WHERE event_id = 'evt_child_dispatch_0001'").get().delivery_state,
      "pending"
    );
    native.close();
  }
});


test("schema rejects outbox rows without matching event provenance", async () => {
  const { native } = setup();
  assert.throws(() => native.prepare(
    "INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json, available_at) " +
    "VALUES ('evt_orphan_outbox_0001', 1, 'dedupe-orphan-0001', 'agent_task_dispatch', '{\"schemaVersion\":\"1\"}', '2026-12-19T10:00:00.000Z')"
  ).run(), /FOREIGN KEY constraint failed/);
  native.close();
});

test("child event and outbox task IDs must match before dispatch", async () => {
  const { native, db } = setup();
  seedChildOutbox(native, { parentStatus: "completed", correlationId: "1" });
  native.prepare(
    "INSERT INTO agent_tasks (id, agent_role, task_type, input_data, status, priority, attempts, recovery_state) " +
    "VALUES (3, 'production_manager', 'episode_shot_plan_create', '{}', 'queued', 5, 0, 'ready')"
  ).run();
  native.prepare(
    "UPDATE agent_task_outbox SET task_id = 3 WHERE event_id = 'evt_child_dispatch_0001'"
  ).run();

  const claimed = await claimNextAgentTaskOutbox({
    db,
    now: "2026-12-19T10:00:00.000Z",
    cryptoProvider: fixedCrypto
  });
  assert.equal(claimed, null);
  assert.equal(
    native.prepare("SELECT delivery_state FROM agent_task_outbox WHERE event_id = 'evt_child_dispatch_0001'").get().delivery_state,
    "pending"
  );
  native.close();
});
