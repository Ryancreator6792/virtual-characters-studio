import test from "node:test";
import assert from "node:assert/strict";

import { classifyExpiredTaskLease } from "../src/agents/agent-task-recovery-policy.js";

import {
  claimAgentTaskWithLease,
  heartbeatAgentTaskLease,
  checkpointAgentTaskLease,
  completeAgentTaskWithLease,
  failAgentTaskWithLease,
  scheduleAgentTaskRetryWithLease,
  recoverExpiredAgentTaskLease
} from "../src/agents/agent-task-lease-store.js";

function createDatabase(seed = {}) {
  const effectRows = seed.effects ?? [];
  const rows = new Map([[1, {
    id: 1,
    project_id: null,
    character_id: null,
    content_id: null,
    agent_role: "scriptwriter",
    task_type: "write_script",
    input_data: '{"topic":"test"}',
    output_data: null,
    status: "queued",
    priority: 5,
    attempts: 0,
    error_message: null,
    created_at: "2026-12-19T00:00:00.000Z",
    started_at: null,
    completed_at: null,
    recovery_state: "ready",
    lease_generation: 0,
    lease_token: null,
    lease_expires_at: null,
    heartbeat_at: null,
    next_attempt_at: null,
    stage_key: null,
    stage_version: null,
    checkpoint_json: null,
    ...seed
  }]]);
  for (const row of seed.otherTasks ?? []) rows.set(row.id, { ...row });

  const db = {
    prepare(sql) {
      let values = [];
      const normalized = sql.replace(/\s+/g, " ").trim();
      return {
        bind(...args) { values = args; return this; },
        async run() {
          if (typeof db.beforeRun === "function") {
            await db.beforeRun(normalized, values, rows);
          }
          const id = normalized.includes("WHERE id = ?") ? values.find((v, i) => {
            return Number.isSafeInteger(v) && v === 1;
          }) : null;
          const task = rows.get(id ?? 1);
          if (!task) return { meta: { changes: 0 } };


          if (normalized.includes("SET status = ?, recovery_state = ?, next_attempt_at = ?")) {
            const [status, recoveryState, nextAttemptAt, errorMessage, completedStatus, completedAt,
              taskId, agentId, token, generation, now, attempts] = values;
            if (task.id !== taskId || task.agent_role !== agentId ||
              task.status !== "processing" || task.lease_token !== token ||
              task.lease_generation !== generation || !(task.lease_expires_at <= now) ||
              task.attempts !== attempts) return { meta: { changes: 0 } };
            Object.assign(task, {
              status, recovery_state: recoveryState, next_attempt_at: nextAttemptAt,
              error_message: errorMessage, completed_at: completedStatus === "failed" ? completedAt : null,
              lease_token: null, lease_expires_at: null, heartbeat_at: null,
              lease_generation: task.lease_generation + 1
            });
            return { meta: { changes: 1 } };
          }
          if (normalized.includes("SET status = 'processing'")) {
            const [startedAt, token, expiresAt, heartbeatAt, taskId, agentId, now, maxAttempts,
              capacityAgentId, capacityNow, maxConcurrentTasks] = values;
            const activeCount = [...rows.values()].filter(row =>
              row.agent_role === capacityAgentId &&
              row.status === "processing" &&
              row.lease_expires_at > capacityNow
            ).length;
            if (
              task.id !== taskId || task.agent_role !== agentId ||
              task.status !== "queued" ||
              !["ready", "retry_wait"].includes(task.recovery_state) ||
              (task.next_attempt_at && task.next_attempt_at > now) ||
              task.attempts >= maxAttempts ||
              activeCount >= maxConcurrentTasks
            ) return { meta: { changes: 0 } };
            Object.assign(task, {
              status: "processing", started_at: startedAt, attempts: task.attempts + 1,
              error_message: null, lease_token: token, lease_expires_at: expiresAt,
              heartbeat_at: heartbeatAt, lease_generation: task.lease_generation + 1,
              recovery_state: "ready", next_attempt_at: null
            });
            return { meta: { changes: 1 } };
          }
          if (normalized.includes("SET heartbeat_at = ?, lease_expires_at = ?")) {
            const [heartbeatAt, expiresAt, taskId, agentId, token, generation, now, , maxExpiresAt] = values;
            if (task.id !== taskId || task.agent_role !== agentId || task.status !== "processing" ||
              task.lease_token !== token || task.lease_generation !== generation ||
              !(task.lease_expires_at > now) || (task.heartbeat_at && task.heartbeat_at > now) ||
              task.lease_expires_at > maxExpiresAt) return { meta: { changes: 0 } };
            task.heartbeat_at = heartbeatAt; task.lease_expires_at = expiresAt;
            return { meta: { changes: 1 } };
          }
          if (normalized.includes("SET checkpoint_json =")) {
            const [checkpoint, stageKey, stageVersion, heartbeatAt, taskId, agentId, token, generation, now] = values;
            if (task.id !== taskId || task.agent_role !== agentId || task.status !== "processing" ||
              task.lease_token !== token || task.lease_generation !== generation ||
              !(task.lease_expires_at > now) || (task.heartbeat_at && task.heartbeat_at > now)) return { meta: { changes: 0 } };
            Object.assign(task, { checkpoint_json: checkpoint, stage_key: stageKey, stage_version: stageVersion, heartbeat_at: heartbeatAt });
            return { meta: { changes: 1 } };
          }
          if (normalized.includes("SET status = 'completed'")) {
            const [output, completedAt, taskId, agentId, token, generation, now] = values;
            if (task.id !== taskId || task.agent_role !== agentId || task.status !== "processing" ||
              task.lease_token !== token || task.lease_generation !== generation ||
              !(task.lease_expires_at > now)) return { meta: { changes: 0 } };
            Object.assign(task, { status: "completed", output_data: output, error_message: null,
              completed_at: completedAt, lease_token: null, lease_expires_at: null, heartbeat_at: null });
            return { meta: { changes: 1 } };
          }
          if (normalized.includes("SET status = 'failed'")) {
            const [error, completedAt, recoveryState, taskId, agentId, token, generation, now] = values;
            if (task.id !== taskId || task.agent_role !== agentId || task.status !== "processing" ||
              task.lease_token !== token || task.lease_generation !== generation ||
              !(task.lease_expires_at > now)) return { meta: { changes: 0 } };
            Object.assign(task, { status: "failed", error_message: error, completed_at: completedAt,
              recovery_state: recoveryState, lease_token: null, lease_expires_at: null, heartbeat_at: null });
            return { meta: { changes: 1 } };
          }
          if (normalized.includes("SET status = 'queued', recovery_state = 'retry_wait'")) {
            const [nextAttemptAt, error, taskId, agentId, token, generation, now, maxAttempts] = values;
            if (task.id !== taskId || task.agent_role !== agentId || task.status !== "processing" ||
              task.lease_token !== token || task.lease_generation !== generation ||
              !(task.lease_expires_at > now) || task.attempts >= maxAttempts) {
              return { meta: { changes: 0 } };
            }
            Object.assign(task, {
              status: "queued", recovery_state: "retry_wait",
              next_attempt_at: nextAttemptAt, error_message: error,
              completed_at: null, lease_token: null, lease_expires_at: null,
              heartbeat_at: null
            });
            return { meta: { changes: 1 } };
          }
          throw new Error("Unexpected SQL: " + normalized);
        },
        async all() {
          if (normalized.includes("FROM agent_task_effects")) return { results: effectRows };
          throw new Error("Unexpected ALL: " + normalized);
        },
        async first() {
          const id = values[0];
          const row = rows.get(id);
          if (!row) return null;

          const selectMatch = normalized.match(/^SELECT (.+) FROM agent_tasks WHERE id = \? LIMIT 1$/i);
          if (!selectMatch) throw new Error("Unexpected SELECT: " + normalized);
          const columns = selectMatch[1].split(",").map(column => column.trim());
          return Object.fromEntries(columns.map(column => [column, row[column] ?? null]));
        }
      };
    }
  };
  db.effectRows = effectRows;
  return { db, rows };
}

const fixedNow = Date.parse("2026-12-19T01:00:00.000Z");
const tokenA = "lease-token-worker-a-0000000001";
const tokenB = "lease-token-worker-b-0000000002";

async function claim(db, token = tokenA, now = fixedNow) {
  return claimAgentTaskWithLease({
    db,
    taskId: 1,
    agentId: "scriptwriter",
    now,
    leaseDurationMs: 60000,
    tokenFactory: () => token
  });
}

test("claims queued task with a cryptographically scoped lease identity", async () => {
  const { db, rows } = createDatabase();
  const result = await claim(db);
  assert.equal(result.claimed, true);
  assert.equal(result.lease.token, tokenA);
  assert.equal(result.lease.generation, 1);
  assert.equal(rows.get(1).status, "processing");
  assert.equal(rows.get(1).recovery_state, "ready");
  assert.equal(result.task.leaseToken, undefined);
});

test("legacy queued tasks are never automatically reclaimed", async () => {
  const { db, rows } = createDatabase({ recovery_state: "legacy" });
  const result = await claim(db);
  assert.equal(result.claimed, false);
  assert.equal(rows.get(1).status, "queued");
  assert.equal(rows.get(1).recovery_state, "legacy");
  assert.equal(rows.get(1).attempts, 0);
  assert.equal(rows.get(1).lease_token, null);
});

test("only one concurrent claim can acquire the queued task", async () => {
  const { db } = createDatabase();
  const results = await Promise.all([
    claim(db, tokenA),
    claim(db, tokenB)
  ]);
  assert.equal(results.filter(result => result.claimed).length, 1);
});

test("wrong agent and exhausted attempts cannot claim", async () => {
  const { db } = createDatabase();
  const wrong = await claimAgentTaskWithLease({
    db, taskId: 1, agentId: "creative_director", now: fixedNow,
    tokenFactory: () => tokenA
  });
  assert.equal(wrong.claimed, false);

  const exhausted = createDatabase({ attempts: 99 });
  const blocked = await claim(exhausted.db, tokenB);
  assert.equal(blocked.claimed, false);
});

test("heartbeat extends only the current unexpired lease", async () => {
  const { db } = createDatabase();
  const acquired = await claim(db);
  const renewed = await heartbeatAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    now: fixedNow + 10000, leaseDurationMs: 90000
  });
  assert.equal(renewed.renewed, true);
  assert.equal(renewed.expiresAt, new Date(fixedNow + 100000).toISOString());

  const backwards = await heartbeatAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    now: fixedNow + 9000, leaseDurationMs: 90000
  });
  assert.equal(backwards.renewed, false);

  const stale = await heartbeatAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: tokenB, leaseGeneration: acquired.lease.generation,
    now: fixedNow + 11000
  });
  assert.equal(stale.renewed, false);
});

test("heartbeat renewal never shortens an existing live lease", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  const originalExpiry = rows.get(1).lease_expires_at;

  const shorter = await heartbeatAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    now: fixedNow + 10000, leaseDurationMs: 1000
  });

  assert.equal(shorter.renewed, false);
  assert.equal(rows.get(1).lease_expires_at, originalExpiry);
  assert.equal(rows.get(1).heartbeat_at, new Date(fixedNow).toISOString());

  const extended = await heartbeatAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    now: fixedNow + 10000, leaseDurationMs: 90000
  });

  assert.equal(extended.renewed, true);
  assert.equal(extended.expiresAt, new Date(fixedNow + 100000).toISOString());
  assert.ok(rows.get(1).lease_expires_at >= originalExpiry);
});

test("checkpoint writes require matching token, generation and live expiry", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  const saved = await checkpointAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    stageKey: "outline", stageVersion: "1",
    checkpoint: { completedSections: ["hook"] }, now: fixedNow + 1000
  });
  assert.equal(saved.checkpointed, true);
  assert.equal(JSON.parse(rows.get(1).checkpoint_json).completedSections[0], "hook");

  const backwards = await checkpointAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    stageKey: "outline", stageVersion: "1",
    checkpoint: { completedSections: ["stale"] }, now: fixedNow + 500
  });
  assert.equal(backwards.checkpointed, false);

  const stale = await checkpointAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: tokenB, leaseGeneration: acquired.lease.generation,
    stageKey: "outline", stageVersion: "1",
    checkpoint: { completedSections: [] }, now: fixedNow + 1000
  });
  assert.equal(stale.checkpointed, false);
});

test("stale or expired workers cannot complete a task", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  await assert.rejects(() => completeAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: tokenB, leaseGeneration: acquired.lease.generation,
    outputData: { result: "stale" }, now: fixedNow + 1000
  }), /lease is stale/);
  await assert.rejects(() => completeAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    outputData: { result: "expired" }, now: fixedNow + 61000
  }), /lease is stale/);
  assert.equal(rows.get(1).status, "processing");
});

test("worker interruption preserves the last checkpoint and fences expired completion", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);

  const checkpoint = {
    completedSections: ["hook", "outline"],
    nextSection: "draft",
    resumeContractVersion: "1"
  };
  const saved = await checkpointAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token,
    leaseGeneration: acquired.lease.generation,
    stageKey: "story-draft",
    stageVersion: "1",
    checkpoint,
    now: fixedNow + 1000
  });
  assert.equal(saved.checkpointed, true);

  // Simulate process loss: the worker returns only after its lease expired.
  await assert.rejects(() => completeAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token,
    leaseGeneration: acquired.lease.generation,
    outputData: { result: "must-not-commit" },
    now: fixedNow + 61000
  }), /lease is stale/);

  assert.equal(rows.get(1).status, "processing");
  assert.equal(rows.get(1).output_data, null);
  assert.deepEqual(JSON.parse(rows.get(1).checkpoint_json), checkpoint);
  assert.equal(rows.get(1).lease_token, acquired.lease.token);
});

test("only the current live lease can complete and releases its token", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  const completed = await completeAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    outputData: { result: "safe" }, now: fixedNow + 1000
  });
  assert.equal(completed.completed, true);
  assert.equal(completed.task.status, "completed");
  assert.equal(rows.get(1).lease_token, null);
});

test("failure defaults to reconciliation and does not silently schedule a retry", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  const failed = await failAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    errorMessage: "Provider outcome unknown", now: fixedNow + 1000
  });
  assert.equal(failed.failed, true);
  assert.equal(failed.task.status, "failed");
  assert.equal(failed.task.recoveryState, "awaiting_reconciliation");
  assert.equal(rows.get(1).next_attempt_at, null);
});

test("schedules a bounded retry only for a known-safe transient outcome", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  const scheduled = await scheduleAgentTaskRetryWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    errorMessage: "Temporary upstream connection failure",
    now: fixedNow + 1000,
    baseDelayMs: 2000,
    maxDelayMs: 10000,
    random: () => 0.5
  });

  assert.equal(scheduled.scheduled, true);
  assert.equal(scheduled.delayMs, 1000);
  assert.equal(scheduled.nextAttemptAt, new Date(fixedNow + 2000).toISOString());
  assert.equal(rows.get(1).status, "queued");
  assert.equal(rows.get(1).recovery_state, "retry_wait");
  assert.equal(rows.get(1).lease_token, null);
  assert.equal(rows.get(1).lease_expires_at, null);

  const tooEarly = await claimAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: fixedNow + 1999, tokenFactory: () => tokenB
  });
  assert.equal(tooEarly.claimed, false);

  const due = await claimAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: fixedNow + 2000, tokenFactory: () => tokenB
  });
  assert.equal(due.claimed, true);
  assert.equal(due.lease.generation, 2);
});

test("retry scheduling derives safety from journal and ignores caller outcome", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  const scheduled = await scheduleAgentTaskRetryWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    errorMessage: "Temporary failure", sideEffectOutcome: "unknown",
    now: fixedNow + 1000, baseDelayMs: 1000, maxDelayMs: 1000, random: () => 0.5
  });
  assert.equal(scheduled.scheduled, true);
  assert.equal(scheduled.sideEffectOutcome, "none");
  assert.equal(rows.get(1).status, "queued");
});

test("ambiguous side-effect outcomes are not automatically retried", async () => {
  const { db, rows } = createDatabase();
  db.effectRows.push({ state: "unknown" });
  const acquired = await claim(db);
  await assert.rejects(() => scheduleAgentTaskRetryWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    errorMessage: "Provider response was lost",
    now: fixedNow + 1000
  }), /requires reconciliation/);
  assert.equal(rows.get(1).status, "processing");
  assert.equal(rows.get(1).lease_token, tokenA);
});

test("stale lease cannot schedule a retry", async () => {
  const { db, rows } = createDatabase();
  await claim(db);
  await assert.rejects(() => scheduleAgentTaskRetryWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: tokenB, leaseGeneration: 1,
    errorMessage: "Temporary failure",
    now: fixedNow + 1000
  }), /lease is stale/);
  assert.equal(rows.get(1).status, "processing");
});

test("prepared journal effects are safe for retry and are reported", async () => {
  const { db, rows } = createDatabase();
  db.effectRows.push({ state: "prepared" });
  const acquired = await claim(db);
  const result = await scheduleAgentTaskRetryWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    errorMessage: "Transient failure", sideEffectOutcome: "unknown",
    now: fixedNow + 1000, baseDelayMs: 1000, maxDelayMs: 1000, random: () => 0.5
  });
  assert.equal(result.scheduled, true);
  assert.equal(result.sideEffectOutcome, "not_started");
  assert.equal(result.effectCount, 1);
  assert.equal(rows.get(1).recovery_state, "retry_wait");
});

test("retry budget exhaustion moves the task to dead_letter", async () => {
  const { db, rows } = createDatabase();
  let acquired = await claim(db, tokenA, fixedNow);

  for (const [index, token] of [[0, tokenA], [1, tokenB]]) {
    const retryAt = fixedNow + 1000 + index * 2000;
    const scheduled = await scheduleAgentTaskRetryWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
      errorMessage: "Transient failure",
      now: retryAt,
      baseDelayMs: 1000,
      maxDelayMs: 1000,
      random: () => 0.5
    });
    assert.equal(scheduled.scheduled, true);
    acquired = await claimAgentTaskWithLease({
      db, taskId: 1, agentId: "scriptwriter",
      now: Date.parse(scheduled.nextAttemptAt),
      tokenFactory: () => token
    });
    assert.equal(acquired.claimed, true);
  }

  const exhausted = await scheduleAgentTaskRetryWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    errorMessage: "Retry budget exhausted",
    now: Date.parse(acquired.lease.expiresAt) - 1000,
    baseDelayMs: 1000,
    maxDelayMs: 1000,
    random: () => 0.5
  });

  assert.equal(exhausted.scheduled, false);
  assert.equal(exhausted.deadLettered, true);
  assert.equal(exhausted.task.status, "failed");
  assert.equal(exhausted.task.recoveryState, "dead_letter");
  assert.equal(rows.get(1).lease_token, null);
  assert.equal(rows.get(1).next_attempt_at, null);
});

test("journal read failure prevents active retry scheduling", async () => {
  const { db, rows } = createDatabase();
  const acquired = await claim(db);
  const originalPrepare = db.prepare.bind(db);
  db.prepare = sql => {
    const statement = originalPrepare(sql);
    if (String(sql).includes("FROM agent_task_effects")) statement.all = async () => { throw new Error("journal unavailable"); };
    return statement;
  };
  await assert.rejects(() => scheduleAgentTaskRetryWithLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    errorMessage: "Transient failure", now: fixedNow + 1000
  }), /journal unavailable/);
  assert.equal(rows.get(1).status, "processing");
  assert.equal(rows.get(1).lease_token, tokenA);
});

test("checkpoint payloads and lease parameters are bounded", async () => {
  const { db } = createDatabase();
  const acquired = await claim(db);
  await assert.rejects(() => checkpointAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: acquired.lease.token, leaseGeneration: acquired.lease.generation,
    stageKey: "outline", stageVersion: "1",
    checkpoint: { text: "x".repeat(17000) }, now: fixedNow + 1000
  }), /maximum size/);
  await assert.rejects(() => claimAgentTaskWithLease({
    db, taskId: 1, agentId: "scriptwriter", now: fixedNow,
    leaseDurationMs: 100, tokenFactory: () => tokenA
  }), /between 1000 and 900000/);
});

console.log("Durable Task Lease Store tests passed.");
console.log("Atomic claim, heartbeat, checkpoint and fenced terminal transitions verified.");


test("expired lease is reclaimable only with an explicitly safe side-effect outcome", () => {
  const result = classifyExpiredTaskLease({
    status: "processing",
    leaseExpiresAt: "2026-12-20T00:00:00.000Z",
    now: "2026-12-20T00:01:00.000Z",
    sideEffectOutcome: "not_applied",
    attempts: 1,
    maxAttempts: 3
  });
  assert.deepEqual(result, {
    decision: "reclaim_ready",
    reclaimAllowed: true,
    reconciliationRequired: false
  });
});

test("expired lease with ambiguous or applied side effects requires reconciliation", () => {
  for (const sideEffectOutcome of ["unknown", "applied"]) {
    const result = classifyExpiredTaskLease({
      status: "processing",
      leaseExpiresAt: "2026-12-20T00:00:00.000Z",
      now: "2026-12-20T00:01:00.000Z",
      sideEffectOutcome,
      attempts: 1,
      maxAttempts: 3
    });
    assert.equal(result.decision, "awaiting_reconciliation");
    assert.equal(result.reclaimAllowed, false);
    assert.equal(result.reconciliationRequired, true);
  }
});

test("expired lease at retry limit is dead-lettered only when side effects are safe", () => {
  const safe = classifyExpiredTaskLease({
    status: "processing",
    leaseExpiresAt: "2026-12-20T00:00:00.000Z",
    now: "2026-12-20T00:01:00.000Z",
    sideEffectOutcome: "none",
    attempts: 3,
    maxAttempts: 3
  });
  assert.equal(safe.decision, "dead_letter");
  assert.equal(safe.reclaimAllowed, false);

  const ambiguous = classifyExpiredTaskLease({
    status: "processing",
    leaseExpiresAt: "2026-12-20T00:00:00.000Z",
    now: "2026-12-20T00:01:00.000Z",
    sideEffectOutcome: "unknown",
    attempts: 3,
    maxAttempts: 3
  });
  assert.equal(ambiguous.decision, "awaiting_reconciliation");
});

test("active leases are never classified for reclaim", () => {
  const result = classifyExpiredTaskLease({
    status: "processing",
    leaseExpiresAt: "2026-12-20T00:02:00.000Z",
    now: "2026-12-20T00:01:00.000Z",
    sideEffectOutcome: "none",
    attempts: 1,
    maxAttempts: 3
  });
  assert.deepEqual(result, {
    decision: "lease_active",
    reclaimAllowed: false
  });
});

test("expired lease classification fails closed without explicit outcome", () => {
  assert.throws(() => classifyExpiredTaskLease({
    status: "processing",
    leaseExpiresAt: "2026-12-20T00:00:00.000Z",
    now: "2026-12-20T00:01:00.000Z",
    attempts: 1,
    maxAttempts: 3
  }), /must be explicitly provided/);
});


test("expired safe lease is atomically fenced and scheduled for retry", async () => {
  const { db } = createDatabase({
    effects: [{ state: "not_applied" }],
    status: "processing",
    attempts: 1,
    recovery_state: "ready",
    lease_token: "old-lease-token-123456",
    lease_generation: 4,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z",
    random: () => 0.5
  });
  assert.equal(result.recovered, true);
  assert.equal(result.decision, "reclaim_ready");
  assert.equal(result.task.status, "queued");
  assert.equal(result.task.recoveryState, "retry_wait");
  assert.equal(result.task.leaseGeneration, 5);
  assert.equal(result.task.leaseExpiresAt, null);
});

test("expired ambiguous lease is fenced into reconciliation, never queued", async () => {
  const { db } = createDatabase({
    effects: [{ state: "unknown" }],
    status: "processing", attempts: 1,
    lease_token: "old-lease-token-123456", lease_generation: 7,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z",
  });
  assert.equal(result.recovered, true);
  assert.equal(result.decision, "awaiting_reconciliation");
  assert.equal(result.task.status, "failed");
  assert.equal(result.task.recoveryState, "awaiting_reconciliation");
  assert.equal(result.task.leaseGeneration, 8);
});

test("expired lease at retry limit is fenced into dead letter", async () => {
  const { db } = createDatabase({
    status: "processing", attempts: 4,
    lease_token: "old-lease-token-123456", lease_generation: 2,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z",
  });
  assert.equal(result.recovered, true);
  assert.equal(result.decision, "dead_letter");
  assert.equal(result.task.status, "failed");
  assert.equal(result.task.recoveryState, "dead_letter");
  assert.equal(result.task.leaseGeneration, 3);
});

test("expired lease recovery fails closed when the durable journal cannot be read", async () => {
  const { db } = createDatabase({
    status: "processing", attempts: 1,
    lease_token: "old-lease-token-123456", lease_generation: 2,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  const originalPrepare = db.prepare.bind(db);
  db.prepare = sql => {
    const statement = originalPrepare(sql);
    if (String(sql).includes("FROM agent_task_effects")) {
      statement.all = async () => { throw new Error("journal unavailable"); };
    }
    return statement;
  };
  await assert.rejects(() => recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z"
  }), /journal unavailable/);
});

test("active lease is not changed by expired lease recovery", async () => {
  const { db } = createDatabase({
    status: "processing", attempts: 1,
    lease_token: "current-lease-token-123456", lease_generation: 2,
    lease_expires_at: "2026-12-20T00:02:00.000Z"
  });
  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z",
  });
  assert.equal(result.recovered, false);
  assert.equal(result.reason, "lease_active");
  assert.equal(result.task.leaseGeneration, 2);
});


test("expired recovery loses safely to a concurrent heartbeat", async () => {
  const { db, rows } = createDatabase({
    status: "processing", attempts: 1,
    lease_token: "old-lease-token-123456", lease_generation: 4,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  db.beforeRun = normalized => {
    if (normalized.includes("SET status = ?, recovery_state = ?, next_attempt_at = ?")) {
      rows.get(1).lease_expires_at = "2026-12-20T00:05:00.000Z";
      rows.get(1).heartbeat_at = "2026-12-20T00:04:00.000Z";
    }
  };

  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z",
  });

  assert.equal(result.recovered, false);
  assert.equal(result.reason, "lease_changed_or_already_recovered");
  assert.equal(rows.get(1).status, "processing");
  assert.equal(rows.get(1).lease_generation, 4);
  assert.equal(rows.get(1).lease_token, "old-lease-token-123456");
  assert.equal(rows.get(1).lease_expires_at, "2026-12-20T00:05:00.000Z");
});

test("expired recovery loses safely when another owner changes lease identity", async () => {
  const { db, rows } = createDatabase({
    status: "processing", attempts: 1,
    lease_token: "old-lease-token-123456", lease_generation: 4,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  db.beforeRun = normalized => {
    if (normalized.includes("SET status = ?, recovery_state = ?, next_attempt_at = ?")) {
      rows.get(1).lease_token = tokenB;
      rows.get(1).lease_generation = 5;
      rows.get(1).lease_expires_at = "2026-12-20T00:05:00.000Z";
    }
  };

  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z",
  });

  assert.equal(result.recovered, false);
  assert.equal(result.reason, "lease_changed_or_already_recovered");
  assert.equal(rows.get(1).status, "processing");
  assert.equal(rows.get(1).lease_generation, 5);
  assert.equal(rows.get(1).lease_token, tokenB);
});

test("expired recovery preserves checkpoint for a later lease to resume", async () => {
  const { db, rows } = createDatabase();
  const first = await claim(db, tokenA);
  assert.equal(first.claimed, true);

  const checkpoint = {
    completedSections: ["hook", "outline"],
    nextSection: "draft",
    resumeContractVersion: "1"
  };
  const saved = await checkpointAgentTaskLease({
    db,
    taskId: 1,
    agentId: "scriptwriter",
    leaseToken: first.lease.token,
    leaseGeneration: first.lease.generation,
    stageKey: "script-draft",
    stageVersion: "1",
    checkpoint,
    now: fixedNow + 1000
  });
  assert.equal(saved.checkpointed, true);

  const recoveredAt = fixedNow + 60001;
  const recovered = await recoverExpiredAgentTaskLease({
    db,
    taskId: 1,
    agentId: "scriptwriter",
    now: recoveredAt,
    random: () => 0
  });
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.retryScheduled, true);
  assert.deepEqual(recovered.task.checkpoint, checkpoint);
  assert.equal(recovered.task.stageKey, "script-draft");
  assert.equal(recovered.task.leaseGeneration, 2);

  const resumed = await claim(db, tokenB, recoveredAt + 1);
  assert.equal(resumed.claimed, true);
  assert.equal(resumed.lease.generation, 3);
  assert.deepEqual(resumed.task.checkpoint, checkpoint);
  assert.equal(resumed.task.stageKey, "script-draft");
  assert.equal(resumed.task.status, "processing");
  assert.equal(rows.get(1).attempts, 2);
});

test("recovered lease fences every stale worker mutation", async () => {
  const { db, rows } = createDatabase({
    status: "processing", attempts: 1,
    lease_token: "old-lease-token-123456", lease_generation: 4,
    lease_expires_at: "2026-12-20T00:00:00.000Z",
    checkpoint_json: '{"completedSections":["outline"]}',
    stage_key: "story-draft",
    stage_version: "1"
  });
  const recovered = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z",
  });
  assert.equal(recovered.recovered, true);
  assert.equal(rows.get(1).status, "queued");
  assert.equal(rows.get(1).lease_token, null);
  assert.equal(rows.get(1).lease_generation, 5);

  const staleIdentity = {
    db, taskId: 1, agentId: "scriptwriter",
    leaseToken: "old-lease-token-123456", leaseGeneration: 4
  };
  const heartbeat = await heartbeatAgentTaskLease({
    ...staleIdentity, now: Date.parse("2026-12-20T00:02:00.000Z")
  });
  assert.equal(heartbeat.renewed, false);

  const checkpoint = await checkpointAgentTaskLease({
    ...staleIdentity,
    stageKey: "story-draft", stageVersion: "1",
    checkpoint: { completedSections: ["tampered"] },
    now: "2026-12-20T00:02:00.000Z"
  });
  assert.equal(checkpoint.checkpointed, false);

  await assert.rejects(() => completeAgentTaskWithLease({
    ...staleIdentity, outputData: { result: "stale" },
    now: "2026-12-20T00:02:00.000Z"
  }), /lease is stale/);
  await assert.rejects(() => failAgentTaskWithLease({
    ...staleIdentity, errorMessage: "stale failure",
    now: "2026-12-20T00:02:00.000Z"
  }), /lease is stale/);

  assert.equal(rows.get(1).status, "queued");
  assert.equal(rows.get(1).recovery_state, "retry_wait");
  assert.equal(rows.get(1).lease_generation, 5);
  assert.equal(rows.get(1).checkpoint_json, '{"completedSections":["outline"]}');
});


test("expired recovery derives prepared effects as not-started and ignores caller outcome", async () => {
  const { db } = createDatabase({
    effects: [{ state: "prepared" }],
    status: "processing", attempts: 1,
    lease_token: "old-lease-token-123456", lease_generation: 3,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter",
    now: "2026-12-20T00:01:00.000Z", sideEffectOutcome: "unknown", random: () => 0.5
  });
  assert.equal(result.recovered, true);
  assert.equal(result.sideEffectOutcome, "not_started");
  assert.equal(result.effectCount, 1);
  assert.equal(result.unresolvedEffectCount, 0);
  assert.equal(result.decision, "reclaim_ready");
});

test("expired recovery treats any dispatched unknown effect as reconciliation-required", async () => {
  const { db } = createDatabase({
    effects: [{ state: "applied" }, { state: "unknown" }],
    status: "processing", attempts: 1,
    lease_token: "old-lease-token-123456", lease_generation: 3,
    lease_expires_at: "2026-12-20T00:00:00.000Z"
  });
  const result = await recoverExpiredAgentTaskLease({
    db, taskId: 1, agentId: "scriptwriter", now: "2026-12-20T00:01:00.000Z"
  });
  assert.equal(result.recovered, true);
  assert.equal(result.sideEffectOutcome, "unknown");
  assert.equal(result.unresolvedEffectCount, 1);
  assert.equal(result.decision, "awaiting_reconciliation");
});


test("per-agent concurrent lease capacity blocks claims while an active lease exists", async () => {
  const { db, rows } = createDatabase({
    otherTasks: [{
      id: 2,
      agent_role: "scriptwriter",
      status: "processing",
      lease_expires_at: new Date(fixedNow + 30000).toISOString()
    }]
  });
  const result = await claim(db);
  assert.equal(result.claimed, false);
  assert.equal(rows.get(1).status, "queued");
  assert.equal(rows.get(1).lease_token, null);
});

test("expired leases do not consume per-agent concurrent capacity", async () => {
  const { db, rows } = createDatabase({
    otherTasks: [{
      id: 2,
      agent_role: "scriptwriter",
      status: "processing",
      lease_expires_at: new Date(fixedNow - 1).toISOString()
    }]
  });
  const result = await claim(db);
  assert.equal(result.claimed, true);
  assert.equal(rows.get(1).status, "processing");
});

test("leases owned by another agent do not consume this agent capacity", async () => {
  const { db } = createDatabase({
    otherTasks: [{
      id: 2,
      agent_role: "creative_director",
      status: "processing",
      lease_expires_at: new Date(fixedNow + 30000).toISOString()
    }]
  });
  const result = await claim(db);
  assert.equal(result.claimed, true);
});
