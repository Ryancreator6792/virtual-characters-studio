import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { webcrypto } from "node:crypto";

import {
  dispatchNextAgentTaskOutbox
} from "../src/agents/agent-task-outbox-dispatcher.js";
import {
  markAgentTaskOutboxDelivered
} from "../src/agents/agent-task-outbox-dispatch-store.js";

const migration = fs.readFileSync(
  new URL("../migrations/0006_durable_agent_task_recovery.sql", import.meta.url),
  "utf8"
);

const start = "2026-12-26T10:00:00.000Z";
const acceptedAfterLeaseExpiry = "2026-12-26T10:00:01.001Z";

class Statement {
  constructor(native, sql) {
    this.native = native;
    this.sql = sql;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  async first() {
    return this.native.prepare(this.sql).get(...this.values) ?? null;
  }

  async run() {
    const result = this.native.prepare(this.sql).run(...this.values);
    return { meta: { changes: Number(result.changes) } };
  }
}

class D1Adapter {
  constructor(native) {
    this.native = native;
  }

  prepare(sql) {
    return new Statement(this.native, sql);
  }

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

function createFixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-outbox-restart-"));
  const databasePath = path.join(directory, "outbox.sqlite");

  function open() {
    const native = new DatabaseSync(databasePath);
    native.exec("PRAGMA foreign_keys = ON;");
    native.exec(`
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        project_id INTEGER,
        character_id INTEGER,
        content_id INTEGER,
        agent_role TEXT NOT NULL,
        task_type TEXT NOT NULL,
        input_data TEXT,
        output_data TEXT,
        status TEXT DEFAULT 'queued',
        priority INTEGER DEFAULT 5,
        attempts INTEGER DEFAULT 0,
        error_message TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        started_at TEXT,
        completed_at TEXT
      );
    `);
    const hasOutbox = native.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'agent_task_outbox'"
    ).get();
    if (!hasOutbox) native.exec(migration);
    return { native, db: new D1Adapter(native) };
  }

  const initial = open();
  initial.native.prepare(
    "INSERT INTO agent_tasks (agent_role, task_type, input_data, recovery_state) " +
    "VALUES ('system_observer', 'task_queue_summary', '{}', 'ready')"
  ).run();
  initial.native.prepare(
    "INSERT INTO agent_task_events (event_id, task_id, event_type) VALUES (?, ?, ?)"
  ).run("evt_restart_outbox_0001", 1, "task_ready");
  initial.native.prepare(
    "INSERT INTO agent_task_outbox " +
    "(event_id, task_id, dedupe_key, event_type, payload_json, available_at) " +
    "VALUES (?, ?, ?, ?, ?, ?)"
  ).run(
    "evt_restart_outbox_0001",
    1,
    "task:1:dispatch:v1",
    "agent_task_dispatch",
    JSON.stringify({ version: 1, taskId: 1, eventId: "evt_restart_outbox_0001" }),
    start
  );
  initial.native.close();

  return {
    open,
    cleanup() {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  };
}

function rotatingCrypto() {
  let generation = 0;
  return {
    getRandomValues(bytes) {
      generation += 1;
      bytes.fill(generation);
      return bytes;
    },
    subtle: webcrypto.subtle
  };
}

const retryAt = async ({ now }) => new Date(Date.parse(now) + 60_000).toISOString();

test("accepted outbox delivery is safely redelivered with stable idempotency after process restart", async () => {
  const fixture = createFixture();
  let connection = fixture.open();
  const cryptoProvider = rotatingCrypto();
  const firstAccepted = [];
  const secondAccepted = [];

  try {
    let firstClock = start;
    const first = await dispatchNextAgentTaskOutbox({
      db: connection.db,
      now: start,
      clock: () => firstClock,
      retryAt,
      leaseMs: 1000,
      cryptoProvider,
      publish: async envelope => {
        firstAccepted.push(envelope);
        // The receiver accepted the event, but the publisher process outlives
        // its lease before it can persist the delivery acknowledgement.
        firstClock = acceptedAfterLeaseExpiry;
      }
    });

    assert.deepEqual(first, {
      dispatched: true,
      acknowledged: false,
      reason: "published_ack_lost",
      eventId: "evt_restart_outbox_0001",
      attemptCount: 1
    });
    assert.equal(firstAccepted.length, 1);
    const staleLeaseToken = connection.native.prepare(
      "SELECT lease_token FROM agent_task_outbox WHERE event_id = ?"
    ).get("evt_restart_outbox_0001").lease_token;
    assert.equal(staleLeaseToken, "01".repeat(24));

    // Simulate abrupt process loss and reopen the same durable database file.
    connection.native.close();
    connection = fixture.open();

    const second = await dispatchNextAgentTaskOutbox({
      db: connection.db,
      now: acceptedAfterLeaseExpiry,
      clock: () => acceptedAfterLeaseExpiry,
      retryAt,
      leaseMs: 1000,
      cryptoProvider,
      publish: async envelope => {
        secondAccepted.push(envelope);
      }
    });

    assert.deepEqual(second, {
      dispatched: true,
      acknowledged: true,
      reason: "delivered",
      eventId: "evt_restart_outbox_0001",
      attemptCount: 2
    });
    assert.equal(secondAccepted.length, 1);
    assert.equal(firstAccepted[0].idempotencyKey, "task:1:dispatch:v1");
    assert.equal(secondAccepted[0].idempotencyKey, firstAccepted[0].idempotencyKey);
    assert.deepEqual(secondAccepted[0], firstAccepted[0]);

    // The old process cannot acknowledge after the restarted dispatcher owns
    // and has completed the newer delivery attempt.
    const staleAck = await markAgentTaskOutboxDelivered({
      db: connection.db,
      eventId: "evt_restart_outbox_0001",
      leaseToken: staleLeaseToken,
      now: acceptedAfterLeaseExpiry
    });
    assert.equal(staleAck, false);

    const persisted = connection.native.prepare(
      "SELECT delivery_state, attempt_count, lease_token, lease_expires_at, delivered_at " +
      "FROM agent_task_outbox WHERE event_id = ?"
    ).get("evt_restart_outbox_0001");
    assert.equal(persisted.delivery_state, "delivered");
    assert.equal(persisted.attempt_count, 2);
    assert.equal(persisted.lease_token, null);
    assert.equal(persisted.lease_expires_at, null);
    assert.equal(persisted.delivered_at, acceptedAfterLeaseExpiry);
  } finally {
    try { connection.native.close(); } catch {}
    fixture.cleanup();
  }
});
