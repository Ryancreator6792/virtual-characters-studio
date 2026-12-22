import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";

import {
  prepareAgentTaskEffect,
  transitionAgentTaskEffect,
  listAgentTaskEffects
} from "../src/agents/agent-task-effect-journal-store.js";

const migration = fs.readFileSync(
  new URL("../migrations/0008_durable_agent_task_effect_journal.sql", import.meta.url),
  "utf8"
);

const tokenA = "sqlite-lease-worker-a-000000001";
const tokenB = "sqlite-lease-worker-b-000000002";
const fingerprint = "a".repeat(64);
const now = "2026-12-21T18:00:00.000Z";

function createD1CompatibleDatabase() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  sqlite.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      status TEXT NOT NULL,
      lease_token TEXT,
      lease_generation INTEGER NOT NULL,
      lease_expires_at TEXT
    );
    INSERT INTO agent_tasks
      (id, status, lease_token, lease_generation, lease_expires_at)
    VALUES
      (7, 'processing', '${tokenA}', 3, '2026-12-21T18:10:00.000Z');
  `);
  sqlite.exec(migration);

  const db = {
    prepare(sql) {
      let values = [];
      const statement = sqlite.prepare(sql);
      return {
        bind(...args) { values = args; return this; },
        run() {
          const result = statement.run(...values);
          return { meta: { changes: Number(result.changes) } };
        },
        first() { return statement.get(...values) ?? null; },
        all() { return { results: statement.all(...values) }; }
      };
    }
  };

  return { db, sqlite };
}

test("journal store executes real SQLite/D1 SQL and preserves one logical operation", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const args = {
    db, taskId: 7, operationKey: "chapter-1:image",
    operationType: "image.generate", requestFingerprint: fingerprint,
    attemptGeneration: 3, leaseToken: tokenA, provider: "cloudflare_flux", now
  };

  const first = await prepareAgentTaskEffect(args);
  const duplicate = await prepareAgentTaskEffect(args);
  assert.equal(first.created, true);
  assert.equal(duplicate.created, false);
  assert.equal(first.effect.id, duplicate.effect.id);

  await assert.rejects(
    () => prepareAgentTaskEffect({ ...args, requestFingerprint: "b".repeat(64) }),
    /identity conflict/
  );
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_effects").get().count, 1);
  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_effect_events").get().count, 1);
  sqlite.close();
});

test("real SQLite journal supports fenced adoption and append-only reconciliation events", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  const prepared = await prepareAgentTaskEffect({
    db, taskId: 7, operationKey: "chapter-2:publish",
    operationType: "publish.post", requestFingerprint: fingerprint,
    attemptGeneration: 3, leaseToken: tokenA, now
  });

  const dispatch = await transitionAgentTaskEffect({
    db, taskId: 7, effectId: prepared.effect.id,
    leaseToken: tokenA, leaseGeneration: 3,
    expectedState: "prepared", nextState: "dispatching", now
  });
  assert.equal(dispatch.transitioned, true);

  const unknown = await transitionAgentTaskEffect({
    db, taskId: 7, effectId: prepared.effect.id,
    leaseToken: tokenA, leaseGeneration: 3,
    expectedState: "dispatching", nextState: "unknown",
    now: "2026-12-21T18:00:01.000Z"
  });
  assert.equal(unknown.effect.state, "unknown");

  sqlite.prepare(`
    UPDATE agent_tasks
    SET lease_token = ?, lease_generation = 4
    WHERE id = 7
  `).run(tokenB);

  const adopted = await prepareAgentTaskEffect({
    db, taskId: 7, operationKey: "chapter-2:publish",
    operationType: "publish.post", requestFingerprint: fingerprint,
    attemptGeneration: 4, leaseToken: tokenB, now: "2026-12-21T18:00:02.000Z"
  });
  assert.equal(adopted.created, false);
  assert.equal(adopted.effect.attemptGeneration, 3);
  assert.equal(adopted.effect.lastLeaseGeneration, 3);

  const reconciled = await transitionAgentTaskEffect({
    db, taskId: 7, effectId: prepared.effect.id,
    leaseToken: tokenB, leaseGeneration: 4,
    expectedState: "unknown", nextState: "reconciled_not_applied",
    now: "2026-12-21T18:00:03.000Z"
  });
  assert.equal(reconciled.transitioned, true);
  assert.equal(reconciled.effect.lastLeaseGeneration, 4);

  const effects = await listAgentTaskEffects({ db, taskId: 7 });
  assert.equal(effects.length, 1);
  assert.equal(effects[0].state, "reconciled_not_applied");

  const events = sqlite.prepare(`
    SELECT from_state, to_state, attempt_generation
    FROM agent_task_effect_events
    WHERE effect_id = ?
    ORDER BY rowid
  `).all(prepared.effect.id);
  assert.deepEqual(events.map(({ from_state, to_state, attempt_generation }) =>
    ({ from_state, to_state, attempt_generation })), [
    { from_state: null, to_state: "prepared", attempt_generation: 3 },
    { from_state: "prepared", to_state: "dispatching", attempt_generation: 3 },
    { from_state: "dispatching", to_state: "unknown", attempt_generation: 3 },
    { from_state: "unknown", to_state: "reconciled_not_applied", attempt_generation: 4 }
  ]);

  assert.throws(() => sqlite.prepare(
    "DELETE FROM agent_task_effect_events WHERE effect_id = ?"
  ).run(prepared.effect.id), /append-only/);
  sqlite.close();
});

test("real SQLite lease predicates reject stale effect preparation", async () => {
  const { db, sqlite } = createD1CompatibleDatabase();
  sqlite.prepare(`
    UPDATE agent_tasks
    SET lease_token = ?, lease_generation = 4
    WHERE id = 7
  `).run(tokenB);

  await assert.rejects(() => prepareAgentTaskEffect({
    db, taskId: 7, operationKey: "stale:operation",
    operationType: "provider.request", requestFingerprint: fingerprint,
    attemptGeneration: 3, leaseToken: tokenA, now
  }), /did not produce a durable record/);

  assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_effects").get().count, 0);
  sqlite.close();
});
