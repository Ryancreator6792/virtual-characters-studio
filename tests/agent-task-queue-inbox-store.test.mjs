import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  reserveAgentTaskQueueInbox, renewAgentTaskQueueInbox, completeAgentTaskQueueInbox, loadTrustedAgentTaskDispatch
} from "../src/agents/agent-task-queue-inbox-store.js";
const migration = fs.readFileSync(new URL("../migrations/0007_durable_agent_task_queue_inbox.sql", import.meta.url), "utf8");
const heartbeatMigration = fs.readFileSync(new URL("../migrations/0019_monotonic_queue_inbox_heartbeats.sql", import.meta.url), "utf8");
const recoveryMigration = fs.readFileSync(new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url), "utf8");
class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  async first() { return this.db.prepare(this.sql).get(...this.values) ?? null; }
  async run() { const r = this.db.prepare(this.sql).run(...this.values); return { meta: { changes: Number(r.changes) } }; }
}
class D1Adapter { constructor(native) { this.native = native; } prepare(sql) { return new Statement(this.native, sql); } }
function setup() {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys=ON; CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY);");
  native.exec(migration);
  native.prepare("INSERT INTO agent_tasks (id) VALUES (12)").run();
  native.exec(heartbeatMigration);
  return { native, db: new D1Adapter(native) };
}
const fixed = value => () => value;
const identity = { eventId: "evt_inbox_test_0001", taskId: 12, idempotencyKey: "task:12:dispatch:v1" };
test("loads dispatch identity only from the matching outbox and task rows", async () => {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys=ON; CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE characters (id INTEGER PRIMARY KEY, name TEXT); CREATE TABLE content (id INTEGER PRIMARY KEY, name TEXT);");
  native.exec("CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER, character_id INTEGER, content_id INTEGER, agent_role TEXT NOT NULL, task_type TEXT NOT NULL, input_data TEXT, output_data TEXT, status TEXT DEFAULT 'queued', priority INTEGER DEFAULT 5, attempts INTEGER DEFAULT 0, error_message TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, started_at TEXT, completed_at TEXT);");
  native.exec(recoveryMigration);
  native.exec(migration);
  native.prepare("INSERT INTO agent_tasks (agent_role, task_type, input_data) VALUES ('system_observer', 'task_queue_summary', '{}')").run();
  native.prepare("INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, 1, 'agent_task_dispatch')").run(identity.eventId);
  native.prepare("INSERT INTO agent_task_outbox (event_id, task_id, dedupe_key, event_type, payload_json, available_at) VALUES (?, 1, ?, 'agent_task_dispatch', ?, '2026-12-19T12:00:00.000Z')").run(identity.eventId, identity.idempotencyKey, JSON.stringify({ version: 1 }));
  const db = new D1Adapter(native);
  const trusted = await loadTrustedAgentTaskDispatch({ db, ...identity, taskId: 1, eventType: "agent_task_dispatch" });
  assert.deepEqual(trusted, { taskId: 1, agentId: "system_observer", taskType: "task_queue_summary", status: "queued", recoveryState: "legacy" });
  assert.equal(await loadTrustedAgentTaskDispatch({ db, ...identity, taskId: 12, eventType: "agent_task_dispatch" }), null);
  assert.equal(await loadTrustedAgentTaskDispatch({ db, ...identity, eventType: "arbitrary_execution" }), null);
  native.close();
});
test("persists the first inbox reservation and fences a live duplicate", async () => {
  const { native, db } = setup();
  const first = await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:00Z", tokenFactory: fixed("a".repeat(48)) });
  const second = await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:01Z", tokenFactory: fixed("b".repeat(48)) });
  assert.equal(first.reserved, true);
  assert.equal(second.reason, "inbox_busy");
  assert.equal(native.prepare("SELECT attempt_count FROM agent_task_queue_inbox").get().attempt_count, 1);
  native.close();
});
test("reclaims an expired inbox lease with a new fencing token", async () => {
  const { native, db } = setup();
  await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:00Z", leaseMs: 1000, tokenFactory: fixed("a".repeat(48)) });
  const reclaimed = await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:01Z", leaseMs: 1000, tokenFactory: fixed("b".repeat(48)) });
  assert.equal(reclaimed.reserved, true);
  assert.equal(reclaimed.leaseToken, "b".repeat(48));
  assert.equal(native.prepare("SELECT attempt_count FROM agent_task_queue_inbox").get().attempt_count, 2);
  native.close();
});
test("only the current unexpired reservation can complete the inbox event", async () => {
  const { native, db } = setup();
  const claim = await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:00Z", tokenFactory: fixed("a".repeat(48)) });
  const stale = await completeAgentTaskQueueInbox({ db, ...identity, leaseToken: "b".repeat(48), outcome: "executed", now: "2026-12-19T12:00:01Z" });
  const complete = await completeAgentTaskQueueInbox({ db, ...identity, leaseToken: claim.leaseToken, outcome: "executed", now: "2026-12-19T12:00:01Z" });
  assert.equal(stale, false);
  assert.equal(complete, true);
  assert.equal(native.prepare("SELECT state, lease_token FROM agent_task_queue_inbox").get().state, "processed");
  native.close();
});
test("processed inbox identity is returned as a duplicate", async () => {
  const { native, db } = setup();
  const claim = await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:00Z", tokenFactory: fixed("a".repeat(48)) });
  await completeAgentTaskQueueInbox({ db, ...identity, leaseToken: claim.leaseToken, outcome: "executed", now: "2026-12-19T12:00:01Z" });
  const duplicate = await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:02Z", tokenFactory: fixed("b".repeat(48)) });
  assert.equal(duplicate.processed, true);
  native.close();
});
test("rejects conflicting event or idempotency identities", async () => {
  const { native, db } = setup();
  await reserveAgentTaskQueueInbox({ db, ...identity, now: "2026-12-19T12:00:00Z", tokenFactory: fixed("a".repeat(48)) });
  const conflict = await reserveAgentTaskQueueInbox({ db, ...identity, taskId: 13, now: "2026-12-19T12:00:01Z", tokenFactory: fixed("b".repeat(48)) });
  assert.equal(conflict.reason, "inbox_identity_conflict");
  native.close();
});


test("prevents a stale inbox owner from completing after its lease is reclaimed", async () => {
  const { native, db } = setup();
  const first = await reserveAgentTaskQueueInbox({
    db, ...identity,
    now: "2026-12-19T12:00:00.000Z",
    leaseMs: 1000,
    tokenFactory: fixed("a".repeat(48))
  });
  const second = await reserveAgentTaskQueueInbox({
    db, ...identity,
    now: "2026-12-19T12:00:01.001Z",
    leaseMs: 1000,
    tokenFactory: fixed("b".repeat(48))
  });

  assert.equal(first.reserved, true);
  assert.equal(second.reserved, true);
  assert.equal(second.leaseToken, "b".repeat(48));

  const staleCompletion = await completeAgentTaskQueueInbox({
    db, ...identity,
    leaseToken: first.leaseToken,
    outcome: "stale_execution",
    now: "2026-12-19T12:00:01.002Z"
  });
  assert.equal(staleCompletion, false);

  const rowAfterStaleCompletion = native.prepare(
    "SELECT state, lease_token, outcome, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(rowAfterStaleCompletion.state, "processing");
  assert.equal(rowAfterStaleCompletion.lease_token, "b".repeat(48));
  assert.equal(rowAfterStaleCompletion.outcome, null);
  assert.equal(rowAfterStaleCompletion.attempt_count, 2);

  const currentCompletion = await completeAgentTaskQueueInbox({
    db, ...identity,
    leaseToken: second.leaseToken,
    outcome: "executed",
    now: "2026-12-19T12:00:01.003Z"
  });
  assert.equal(currentCompletion, true);
  const finalRow = native.prepare(
    "SELECT state, lease_token, outcome, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(finalRow.state, "processed");
  assert.equal(finalRow.lease_token, null);
  assert.equal(finalRow.outcome, "executed");
  assert.equal(finalRow.attempt_count, 2);
  native.close();
});


test("only the current unexpired inbox owner can renew its lease", async () => {
  const { native, db } = setup();
  const first = await reserveAgentTaskQueueInbox({
    db, ...identity, now: "2026-12-19T12:00:00.000Z",
    leaseMs: 1000, tokenFactory: fixed("a".repeat(48))
  });
  const staleRenewal = await renewAgentTaskQueueInbox({
    db, ...identity, leaseToken: "b".repeat(48),
    now: "2026-12-19T12:00:00.500Z", leaseMs: 1000
  });
  assert.equal(staleRenewal, false);

  const renewed = await renewAgentTaskQueueInbox({
    db, ...identity, leaseToken: first.leaseToken,
    now: "2026-12-19T12:00:00.500Z", leaseMs: 1000
  });
  assert.equal(renewed, true);
  const row = native.prepare(
    "SELECT lease_token, lease_expires_at, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(row.lease_token, first.leaseToken);
  assert.equal(row.lease_expires_at, "2026-12-19T12:00:01.500Z");
  assert.equal(row.attempt_count, 1);

  const expiredRenewal = await renewAgentTaskQueueInbox({
    db, ...identity, leaseToken: first.leaseToken,
    now: "2026-12-19T12:00:01.501Z", leaseMs: 1000
  });
  assert.equal(expiredRenewal, false);
  native.close();
});


test("rejects a shorter inbox lease renewal without reducing persisted expiry", async () => {
  const { native, db } = setup();
  const first = await reserveAgentTaskQueueInbox({
    db, ...identity, now: "2026-12-19T12:00:00.000Z",
    leaseMs: 5000, tokenFactory: fixed("a".repeat(48))
  });
  assert.equal(first.reserved, true);

  const shortened = await renewAgentTaskQueueInbox({
    db, ...identity, leaseToken: first.leaseToken,
    now: "2026-12-19T12:00:01.000Z", leaseMs: 1000
  });
  assert.equal(shortened, false);

  const unchanged = native.prepare(
    "SELECT lease_token, lease_expires_at, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(unchanged.lease_token, first.leaseToken);
  assert.equal(unchanged.lease_expires_at, "2026-12-19T12:00:05.000Z");
  assert.equal(unchanged.attempt_count, 1);

  const extended = await renewAgentTaskQueueInbox({
    db, ...identity, leaseToken: first.leaseToken,
    now: "2026-12-19T12:00:02.000Z", leaseMs: 5000
  });
  assert.equal(extended, true);
  const finalRow = native.prepare(
    "SELECT lease_token, lease_expires_at, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(finalRow.lease_token, first.leaseToken);
  assert.equal(finalRow.lease_expires_at, "2026-12-19T12:00:07.000Z");
  assert.equal(finalRow.attempt_count, 1);
  native.close();
});


test("rejects queue inbox heartbeat timestamps that move backward", async () => {
  const { native, db } = setup();
  const first = await reserveAgentTaskQueueInbox({
    db, ...identity, now: "2026-12-19T12:00:02.000Z",
    leaseMs: 5000, tokenFactory: fixed("a".repeat(48))
  });
  assert.equal(first.reserved, true);

  const rolledBack = await renewAgentTaskQueueInbox({
    db, ...identity, leaseToken: first.leaseToken,
    now: "2026-12-19T12:00:01.000Z", leaseMs: 10000
  });
  assert.equal(rolledBack, false);

  const unchanged = native.prepare(
    "SELECT heartbeat_at, lease_expires_at, attempt_count FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(unchanged.heartbeat_at, "2026-12-19T12:00:02.000Z");
  assert.equal(unchanged.lease_expires_at, "2026-12-19T12:00:07.000Z");
  assert.equal(unchanged.attempt_count, 1);

  const forward = await renewAgentTaskQueueInbox({
    db, ...identity, leaseToken: first.leaseToken,
    now: "2026-12-19T12:00:03.000Z", leaseMs: 10000
  });
  assert.equal(forward, true);
  const renewed = native.prepare(
    "SELECT heartbeat_at, lease_expires_at FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(renewed.heartbeat_at, "2026-12-19T12:00:03.000Z");
  assert.equal(renewed.lease_expires_at, "2026-12-19T12:00:13.000Z");
  native.close();
});

test("backfills active inbox heartbeat timestamps from the original receipt time", () => {
  const native = new DatabaseSync(":memory:");
  native.exec("PRAGMA foreign_keys=ON; CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY);");
  native.exec(migration);
  native.prepare("INSERT INTO agent_tasks (id) VALUES (12)").run();
  native.prepare(
    "INSERT INTO agent_task_queue_inbox (event_id, task_id, idempotency_key, state, lease_token, lease_expires_at, attempt_count, received_at) " +
    "VALUES (?, 12, ?, 'processing', ?, ?, 1, ?)"
  ).run(identity.eventId, identity.idempotencyKey, "a".repeat(48),
    "2026-12-19T12:01:00.000Z", "2026-12-19T12:00:00.000Z");

  native.exec(heartbeatMigration);
  const row = native.prepare(
    "SELECT heartbeat_at FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(row.heartbeat_at, "2026-12-19T12:00:00.000Z");
  native.close();
});

test("clears inbox heartbeat metadata when the reservation is completed", async () => {
  const { native, db } = setup();
  const claim = await reserveAgentTaskQueueInbox({
    db, ...identity, now: "2026-12-19T12:00:00.000Z",
    tokenFactory: fixed("a".repeat(48))
  });
  assert.equal(await completeAgentTaskQueueInbox({
    db, ...identity, leaseToken: claim.leaseToken,
    outcome: "executed", now: "2026-12-19T12:00:01.000Z"
  }), true);
  const row = native.prepare(
    "SELECT state, heartbeat_at FROM agent_task_queue_inbox WHERE event_id = ?"
  ).get(identity.eventId);
  assert.equal(row.state, "processed");
  assert.equal(row.heartbeat_at, null);
  native.close();
});
