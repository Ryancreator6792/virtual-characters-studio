import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { consumeFreshOwnerManualResumeAuthorization } from "../src/agents/owner-manual-resume-authorization-consumption.js";
import { revokeOwnerManualResumeAuthorization } from "../src/agents/owner-manual-resume-authorization-store.js";
import { digestOwnerManualResumeInspection } from "../src/agents/owner-manual-resume-authorization-issuance.js";
import { inspectDurableTaskRecovery } from "../src/agents/agent-task-recovery-inspection.js";

const OWNER = Object.freeze({ authenticated: true, type: "owner", id: "owner" });
const NOW = new Date("2026-12-22T16:00:30.000Z");
const ISSUED = "2026-12-22T16:00:00.000Z";
const EXPIRES = "2026-12-22T16:10:00.000Z";
const AUTH_ID = "manual-resume-auth-integration-0001";

function splitSqlStatements(sql) {
  const statements = [];
  let lines = [];
  let inTrigger = false;
  for (const line of sql.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("--")) continue;
    if (trimmed.startsWith("CREATE TRIGGER")) inTrigger = true;
    lines.push(line);
    if (inTrigger ? /\bEND;\s*$/i.test(trimmed) : trimmed.endsWith(";")) {
      statements.push(lines.join("\n").trim().replace(/;$/, ""));
      lines = [];
      inTrigger = false;
    }
  }
  assert.equal(lines.length, 0, "SQL parser found an incomplete statement.");
  return statements;
}

async function createDatabase(name, { expiresAt = EXPIRES } = {}) {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "",
    compatibilityDate: "2026-12-15",
    d1Databases: { DB: name }
  }));
  try {
  const DB = await mf.getD1Database("DB");
  await DB.exec("PRAGMA foreign_keys = ON;");
  const schema = `
    CREATE TABLE agent_tasks (
      id INTEGER PRIMARY KEY,
      agent_role TEXT NOT NULL,
      task_type TEXT NOT NULL,
      status TEXT NOT NULL,
      recovery_state TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TEXT,
      lease_generation INTEGER NOT NULL DEFAULT 0,
      lease_token TEXT,
      lease_expires_at TEXT,
      stage_key TEXT,
      stage_version TEXT,
      checkpoint_json TEXT,
      recovery_transition_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE agent_task_effects (
      id INTEGER PRIMARY KEY,
      task_id INTEGER NOT NULL,
      operation_key TEXT NOT NULL,
      operation_type TEXT NOT NULL,
      request_fingerprint TEXT NOT NULL,
      attempt_generation INTEGER NOT NULL,
      last_lease_generation INTEGER NOT NULL,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE TABLE agent_task_effect_events (
      event_id TEXT PRIMARY KEY, effect_id INTEGER NOT NULL, task_id INTEGER NOT NULL,
      event_type TEXT NOT NULL, from_state TEXT, to_state TEXT NOT NULL,
      attempt_generation INTEGER NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE agent_task_recovery_audit (
      event_id TEXT PRIMARY KEY, task_id INTEGER NOT NULL, agent_id TEXT NOT NULL,
      stage TEXT NOT NULL, decision TEXT NOT NULL, reason_code TEXT NOT NULL,
      observed_at TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE agent_task_reconciliation_leases (
      task_id INTEGER PRIMARY KEY, actor_id TEXT, generation INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT, updated_at TEXT NOT NULL
    );
    CREATE TABLE owner_reconciliation_approvals (
      approval_id TEXT PRIMARY KEY, task_id INTEGER NOT NULL, resolution TEXT NOT NULL,
      expires_at TEXT NOT NULL, consumed_at TEXT, revoked_at TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE owner_reconciliation_resolution_commits (
      approval_id TEXT PRIMARY KEY, task_id INTEGER NOT NULL, effect_id INTEGER NOT NULL,
      resolution TEXT NOT NULL, lease_generation INTEGER NOT NULL, committed_at TEXT NOT NULL
    );
  `;
  await DB.batch(splitSqlStatements(schema).map(statement => DB.prepare(statement)));
  const migration = await readFile(
    new URL("../migrations/0016_manual_resume_authorization.sql", import.meta.url),
    "utf8"
  );
  await DB.batch(splitSqlStatements(migration).map(statement => DB.prepare(statement)));
  await DB.prepare(`
    INSERT INTO agent_tasks (
      id, agent_role, task_type, status, recovery_state, attempts, lease_generation,
      created_at, updated_at
    ) VALUES (73, 'scriptwriter', 'episode_outline_draft', 'queued', 'none', 0, 4, ?, ?)
  `).bind("2026-12-22T15:00:00.000Z", "2026-12-22T16:00:00.000Z").run();
  const inspection = await inspectDurableTaskRecovery({ db: DB, taskId: 73, now: NOW });
  assert.equal(inspection.evidence.verified, true);
  const digest = await digestOwnerManualResumeInspection(inspection, webcrypto);
  await DB.prepare(`
    INSERT INTO owner_manual_resume_authorizations (
      authorization_id, owner_id, task_id, scope, inspection_digest, issued_at, expires_at
    ) VALUES (?, 'owner', 73, 'manual_resume', ?, ?, ?)
  `).bind(AUTH_ID, digest, ISSUED, expiresAt).run();
  await DB.prepare(`
    INSERT INTO owner_manual_resume_authorization_audit (
      event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at
    ) VALUES (?, ?, 'owner', 73, ?, 'issued', ?)
  `).bind("manual-resume-issued-event-0001", AUTH_ID, digest, ISSUED).run();
  return { mf, DB, digest };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

const consume = DB => consumeFreshOwnerManualResumeAuthorization({
  db: DB, principal: OWNER, authorizationId: AUTH_ID, taskId: 73,
  now: NOW, cryptoProvider: webcrypto
});

async function state(DB) {
  return {
    task: await DB.prepare("SELECT status, recovery_state, lease_generation, updated_at FROM agent_tasks WHERE id=73").first(),
    authorization: await DB.prepare("SELECT consumed_at, consumed_by, revoked_at FROM owner_manual_resume_authorizations WHERE authorization_id=?").bind(AUTH_ID).first(),
    consumedEvents: (await DB.prepare("SELECT COUNT(*) AS count FROM owner_manual_resume_authorization_audit WHERE authorization_id=? AND event_type='consumed'").bind(AUTH_ID).first()).count,
    revokedEvents: (await DB.prepare("SELECT COUNT(*) AS count FROM owner_manual_resume_authorization_audit WHERE authorization_id=? AND event_type='revoked'").bind(AUTH_ID).first()).count
  };
}

test("real local D1 consumes once and records the audit receipt without changing task execution state", async () => {
  const { mf, DB } = await createDatabase("manual-resume-local-d1-single-use");
  try {
    const before = await state(DB);
    const result = await consume(DB);
    const after = await state(DB);
    assert.equal(result.consumed, true);
    assert.equal(result.auditRecorded, true);
    assert.equal(result.taskResumed, false);
    assert.equal(result.taskExecution, false);
    assert.equal(result.queueDispatch, false);
    assert.equal(result.providerInvocation, false);
    assert.equal(after.authorization.consumed_by, "owner");
    assert.equal(after.consumedEvents, 1);
    assert.deepEqual(after.task, before.task);
  } finally {
    await mf.dispose();
  }
});

test("real local D1 concurrent consumption permits exactly one winner and one immutable consumed receipt", async () => {
  const { mf, DB } = await createDatabase("manual-resume-local-d1-concurrent");
  try {
    const results = await Promise.all([consume(DB), consume(DB)]);
    assert.equal(results.filter(result => result.consumed === true).length, 1);
    assert.equal(results.filter(result => result.consumed === false).length, 1);
    const after = await state(DB);
    assert.equal(after.consumedEvents, 1);
    assert.equal(after.authorization.consumed_by, "owner");
    assert.ok(after.authorization.consumed_at);
    assert.equal(after.task.status, "queued");
    assert.equal(after.task.recovery_state, "none");
    assert.equal(after.task.lease_generation, 4);
  } finally {
    await mf.dispose();
  }
});

test("real local D1 rolls back authorization consumption when the audit insert fails", async () => {
  const { mf, DB } = await createDatabase("manual-resume-local-d1-audit-rollback");
  try {
    await DB.prepare(`
      CREATE TRIGGER fail_manual_resume_consumption_audit
      BEFORE INSERT ON owner_manual_resume_authorization_audit
      WHEN NEW.event_type = 'consumed'
      BEGIN
        SELECT RAISE(ABORT, 'forced consumption audit failure');
      END;
    `).run();
    const result = await consume(DB);
    assert.equal(result.consumed, false);
    assert.equal(result.reason, "authorization_consumption_failed");
    const after = await state(DB);
    assert.equal(after.authorization.consumed_at, null);
    assert.equal(after.authorization.consumed_by, null);
    assert.equal(after.consumedEvents, 0);
    assert.equal(after.task.status, "queued");
    assert.equal(after.task.lease_generation, 4);
  } finally {
    await mf.dispose();
  }
});

console.log("Manual resume authorization real local D1 integration tests passed.");


test("real local D1 rejects an expired authorization without consuming it", async () => {
  const { mf, DB } = await createDatabase("manual-resume-local-d1-expired", {
    expiresAt: "2026-12-22T16:00:29.000Z"
  });
  try {
    const result = await consume(DB);
    assert.equal(result.consumed, false);
    assert.equal(result.reason, "authorization_not_current");
    const after = await state(DB);
    assert.equal(after.authorization.consumed_at, null);
    assert.equal(after.consumedEvents, 0);
  } finally {
    await mf.dispose();
  }
});

test("real local D1 rejects task mutation between fresh inspection and atomic consumption", async () => {
  const { mf, DB } = await createDatabase("manual-resume-local-d1-task-fence");
  try {
    let injected = false;
    const fencedDB = new Proxy(DB, {
      get(target, property) {
        if (property === "batch") {
          return async statements => {
            if (!injected) {
              injected = true;
              await target.prepare("UPDATE agent_tasks SET updated_at = ? WHERE id = ?")
                .bind("2026-12-22T16:00:31.000Z", 73).run();
            }
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
    const result = await consume(fencedDB);
    assert.equal(injected, true);
    assert.equal(result.consumed, false);
    assert.equal(result.reason, "authorization_not_current_or_tuple_mismatch");
    const after = await state(DB);
    assert.equal(after.authorization.consumed_at, null);
    assert.equal(after.consumedEvents, 0);
    assert.equal(after.task.updated_at, "2026-12-22T16:00:31.000Z");
    assert.equal(after.task.status, "queued");
    assert.equal(after.task.lease_generation, 4);
  } finally {
    await mf.dispose();
  }
});


test("real local D1 serializes a revoke-versus-consume race to exactly one terminal outcome", async () => {
  const { mf, DB, digest } = await createDatabase("manual-resume-local-d1-revoke-consume-race");
  try {
    const revoke = () => revokeOwnerManualResumeAuthorization({
      db: DB,
      principal: OWNER,
      authorizationId: AUTH_ID,
      auditEventId: "manual-resume-revoked-event-race-0001",
      taskId: 73,
      inspectionDigest: digest,
      now: NOW
    });
    const [consumeResult, revokeResult] = await Promise.all([
      consume(DB),
      revoke()
    ]);
    const after = await state(DB);
    const consumed = consumeResult.consumed === true;
    const revoked = revokeResult.revoked === true;

    assert.notEqual(consumed, revoked, "exactly one terminal operation must win");
    assert.equal(after.consumedEvents, consumed ? 1 : 0);
    assert.equal(after.revokedEvents, revoked ? 1 : 0);
    assert.equal(Number(Boolean(after.authorization.consumed_at)) +
      Number(Boolean(after.authorization.revoked_at)), 1);
    assert.equal(after.task.status, "queued");
    assert.equal(after.task.recovery_state, "none");
    assert.equal(after.task.lease_generation, 4);
    assert.equal(consumeResult.taskResumed ?? false, false);
    assert.equal(consumeResult.taskExecution ?? false, false);
  } finally {
    await mf.dispose();
  }
});


test("real local D1 owner route consumes once, rejects replay, and never resumes the task", async () => {
  const { mf, DB } = await createDatabase("manual-resume-local-d1-owner-route", {
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString()
  });
  try {
    const { default: worker } = await import("../src/entry.js");
    const makeRequest = () => new Request(
      "https://vcs.example.workers.dev/api/companion/owner/manual-resume-authorizations/consume",
      {
        method: "POST",
        headers: {
          Origin: "https://vcs.example.workers.dev",
          "Content-Type": "application/json; charset=utf-8"
        },
        body: JSON.stringify({ authorizationId: AUTH_ID, taskId: 73 })
      }
    );
    const env = { DB, OWNER_ACCESS_EMAIL: "owner@example.com" };
    const context = { access: { async getIdentity() { return { email: "owner@example.com" }; } } };
    const before = await state(DB);

    const first = await worker.fetch(makeRequest(), env, context);
    const firstBody = await first.json();
    assert.equal(first.status, 200);
    assert.equal(firstBody.success, true);
    assert.equal(firstBody.auditRecorded, true);
    assert.deepEqual(firstBody.safety, {
      ownerAuthenticated: true,
      authorizationConsumed: true,
      taskResumed: false,
      taskExecution: false,
      queueDispatch: false,
      providerInvocation: false
    });

    const replay = await worker.fetch(makeRequest(), env, context);
    const replayBody = await replay.json();
    assert.equal(replay.status, 409);
    assert.equal(replayBody.reason, "authorization_not_current");
    assert.equal(replayBody.safety.taskResumed, false);
    assert.equal(replayBody.safety.taskExecution, false);

    const after = await state(DB);
    assert.equal(after.consumedEvents, 1);
    assert.equal(after.authorization.consumed_by, "owner");
    assert.deepEqual(after.task, before.task);
  } finally {
    await mf.dispose();
  }
});


test("real local D1 owner route revokes once, rejects replay, and never changes task execution state", async () => {
  const { mf, DB } = await createDatabase("manual-resume-local-d1-owner-revoke-route", {
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString()
  });
  try {
    const { default: worker } = await import("../src/entry.js");
    const makeRequest = () => new Request(
      "https://vcs.example.workers.dev/api/companion/owner/manual-resume-authorizations/revoke",
      {
        method: "POST",
        headers: {
          Origin: "https://vcs.example.workers.dev",
          "Content-Type": "application/json; charset=utf-8"
        },
        body: JSON.stringify({ authorizationId: AUTH_ID, taskId: 73 })
      }
    );
    const env = { DB, OWNER_ACCESS_EMAIL: "owner@example.com" };
    const context = { access: { async getIdentity() { return { email: "owner@example.com" }; } } };
    const before = await state(DB);

    const first = await worker.fetch(makeRequest(), env, context);
    const firstBody = await first.json();
    assert.equal(first.status, 200);
    assert.equal(firstBody.success, true);
    assert.equal(firstBody.auditRecorded, true);
    assert.equal(firstBody.authorization.authorizationId, AUTH_ID);
    assert.deepEqual(firstBody.safety, {
      ownerAuthenticated: true,
      authorizationRevoked: true,
      taskChanged: false,
      taskExecution: false
    });

    const replay = await worker.fetch(makeRequest(), env, context);
    const replayBody = await replay.json();
    assert.equal(replay.status, 409);
    assert.equal(replayBody.reason, "authorization_not_current");
    assert.equal(replayBody.safety.authorizationRevoked, false);
    assert.equal(replayBody.safety.taskExecution, false);

    const after = await state(DB);
    assert.equal(after.revokedEvents, 1);
    assert.equal(after.consumedEvents, 0);
    assert.ok(after.authorization.revoked_at);
    assert.equal(after.authorization.consumed_at, null);
    assert.deepEqual(after.task, before.task);
  } finally {
    await mf.dispose();
  }
});
