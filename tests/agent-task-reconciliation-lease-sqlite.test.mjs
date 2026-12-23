import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";

import {
  claimAgentTaskReconciliationLease,
  renewAgentTaskReconciliationLease,
  releaseAgentTaskReconciliationLease,
  validateAgentTaskReconciliationLease
} from "../src/agents/agent-task-reconciliation-lease-store.js";

const migrationRoot = new URL("../migrations/", import.meta.url);
const readMigration = name => readFile(new URL(name, migrationRoot), "utf8");
const now = "2026-12-22T12:00:00.000Z";
const tokenA = "a".repeat(64);
const tokenB = "b".repeat(64);
const eventA = "1".repeat(32);
const eventB = "2".repeat(32);

function createD1Adapter(sqlite) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            first() {
              return sqlite.prepare(sql).get(...values) ?? null;
            },
            run() {
              const result = sqlite.prepare(sql).run(...values);
              return { meta: { changes: Number(result.changes) } };
            }
          };
        }
      };
    },
    async batch(statements) {
      sqlite.exec("BEGIN IMMEDIATE");
      try {
        const results = statements.map(statement => statement.run());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

test("migration creates dedicated lease and append-only audit storage", async () => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec("PRAGMA foreign_keys = ON");
    sqlite.exec("CREATE TABLE agent_tasks (id INTEGER PRIMARY KEY)");
    sqlite.exec(await readMigration("0011_durable_reconciliation_lease.sql"));
    sqlite.exec(await readMigration("0012_reconciliation_lease_lifecycle_audit.sql"));
    const tables = sqlite.prepare("SELECT name FROM sqlite_master WHERE type = ?").all("table").map(row => row.name);
    assert.ok(tables.includes("agent_task_reconciliation_leases"));
    assert.ok(tables.includes("agent_task_reconciliation_audit"));
    sqlite.prepare("INSERT INTO agent_tasks (id) VALUES (1)").run();
    sqlite.prepare("INSERT INTO agent_task_reconciliation_audit (event_id, task_id, actor_id, event_type, generation, expires_at, observed_at) VALUES (?, 1, ?, ?, 1, ?, ?)").run("f".repeat(32), "owner", "lease_claimed", now, now);
    assert.throws(() => sqlite.prepare("UPDATE agent_task_reconciliation_audit SET actor_id = ?").run("tampered"), /append-only/);
    assert.throws(() => sqlite.prepare("DELETE FROM agent_task_reconciliation_audit").run(), /append-only/);
  } finally {
    sqlite.close();
  }
});
async function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  sqlite.exec(`
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      status TEXT NOT NULL,
      recovery_state TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 3,
      next_attempt_at TEXT,
      lease_token TEXT,
      lease_generation INTEGER NOT NULL DEFAULT 8,
      lease_expires_at TEXT
    );
    INSERT INTO agent_tasks
      (id, status, recovery_state, attempts, next_attempt_at,
       lease_token, lease_generation, lease_expires_at)
    VALUES
      (42, 'failed', 'awaiting_reconciliation', 3, NULL, NULL, 9, NULL),
      (43, 'failed', 'dead_letter', 1, NULL, NULL, 2, NULL),
      (44, 'queued', 'ready', 0, NULL, NULL, 0, NULL);
    CREATE TABLE agent_task_effects (
      id INTEGER PRIMARY KEY,
      task_id INTEGER NOT NULL,
      state TEXT NOT NULL
    );
    INSERT INTO agent_task_effects (task_id, state) VALUES (42, 'unknown');
    CREATE TABLE agent_task_reconciliation_leases (
      task_id INTEGER PRIMARY KEY,
      actor_id TEXT,
      lease_token TEXT,
      generation INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE agent_task_reconciliation_audit (
      event_id TEXT PRIMARY KEY NOT NULL,
      task_id INTEGER NOT NULL,
      actor_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      generation INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      observed_at TEXT NOT NULL
    );
    CREATE TRIGGER reconciliation_audit_no_update
    BEFORE UPDATE ON agent_task_reconciliation_audit
    BEGIN SELECT RAISE(ABORT, 'append-only'); END;
    CREATE TRIGGER reconciliation_audit_no_delete
    BEFORE DELETE ON agent_task_reconciliation_audit
    BEGIN SELECT RAISE(ABORT, 'append-only'); END;
  `);
  return { sqlite, db: createD1Adapter(sqlite) };
}

test("one claimant acquires the task-scoped lease and task execution fields remain unchanged", async () => {
  const { sqlite, db } = await fixture();
  try {
    const before = sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 42").get();
    const result = await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    });
    const after = sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 42").get();

    assert.equal(result.claimed, true);
    assert.equal(result.lease.generation, 1);
    assert.equal(result.lease.token, tokenA);
    assert.deepEqual(after, before);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 1);
    const audit = sqlite.prepare("SELECT * FROM agent_task_reconciliation_audit").get();
    assert.equal(audit.actor_id, "owner");
    assert.equal(audit.event_type, "lease_claimed");
    assert.equal("lease_token" in audit, false);
  } finally {
    sqlite.close();
  }
});

test("an unexpired lease rejects a second claimant", async () => {
  const { sqlite, db } = await fixture();
  try {
    const [first, second] = await Promise.all([
      claimAgentTaskReconciliationLease({
        db, taskId: 42, actorId: "owner", now,
        tokenFactory: () => tokenA, eventIdFactory: () => eventA
      }),
      claimAgentTaskReconciliationLease({
        db, taskId: 42, actorId: "owner", now: "2026-12-22T12:00:10.000Z",
        tokenFactory: () => tokenB, eventIdFactory: () => eventB
      })
    ]);
    assert.equal(first.claimed, true);
    assert.equal(second.claimed, false);
    assert.equal(sqlite.prepare("SELECT generation FROM agent_task_reconciliation_leases WHERE task_id = 42").get().generation, 1);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 1);
  } finally {
    sqlite.close();
  }
});

test("expired lease reclaim increments the dedicated generation and fences the old token", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner-a", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA,
      leaseDurationMs: 1000
    });
    const reclaimed = await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner-b", now: "2026-12-22T12:00:01.000Z",
      tokenFactory: () => tokenB, eventIdFactory: () => eventB
    });
    assert.equal(reclaimed.claimed, true);
    assert.equal(reclaimed.lease.generation, 2);
    assert.equal(reclaimed.lease.token, tokenB);
    const stored = sqlite.prepare("SELECT actor_id, lease_token, generation FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
    assert.deepEqual({ ...stored }, { actor_id: "owner-b", lease_token: tokenB, generation: 2 });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 2);
  } finally {
    sqlite.close();
  }
});

test("claim fails closed for non-quarantined tasks and tasks without unknown effects", async () => {
  const { sqlite, db } = await fixture();
  try {
    const deadLetter = await claimAgentTaskReconciliationLease({
      db, taskId: 43, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    });
    const queued = await claimAgentTaskReconciliationLease({
      db, taskId: 44, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventB
    });
    sqlite.prepare("UPDATE agent_task_effects SET state = 'applied' WHERE task_id = 42").run();
    const noUnknown = await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => "3".repeat(32)
    });
    assert.equal(deadLetter.claimed, false);
    assert.equal(queued.claimed, false);
    assert.equal(noUnknown.claimed, false);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_leases").get().count, 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 0);
  } finally {
    sqlite.close();
  }
});

test("audit insertion failure rolls back lease acquisition", async () => {
  const { sqlite, db } = await fixture();
  try {
    sqlite.exec(`
      CREATE TRIGGER reject_reconciliation_audit
      BEFORE INSERT ON agent_task_reconciliation_audit
      BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END;
    `);
    await assert.rejects(() => claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    }), /synthetic audit failure/);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_leases").get().count, 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 0);
  } finally {
    sqlite.close();
  }
});

test("renewal preserves generation and rejects stale credentials, expired leases, and changed task eligibility", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA, leaseDurationMs: 1000 });
    const before = { ...sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 42").get() };
    const renewed = await renewAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner",
      token: tokenA, generation: 1, now: "2026-12-22T12:00:00.500Z",
      leaseDurationMs: 5000, eventIdFactory: () => "3".repeat(32) });
    assert.equal(renewed.renewed, true);
    assert.equal(renewed.lease.generation, 1);
    assert.equal(renewed.lease.expiresAt, "2026-12-22T12:00:05.500Z");
    assert.deepEqual({ ...sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 42").get() }, before);
    assert.equal(sqlite.prepare("SELECT event_type FROM agent_task_reconciliation_audit WHERE event_id = ?").get("3".repeat(32)).event_type, "lease_renewed");
    const stale = await renewAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner",
      token: tokenB, generation: 1, now: "2026-12-22T12:00:01.000Z",
      eventIdFactory: () => "4".repeat(32) });
    assert.equal(stale.renewed, false);
    sqlite.prepare("UPDATE agent_tasks SET recovery_state = 'ready' WHERE id = 42").run();
    const ineligible = await renewAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner",
      token: tokenA, generation: 1, now: "2026-12-22T12:00:02.000Z",
      eventIdFactory: () => "5".repeat(32) });
    assert.equal(ineligible.renewed, false);
  } finally { sqlite.close(); }
});

test("release clears only matching active lease and leaves task execution state unchanged", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA });
    const before = { ...sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 42").get() };
    const rejected = await releaseAgentTaskReconciliationLease({ db, taskId: 42, actorId: "intruder",
      token: tokenA, generation: 1, now: "2026-12-22T12:00:10.000Z",
      eventIdFactory: () => "3".repeat(32) });
    assert.equal(rejected.released, false);
    const released = await releaseAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner",
      token: tokenA, generation: 1, now: "2026-12-22T12:00:10.000Z",
      eventIdFactory: () => "4".repeat(32) });
    assert.equal(released.released, true);
    const lease = sqlite.prepare("SELECT actor_id, lease_token, generation, expires_at FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
    assert.deepEqual({ ...lease }, { actor_id: null, lease_token: null, generation: 1, expires_at: null });
    assert.deepEqual({ ...sqlite.prepare("SELECT * FROM agent_tasks WHERE id = 42").get() }, before);
    assert.equal(sqlite.prepare("SELECT event_type FROM agent_task_reconciliation_audit WHERE event_id = ?").get("4".repeat(32)).event_type, "lease_released");
  } finally { sqlite.close(); }
});

test("expired lease cannot be renewed or released and audit failures roll back lifecycle writes", async () => {
  for (const action of ["renew", "release"]) {
    const { sqlite, db } = await fixture();
    try {
      await claimAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner", now,
        tokenFactory: () => tokenA, eventIdFactory: () => eventA, leaseDurationMs: 1000 });
      const args = { db, taskId: 42, actorId: "owner", token: tokenA, generation: 1,
        now: "2026-12-22T12:00:01.000Z", eventIdFactory: () => "3".repeat(32) };
      const result = action === "renew"
        ? await renewAgentTaskReconciliationLease(args)
        : await releaseAgentTaskReconciliationLease(args);
      assert.equal(action === "renew" ? result.renewed : result.released, false);
      sqlite.exec("CREATE TRIGGER reject_lifecycle_audit BEFORE INSERT ON agent_task_reconciliation_audit WHEN NEW.event_type IN ('lease_renewed', 'lease_released') BEGIN SELECT RAISE(ABORT, 'synthetic lifecycle audit failure'); END;");
      const activeArgs = { ...args, now: "2026-12-22T12:00:00.500Z", eventIdFactory: () => "4".repeat(32) };
      if (action === "renew") {
        await assert.rejects(() => renewAgentTaskReconciliationLease(activeArgs), /synthetic lifecycle audit failure/);
      } else {
        await assert.rejects(() => releaseAgentTaskReconciliationLease(activeArgs), /synthetic lifecycle audit failure/);
      }
      const lease = sqlite.prepare("SELECT lease_token, generation FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
      assert.equal(lease.lease_token, tokenA);
      assert.equal(lease.generation, 1);
      assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 1);
    } finally { sqlite.close(); }
  }
});

test("validation accepts only the exact active lease and does not mutate storage", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA, leaseDurationMs: 5000 });
    const leaseBefore = { ...sqlite.prepare("SELECT * FROM agent_task_reconciliation_leases WHERE task_id = 42").get() };
    const auditBefore = sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count;
    const valid = await validateAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner",
      token: tokenA, generation: 1, now: "2026-12-22T12:00:01.000Z" });
    assert.equal(valid.valid, true);
    assert.equal(valid.generation, 1);
    assert.equal(valid.expiresAt, "2026-12-22T12:00:05.000Z");
    assert.deepEqual({ ...sqlite.prepare("SELECT * FROM agent_task_reconciliation_leases WHERE task_id = 42").get() }, leaseBefore);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, auditBefore);
  } finally { sqlite.close(); }
});

test("validation rejects missing lease, wrong actor, stale token, stale generation, expiry, and ineligible task", async () => {
  const { sqlite, db } = await fixture();
  try {
    const missing = await validateAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner",
      token: tokenA, generation: 1, now });
    assert.deepEqual(missing, { valid: false, reason: "lease_not_found" });
    await claimAgentTaskReconciliationLease({ db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA, leaseDurationMs: 5000 });
    const check = overrides => validateAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", token: tokenA, generation: 1,
      now: "2026-12-22T12:00:01.000Z", ...overrides
    });
    assert.equal((await check({ actorId: "intruder" })).reason, "actor_mismatch");
    assert.equal((await check({ token: tokenB })).reason, "token_mismatch");
    assert.equal((await check({ generation: 2 })).reason, "generation_mismatch");
    assert.equal((await check({ now: "2026-12-22T12:00:05.000Z" })).reason, "lease_expired");
    sqlite.prepare("UPDATE agent_tasks SET recovery_state = 'ready' WHERE id = 42").run();
    assert.equal((await check({})).reason, "task_not_reconcilable");
    sqlite.prepare("UPDATE agent_tasks SET recovery_state = 'awaiting_reconciliation' WHERE id = 42").run();
    sqlite.prepare("UPDATE agent_task_effects SET state = 'applied' WHERE task_id = 42").run();
    assert.equal((await check({})).reason, "task_not_reconcilable");
  } finally { sqlite.close(); }
});


test("release rolls back when the audit insert is silently suppressed", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    });
    sqlite.exec(`
      CREATE TRIGGER suppress_release_audit
      BEFORE INSERT ON agent_task_reconciliation_audit
      WHEN NEW.event_type = 'lease_released'
        AND NEW.event_id = '66666666666666666666666666666666'
      BEGIN SELECT RAISE(IGNORE); END;
    `);
    await assert.rejects(() => releaseAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", token: tokenA, generation: 1,
      now: "2026-12-22T12:00:10.000Z",
      eventIdFactory: () => "6".repeat(32)
    }), /NOT NULL constraint failed/);

    const lease = sqlite.prepare("SELECT actor_id, lease_token, generation, expires_at FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
    assert.deepEqual({ ...lease }, {
      actor_id: "owner", lease_token: tokenA, generation: 1,
      expires_at: "2026-12-22T12:01:00.000Z"
    });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 1);
  } finally {
    sqlite.close();
  }
});


test("claim rolls back when its audit receipt is silently suppressed", async () => {
  const { sqlite, db } = await fixture();
  try {
    sqlite.exec(`
      CREATE TRIGGER suppress_claim_audit
      BEFORE INSERT ON agent_task_reconciliation_audit
      WHEN NEW.event_type = 'lease_claimed'
        AND NEW.event_id = '${"7".repeat(32)}'
      BEGIN SELECT RAISE(IGNORE); END;
    `);
    await assert.rejects(() => claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => "7".repeat(32)
    }), /NOT NULL constraint failed/);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_leases").get().count, 0);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 0);
  } finally {
    sqlite.close();
  }
});

test("renewal rolls back when its audit receipt is silently suppressed", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    });
    sqlite.exec(`
      CREATE TRIGGER suppress_renewal_audit
      BEFORE INSERT ON agent_task_reconciliation_audit
      WHEN NEW.event_type = 'lease_renewed'
        AND NEW.event_id = '${"8".repeat(32)}'
      BEGIN SELECT RAISE(IGNORE); END;
    `);
    await assert.rejects(() => renewAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", token: tokenA, generation: 1,
      now: "2026-12-22T12:00:10.000Z",
      leaseDurationMs: 120000,
      eventIdFactory: () => "8".repeat(32)
    }), /NOT NULL constraint failed/);
    const lease = sqlite.prepare("SELECT actor_id, lease_token, generation, expires_at FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
    assert.deepEqual({ ...lease }, {
      actor_id: "owner", lease_token: tokenA, generation: 1,
      expires_at: "2026-12-22T12:01:00.000Z"
    });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 1);
  } finally {
    sqlite.close();
  }
});


test("claim rolls back when its audit event ID collides with an existing receipt", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    });
    await releaseAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", token: tokenA, generation: 1,
      now: "2026-12-22T12:00:10.000Z", eventIdFactory: () => eventB
    });

    await assert.rejects(() => claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now: "2026-12-22T12:00:20.000Z",
      tokenFactory: () => tokenB, eventIdFactory: () => eventA
    }), /UNIQUE constraint failed/);

    const lease = sqlite.prepare("SELECT actor_id, lease_token, generation, expires_at FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
    assert.deepEqual({ ...lease }, {
      actor_id: null, lease_token: null, generation: 1, expires_at: null
    });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 2);
  } finally {
    sqlite.close();
  }
});

test("renewal rolls back when its audit event ID collides with an existing receipt", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    });
    await assert.rejects(() => renewAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", token: tokenA, generation: 1,
      now: "2026-12-22T12:00:10.000Z",
      leaseDurationMs: 120000,
      eventIdFactory: () => eventA
    }), /UNIQUE constraint failed/);

    const lease = sqlite.prepare("SELECT actor_id, lease_token, generation, expires_at FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
    assert.deepEqual({ ...lease }, {
      actor_id: "owner", lease_token: tokenA, generation: 1,
      expires_at: "2026-12-22T12:01:00.000Z"
    });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 1);
  } finally {
    sqlite.close();
  }
});

test("release rolls back when its audit event ID collides with an existing receipt", async () => {
  const { sqlite, db } = await fixture();
  try {
    await claimAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", now,
      tokenFactory: () => tokenA, eventIdFactory: () => eventA
    });
    await assert.rejects(() => releaseAgentTaskReconciliationLease({
      db, taskId: 42, actorId: "owner", token: tokenA, generation: 1,
      now: "2026-12-22T12:00:10.000Z",
      eventIdFactory: () => eventA
    }), /UNIQUE constraint failed/);

    const lease = sqlite.prepare("SELECT actor_id, lease_token, generation, expires_at FROM agent_task_reconciliation_leases WHERE task_id = 42").get();
    assert.deepEqual({ ...lease }, {
      actor_id: "owner", lease_token: tokenA, generation: 1,
      expires_at: "2026-12-22T12:01:00.000Z"
    });
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS count FROM agent_task_reconciliation_audit").get().count, 1);
  } finally {
    sqlite.close();
  }
});
