import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { commitOwnerManualResume } from "../src/agents/owner-manual-resume-atomic-commit.js";
import { createNonprodAgentQueueOutboxDispatcher } from "../src/agents/agent-queue-nonprod-outbox-dispatcher.js";
import { dispatchNextAgentTaskOutbox } from "../src/agents/agent-task-outbox-dispatcher.js";
import { createTrustedDurableQueueWorkerEventHandler } from "../src/agents/trusted-durable-queue-worker-event-handler.js";
import { issueOwnerManualResumeAuthorization } from "../src/agents/owner-manual-resume-authorization-store.js";
import { digestOwnerManualResumeInspection } from "../src/agents/owner-manual-resume-authorization-issuance.js";
import { getAgent, AGENT_REGISTRY_VERSION } from "../src/agents/agent-registry.js";
import { DURABLE_AGENT_TASK_ALLOWLIST } from "../src/agents/agent-task-durable-allowlist.js";
import {
  DURABLE_TASK_RESUME_POLICIES,
  DURABLE_TASK_RESUME_POLICY_VERSION
} from "../src/agents/agent-task-resume-policy-registry.js";

const OWNER = Object.freeze({ authenticated: true, type: "owner", id: "owner" });
const NOW = "2026-12-24T20:00:00.000Z";
const TASK_ID = 73;
const AUTH_ID = "manual-resume-atomic-integration-0001";
const EFFECT_ID = 11;
const AGENT_ROLE = "system_observer";
const TASK_TYPE = "system_health_check";
const UPDATED_AT = "2026-12-24T19:59:00.000Z";
const EFFECT_AT = "2026-12-24T19:58:00.000Z";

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

function makeInspection() {
  const agent = getAgent(AGENT_ROLE);
  const policy = DURABLE_TASK_RESUME_POLICIES[TASK_TYPE];
  const effect = {
    effectId: EFFECT_ID,
    state: "not_applied",
    operationType: "observer.read",
    attemptGeneration: 1,
    lastLeaseGeneration: 1,
    createdAt: EFFECT_AT,
    updatedAt: EFFECT_AT,
    resolvedAt: EFFECT_AT
  };
  return {
    taskId: TASK_ID,
    observedAt: NOW,
    classification: "owner_reconciliation_review_required",
    safeToResume: false,
    executionInvoked: false,
    task: {
      agentRole: AGENT_ROLE,
      taskType: TASK_TYPE,
      status: "failed",
      recoveryState: "awaiting_reconciliation",
      recoveryTransitionId: null,
      leaseGeneration: 1,
      attempts: 1,
      lease: { hasToken: false, active: false, expiresAt: null },
      checkpoint: { present: false, valid: true, stageKey: null, stageVersion: null, digest: null },
      nextAttemptAt: null,
      createdAt: EFFECT_AT,
      updatedAt: UPDATED_AT
    },
    executionPolicy: {
      registryVersion: AGENT_REGISTRY_VERSION,
      resumePolicyVersion: DURABLE_TASK_RESUME_POLICY_VERSION,
      agentEnabled: agent.enabled,
      agentMaxRetries: agent.maxRetries,
      maxAttempts: agent.maxRetries + 1,
      durableExecutorAllowed: DURABLE_AGENT_TASK_ALLOWLIST[TASK_TYPE] === AGENT_ROLE,
      restartSafeWithoutCheckpoint: policy.restartSafeWithoutCheckpoint,
      checkpointResumeEnabled: policy.checkpointResumeEnabled
    },
    evidence: {
      verified: true,
      effectCount: 1,
      auditCount: 1,
      unknownEffectCount: 0,
      effects: [effect],
      issues: [],
      fingerprintInput: "trusted-fixture-evidence"
    },
    reconciliationLease: { present: false, active: false, actorId: null, generation: null, expiresAt: null },
    approvals: { count: 0, pendingCount: 0, consumedCount: 0, revokedCount: 0, records: [] },
    commits: { count: 0, outcomes: [] },
    sections: {}
  };
}

async function createDatabase(name) {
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
        project_id INTEGER,
        character_id INTEGER,
        content_id INTEGER,
        agent_role TEXT NOT NULL,
        task_type TEXT NOT NULL,
        status TEXT NOT NULL,
        recovery_state TEXT NOT NULL,
        input_data TEXT,
        output_data TEXT,
        priority INTEGER NOT NULL DEFAULT 5,
        attempts INTEGER NOT NULL DEFAULT 0,
        next_attempt_at TEXT,
        lease_generation INTEGER NOT NULL DEFAULT 0,
        lease_token TEXT,
        lease_expires_at TEXT,
        heartbeat_at TEXT,
        stage_key TEXT,
        stage_version TEXT,
        checkpoint_json TEXT,
        recovery_transition_id TEXT,
        error_message TEXT,
        started_at TEXT,
        completed_at TEXT,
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
      CREATE TABLE agent_task_reconciliation_leases (
        task_id INTEGER PRIMARY KEY,
        actor_id TEXT,
        lease_token TEXT,
        generation INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE owner_reconciliation_approvals (
        approval_id TEXT PRIMARY KEY,
        task_id INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        consumed_at TEXT,
        revoked_at TEXT
      );
      CREATE TABLE owner_reconciliation_resolution_commits (
        approval_id TEXT PRIMARY KEY,
        task_id INTEGER NOT NULL,
        effect_id INTEGER NOT NULL,
        resolution TEXT NOT NULL,
        lease_generation INTEGER NOT NULL,
        committed_at TEXT NOT NULL
      );
      CREATE TABLE agent_task_events (
        event_id TEXT PRIMARY KEY NOT NULL,
        task_id INTEGER NOT NULL,
        event_type TEXT NOT NULL,
        lease_generation INTEGER,
        stage_key TEXT,
        correlation_id TEXT,
        details_json TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE agent_task_outbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        task_id INTEGER NOT NULL,
        dedupe_key TEXT NOT NULL UNIQUE,
        event_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        delivery_state TEXT NOT NULL DEFAULT 'pending',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        available_at TEXT NOT NULL,
        lease_token TEXT,
        lease_expires_at TEXT,
        created_at TEXT NOT NULL,
        delivered_at TEXT
      );
      CREATE TABLE agent_task_queue_inbox (
        event_id TEXT PRIMARY KEY NOT NULL,
        task_id INTEGER NOT NULL,
        idempotency_key TEXT NOT NULL UNIQUE,
        state TEXT NOT NULL DEFAULT 'processing',
        lease_token TEXT,
        lease_expires_at TEXT,
        attempt_count INTEGER NOT NULL DEFAULT 1,
        outcome TEXT,
        received_at TEXT NOT NULL,
        processed_at TEXT
      );
    `;
    await DB.batch(splitSqlStatements(schema).map(sql => DB.prepare(sql)));
    for (const file of [
      "0016_manual_resume_authorization.sql",
      "0017_manual_resume_audit_invariants.sql"
    ]) {
      const migration = await readFile(new URL("../migrations/" + file, import.meta.url), "utf8");
      await DB.batch(splitSqlStatements(migration).map(sql => DB.prepare(sql)));
    }
    await DB.prepare(`
      INSERT INTO agent_tasks (
        id, agent_role, task_type, status, recovery_state, attempts,
        lease_generation, created_at, updated_at
      ) VALUES (?, ?, ?, 'failed', 'awaiting_reconciliation', 1, 1, ?, ?)
    `).bind(TASK_ID, AGENT_ROLE, TASK_TYPE, EFFECT_AT, UPDATED_AT).run();
    await DB.prepare(`
      INSERT INTO agent_task_effects (
        id, task_id, operation_key, operation_type, request_fingerprint,
        attempt_generation, last_lease_generation, state, created_at, updated_at, resolved_at
      ) VALUES (?, ?, 'observer-op-73', 'observer.read', ?, 1, 1, 'not_applied', ?, ?, ?)
    `).bind(EFFECT_ID, TASK_ID, "a".repeat(64), EFFECT_AT, EFFECT_AT, EFFECT_AT).run();
    const inspection = makeInspection();
    const digest = await digestOwnerManualResumeInspection(inspection, webcrypto);
    await issueOwnerManualResumeAuthorization({
      db: DB,
      principal: OWNER,
      authorizationId: AUTH_ID,
      auditEventId: "manual-resume-issued-atomic-0001",
      taskId: TASK_ID,
      inspectionDigest: digest,
      issuedAt: "2026-12-24T19:59:10.000Z",
      expiresAt: "2026-12-24T20:10:00.000Z"
    });
    return { mf, DB, inspection, digest };
  } catch (error) {
    await mf.dispose();
    throw error;
  }
}

async function snapshot(DB) {
  return {
    task: await DB.prepare("SELECT status, recovery_state, attempts, lease_generation, updated_at FROM agent_tasks WHERE id=?").bind(TASK_ID).first(),
    authorization: await DB.prepare("SELECT consumed_at, consumed_by FROM owner_manual_resume_authorizations WHERE authorization_id=?").bind(AUTH_ID).first(),
    eventCount: (await DB.prepare("SELECT COUNT(*) AS count FROM agent_task_events WHERE task_id=?").bind(TASK_ID).first()).count,
    outboxCount: (await DB.prepare("SELECT COUNT(*) AS count FROM agent_task_outbox WHERE task_id=?").bind(TASK_ID).first()).count,
    auditCount: (await DB.prepare("SELECT COUNT(*) AS count FROM owner_manual_resume_authorization_audit WHERE authorization_id=? AND event_type='consumed'").bind(AUTH_ID).first()).count
  };
}

const commit = (DB, inspection) => commitOwnerManualResume({
  db: DB, principal: OWNER, authorizationId: AUTH_ID, inspection, now: NOW, cryptoProvider: webcrypto
});

test("real local D1 atomically consumes authorization, transitions task, appends event, and creates one outbox row", async () => {
  const { mf, DB, inspection } = await createDatabase("manual-resume-atomic-success");
  try {
    const result = await commit(DB, inspection);
    assert.equal(result.committed, true);
    assert.equal(result.replayed, false);
    assert.equal(result.taskQueued, true);
    assert.equal(result.taskResumed, false);
    assert.equal(result.queuePublished, false);
    assert.equal(result.taskExecution, false);
    assert.equal(result.providerInvocation, false);
    const after = await snapshot(DB);
    assert.equal(after.task.status, "queued");
    assert.equal(after.task.recovery_state, "ready");
    assert.equal(after.task.attempts, 1, "manual resume must not reset or increment attempts");
    assert.equal(after.task.lease_generation, 2, "transition must advance the fencing generation");
    assert.equal(after.authorization.consumed_by, "owner");
    assert.equal(after.eventCount, 1);
    assert.equal(after.outboxCount, 1);
    assert.equal(after.auditCount, 1);
  } finally {
    await mf.dispose();
  }
});

test("real local D1 recovers a committed response-loss replay without duplicate event or outbox rows", async () => {
  const { mf, DB, inspection } = await createDatabase("manual-resume-atomic-replay");
  try {
    const first = await commit(DB, inspection);
    const replay = await commit(DB, inspection);
    assert.equal(first.eventId, replay.eventId);
    assert.equal(replay.committed, true);
    assert.equal(replay.replayed, true);
    const after = await snapshot(DB);
    assert.equal(after.eventCount, 1);
    assert.equal(after.outboxCount, 1);
    assert.equal(after.auditCount, 1);
  } finally {
    await mf.dispose();
  }
});

test("real local D1 rolls back authorization consumption when task snapshot changes before commit", async () => {
  const { mf, DB, inspection } = await createDatabase("manual-resume-atomic-stale-task");
  try {
    await DB.prepare("UPDATE agent_tasks SET updated_at=? WHERE id=?")
      .bind("2026-12-24T20:00:01.000Z", TASK_ID).run();
    await assert.rejects(() => commit(DB, inspection), /NOT NULL constraint failed: agent_task_events.event_id/);
    const after = await snapshot(DB);
    assert.equal(after.authorization.consumed_at, null);
    assert.equal(after.task.status, "failed");
    assert.equal(after.eventCount, 0);
    assert.equal(after.outboxCount, 0);
    assert.equal(after.auditCount, 0);
  } finally {
    await mf.dispose();
  }
});

test("real local D1 rolls back all writes when authorization audit insertion fails", async () => {
  const { mf, DB, inspection } = await createDatabase("manual-resume-atomic-audit-rollback");
  try {
    await DB.prepare(`
      CREATE TRIGGER fail_manual_resume_audit
      BEFORE INSERT ON owner_manual_resume_authorization_audit
      WHEN NEW.event_type='consumed'
      BEGIN SELECT RAISE(ABORT, 'forced manual resume audit failure'); END;
    `).run();
    await assert.rejects(() => commit(DB, inspection), /forced manual resume audit failure/);
    const after = await snapshot(DB);
    assert.equal(after.authorization.consumed_at, null);
    assert.equal(after.task.status, "failed");
    assert.equal(after.eventCount, 0);
    assert.equal(after.outboxCount, 0);
    assert.equal(after.auditCount, 0);
  } finally {
    await mf.dispose();
  }
});

test("real local D1 serializes concurrent commits to one transition, event, outbox row, and audit receipt", async () => {
  const { mf, DB, inspection } = await createDatabase("manual-resume-atomic-concurrent");
  try {
    const results = await Promise.all([commit(DB, inspection), commit(DB, inspection)]);
    assert.equal(results.filter(result => result.committed && !result.replayed).length, 1);
    assert.equal(results.filter(result => result.committed && result.replayed).length, 1);
    const after = await snapshot(DB);
    assert.equal(after.task.status, "queued");
    assert.equal(after.eventCount, 1);
    assert.equal(after.outboxCount, 1);
    assert.equal(after.auditCount, 1);
  } finally {
    await mf.dispose();
  }
});

console.log("Owner manual resume atomic commit local D1 integration tests passed.");


test("routes the real owner manual-resume atomic commit through the existing outbox relay", async () => {
  const { mf, DB, inspection } = await createDatabase("manual-resume-atomic-outbox-relay");
  try {
    const committed = await commit(DB, inspection);
    assert.equal(committed.committed, true);
    assert.equal(committed.replayed, false);
    assert.equal(committed.queuePublished, false);

    const beforeDispatch = await DB.prepare(
      "SELECT delivery_state, attempt_count, dedupe_key FROM agent_task_outbox WHERE event_id = ?"
    ).bind(committed.eventId).first();
    assert.equal(beforeDispatch.delivery_state, "pending");
    assert.equal(beforeDispatch.attempt_count, 0);

    const sent = [];
    let currentTime = NOW;
    let expireFirstDeliveryLease = true;
    const dispatcher = createNonprodAgentQueueOutboxDispatcher({
      env: {
        DB,
        AGENT_TASK_QUEUE: {
          async send(envelope) {
            sent.push(envelope);
            if (expireFirstDeliveryLease) {
              expireFirstDeliveryLease = false;
              currentTime = new Date(Date.parse(NOW) + 30_001).toISOString();
            }
          }
        }
      },
      dispatch: args => dispatchNextAgentTaskOutbox({
        ...args,
        cryptoProvider: webcrypto
      }),
      clock: () => currentTime,
      retryRandom: () => 0.5
    });

    const firstDispatch = await dispatcher();
    assert.equal(firstDispatch.processed, 1);
    assert.equal(firstDispatch.outcomes[0].reason, "published_ack_lost");
    assert.equal(sent.length, 1);

    const afterLostAck = await DB.prepare(
      "SELECT delivery_state, attempt_count, lease_token, lease_expires_at FROM agent_task_outbox WHERE event_id = ?"
    ).bind(committed.eventId).first();
    assert.equal(afterLostAck.delivery_state, "delivering");
    assert.equal(afterLostAck.attempt_count, 1);
    assert.ok(afterLostAck.lease_token);
    assert.equal(afterLostAck.lease_expires_at, new Date(Date.parse(NOW) + 30_000).toISOString());

    const secondDispatch = await dispatcher();
    assert.equal(secondDispatch.processed, 2);
    assert.equal(secondDispatch.outcomes[0].reason, "delivered");
    assert.equal(secondDispatch.outcomes[1].reason, "no_due_event");
    assert.equal(sent.length, 2);
    assert.deepEqual(sent[1], sent[0]);
    assert.deepEqual(sent[0], {
      eventId: committed.eventId,
      taskId: TASK_ID,
      idempotencyKey: committed.outboxDedupeKey,
      eventType: "agent_task_dispatch",
      payloadJson: JSON.stringify({
        version: 1,
        taskId: TASK_ID,
        eventId: committed.eventId
      })
    });

    const afterDispatch = await DB.prepare(
      "SELECT delivery_state, attempt_count, lease_token, lease_expires_at FROM agent_task_outbox WHERE event_id = ?"
    ).bind(committed.eventId).first();
    assert.equal(afterDispatch.delivery_state, "delivered");
    assert.equal(afterDispatch.attempt_count, 2);
    assert.equal(afterDispatch.lease_token, null);
    assert.equal(afterDispatch.lease_expires_at, null);

    const lifecycle = await DB.prepare(
      "SELECT event_type, correlation_id FROM agent_task_events WHERE event_id = ?"
    ).bind(committed.eventId).first();
    assert.equal(lifecycle.event_type, "owner_manual_resume_committed");
    assert.equal(lifecycle.correlation_id, AUTH_ID);

    const authorization = await DB.prepare(
      "SELECT consumed_at, consumed_by FROM owner_manual_resume_authorizations WHERE authorization_id = ?"
    ).bind(AUTH_ID).first();
    assert.equal(authorization.consumed_at, NOW);
    assert.equal(authorization.consumed_by, "owner");

    const deliveries = sent.map(envelope => ({
      body: envelope,
      calls: [],
      async ack() { this.calls.push("ack"); },
      async retry(options) { this.calls.push(["retry", options]); }
    }));
    const consumeQueue = createTrustedDurableQueueWorkerEventHandler({
      env: { DB },
      clock: () => NOW,
      now: () => NOW,
      retryDelaySeconds: 41
    });
    const consumed = await consumeQueue({ messages: deliveries });
    assert.deepEqual(consumed, { received: 2, acknowledged: 2, retried: 0 });
    assert.deepEqual(deliveries.map(delivery => delivery.calls), [["ack"], ["ack"]]);

    const resumedTask = await DB.prepare(
      "SELECT status, recovery_state, attempts, lease_generation, output_data, lease_token, lease_expires_at FROM agent_tasks WHERE id = ?"
    ).bind(TASK_ID).first();
    assert.equal(resumedTask.status, "completed");
    assert.equal(resumedTask.recovery_state, "ready");
    assert.equal(resumedTask.attempts, 2);
    assert.equal(resumedTask.lease_generation, 3);
    assert.equal(resumedTask.lease_token, null);
    assert.equal(resumedTask.lease_expires_at, null);
    const observerReport = JSON.parse(resumedTask.output_data);
    assert.equal(observerReport.observer, "system_observer");
    assert.equal(observerReport.mode, "read_only");
    assert.ok(Array.isArray(observerReport.checks));
    assert.deepEqual(observerReport.actionsTaken, []);

    const inbox = await DB.prepare(
      "SELECT state, outcome, attempt_count, lease_token, lease_expires_at FROM agent_task_queue_inbox WHERE event_id = ?"
    ).bind(committed.eventId).first();
    assert.equal(inbox.state, "processed");
    assert.equal(inbox.outcome, "executed");
    assert.equal(inbox.attempt_count, 1);
    assert.equal(inbox.lease_token, null);
    assert.equal(inbox.lease_expires_at, null);
  } finally {
    await mf.dispose();
  }
});
