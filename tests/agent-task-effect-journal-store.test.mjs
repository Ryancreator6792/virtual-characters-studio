import test from "node:test";
import assert from "node:assert/strict";

import {
  prepareAgentTaskEffect,
  transitionAgentTaskEffect,
  getAgentTaskEffect,
  listAgentTaskEffects
} from "../src/agents/agent-task-effect-journal-store.js";

const fingerprintA = "a".repeat(64);
const fingerprintB = "b".repeat(64);
const leaseToken = "lease-token-worker-a-0000000001";
const leaseTokenB = "lease-token-worker-b-0000000002";

function createDatabase() {
  const effects = new Map();
  const tasks = new Map([[7, {
    id: 7, status: "processing", lease_token: leaseToken,
    lease_generation: 3, lease_expires_at: "2026-12-21T17:00:00.000Z"
  }]]);
  let nextId = 1;
  const db = {
    prepare(sql) {
      let values = [];
      const normalized = sql.replace(/\s+/g, " ").trim();
      return {
        bind(...args) { values = args; return this; },
        async run() {
          if (normalized.startsWith("INSERT INTO agent_task_effects")) {
            const [taskId, key, type, fingerprint, provider, generation, lastLeaseGeneration,
              correlation, createdAt, updatedAt, guardedTaskId, token, guardedGeneration, now] = values;
            const task = tasks.get(guardedTaskId);
            if (!task || task.id !== taskId || task.status !== "processing" ||
              task.lease_token !== token || task.lease_generation !== guardedGeneration ||
              !(task.lease_expires_at > now)) return { meta: { changes: 0 } };
            const existing = [...effects.values()].find(row => row.task_id === taskId && row.operation_key === key);
            if (existing) return { meta: { changes: 0 } };
            effects.set(nextId, {
              id: nextId, task_id: taskId, operation_key: key, operation_type: type,
              request_fingerprint: fingerprint, provider, provider_operation_id: null,
              attempt_generation: generation, last_lease_generation: lastLeaseGeneration,
              state: "prepared", correlation_id: correlation,
              error_class: null, created_at: createdAt, updated_at: updatedAt, resolved_at: null
            });
            nextId += 1;
            return { meta: { changes: 1 } };
          }
          if (normalized.startsWith("UPDATE agent_task_effects")) {
            const [nextState, providerId, errorClass, updatedAt, resolvedAt, newLeaseGeneration,
              effectId, taskId, expectedState, preparedGeneration, priorLeaseGeneration,
              token, taskGeneration, now] = values;
            const row = effects.get(effectId);
            const task = tasks.get(taskId);
            if (!row || row.task_id !== taskId || row.state !== expectedState ||
              row.attempt_generation > preparedGeneration ||
              row.last_lease_generation > priorLeaseGeneration || !task ||
              task.status !== "processing" || task.lease_token !== token ||
              task.lease_generation !== taskGeneration || !(task.lease_expires_at > now)) {
              return { meta: { changes: 0 } };
            }
            const allowed = (row.state === "prepared" && ["dispatching", "not_applied"].includes(nextState)) ||
              (row.state === "dispatching" && ["applied", "not_applied", "unknown"].includes(nextState)) ||
              (row.state === "unknown" && ["reconciled_applied", "reconciled_not_applied"].includes(nextState));
            if (!allowed) throw new Error("Invalid agent task effect state transition");
            Object.assign(row, { state: nextState, provider_operation_id: providerId ?? row.provider_operation_id,
              error_class: errorClass, updated_at: updatedAt, resolved_at: resolvedAt,
              last_lease_generation: newLeaseGeneration });
            return { meta: { changes: 1 } };
          }
          throw new Error("Unexpected SQL: " + normalized);
        },
        async first() {
          if (normalized.includes("WHERE task_id = ? AND operation_key = ?")) {
            const [taskId, key] = values;
            return [...effects.values()].find(row => row.task_id === taskId && row.operation_key === key) ?? null;
          }
          if (normalized.includes("WHERE id = ? AND task_id = ?")) {
            const [id, taskId] = values;
            const row = effects.get(id);
            return row?.task_id === taskId ? row : null;
          }
          throw new Error("Unexpected SELECT: " + normalized);
        },
        async all() {
          const [taskId] = values;
          return { results: [...effects.values()].filter(row => row.task_id === taskId).sort((a,b) => a.id-b.id) };
        }
      };
    }
  };
  return { db, effects, tasks };
}

const now = "2026-12-21T16:00:00.000Z";

test("prepares one durable logical effect and returns it on duplicate request", async () => {
  const { db, effects } = createDatabase();
  const args = { db, taskId: 7, operationKey: "story:chapter-1:image", operationType: "image.generate",
    requestFingerprint: fingerprintA, attemptGeneration: 3, leaseToken, provider: "cloudflare_flux",
    correlationId: "corr-123", now };
  const first = await prepareAgentTaskEffect(args);
  const second = await prepareAgentTaskEffect(args);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(first.effect.id, second.effect.id);
  assert.equal(first.effect.state, "prepared");
  assert.equal(effects.size, 1);
});

test("rejects a reused operation key with a conflicting fingerprint or type", async () => {
  const { db, effects } = createDatabase();
  const base = { db, taskId: 7, operationKey: "stable-key", operationType: "image.generate",
    requestFingerprint: fingerprintA, attemptGeneration: 3, leaseToken, now };
  await prepareAgentTaskEffect(base);
  await assert.rejects(() => prepareAgentTaskEffect({ ...base, requestFingerprint: fingerprintB }),
    /identity conflict/);
  await assert.rejects(() => prepareAgentTaskEffect({ ...base, operationType: "publish.post" }),
    /identity conflict/);
  assert.equal(effects.size, 1);
});

test("concurrent duplicate prepares converge on one durable logical effect", async () => {
  const { db, effects } = createDatabase();
  const args = {
    db, taskId: 7, operationKey: "concurrent:chapter-1:image",
    operationType: "image.generate", requestFingerprint: fingerprintA,
    attemptGeneration: 3, leaseToken, provider: "cloudflare_flux", now
  };

  const results = await Promise.all([
    prepareAgentTaskEffect(args),
    prepareAgentTaskEffect(args),
    prepareAgentTaskEffect(args),
    prepareAgentTaskEffect(args)
  ]);

  assert.equal(effects.size, 1);
  assert.equal(results.filter(result => result.created).length, 1);
  assert.equal(new Set(results.map(result => result.effect.id)).size, 1);
  assert.ok(results.every(result => result.effect.state === "prepared"));
});

test("concurrent conflicting prepares never create two meanings for one operation key", async () => {
  const { db, effects } = createDatabase();
  const base = {
    db, taskId: 7, operationKey: "concurrent:conflict",
    operationType: "image.generate", attemptGeneration: 3, leaseToken, now
  };

  const results = await Promise.allSettled([
    prepareAgentTaskEffect({ ...base, requestFingerprint: fingerprintA }),
    prepareAgentTaskEffect({ ...base, requestFingerprint: fingerprintB })
  ]);

  assert.equal(effects.size, 1);
  assert.equal(results.filter(result => result.status === "fulfilled").length, 1);
  assert.equal(results.filter(result => result.status === "rejected").length, 1);
  assert.match(results.find(result => result.status === "rejected").reason.message,
    /identity conflict/);
});

test("dispatch and applied transitions require the current live fenced lease", async () => {
  const { db, tasks } = createDatabase();
  const prepared = await prepareAgentTaskEffect({ db, taskId: 7, operationKey: "op-1",
    operationType: "provider.request", requestFingerprint: fingerprintA,
    attemptGeneration: 3, leaseToken, now });
  const dispatch = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "prepared", nextState: "dispatching", now });
  assert.equal(dispatch.transitioned, true);
  const applied = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "dispatching", nextState: "applied",
    providerOperationId: "provider-op-9", now: "2026-12-21T16:00:01.000Z" });
  assert.equal(applied.transitioned, true);
  assert.equal(applied.effect.state, "applied");

  tasks.get(7).lease_generation = 4;
  const stale = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "applied", nextState: "unknown", now });
  assert.equal(stale.transitioned, false);
});

test("unknown outcome can only be resolved through reconciliation states", async () => {
  const { db } = createDatabase();
  const prepared = await prepareAgentTaskEffect({ db, taskId: 7, operationKey: "op-2",
    operationType: "provider.request", requestFingerprint: fingerprintA,
    attemptGeneration: 3, leaseToken, now });
  await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "prepared", nextState: "dispatching", now });
  const unknown = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "dispatching", nextState: "unknown", now });
  assert.equal(unknown.effect.state, "unknown");
  const invalid = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "unknown", nextState: "dispatching", now });
  assert.equal(invalid.transitioned, false);
  const resolved = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "unknown", nextState: "reconciled_not_applied", now });
  assert.equal(resolved.transitioned, true);
});

test("lists and reads effects without exposing secret or raw response fields", async () => {
  const { db } = createDatabase();
  await prepareAgentTaskEffect({ db, taskId: 7, operationKey: "op-3",
    operationType: "provider.request", requestFingerprint: fingerprintA,
    attemptGeneration: 3, leaseToken, now });
  const row = await getAgentTaskEffect({ db, taskId: 7, operationKey: "op-3" });
  const list = await listAgentTaskEffects({ db, taskId: 7 });
  assert.equal(row.operationKey, "op-3");
  assert.equal(list.length, 1);
  assert.equal("responseBody" in row, false);
  assert.equal("apiKey" in row, false);
});

test("does not prepare an effect under a stale or expired lease", async () => {
  const { db, tasks, effects } = createDatabase();
  tasks.get(7).lease_generation = 4;
  await assert.rejects(() => prepareAgentTaskEffect({
    db, taskId: 7, operationKey: "stale-op", operationType: "provider.request",
    requestFingerprint: fingerprintA, attemptGeneration: 3, leaseToken, now
  }), /did not produce a durable record/);
  assert.equal(effects.size, 0);
});

test("rejects malformed inputs before writing", async () => {
  const { db, effects } = createDatabase();
  await assert.rejects(() => prepareAgentTaskEffect({ db, taskId: 7, operationKey: "op",
    operationType: "image.generate", requestFingerprint: "not-a-hash",
    attemptGeneration: 3, leaseToken, now }), /SHA-256/);
  await assert.rejects(() => prepareAgentTaskEffect({ db, taskId: 0, operationKey: "op",
    operationType: "image.generate", requestFingerprint: fingerprintA,
    attemptGeneration: 3, leaseToken, now }), /positive integer/);
  assert.equal(effects.size, 0);
});


test("a newer fenced lease adopts a prepared effect without changing its original generation", async () => {
  const { db, tasks, effects } = createDatabase();
  const prepared = await prepareAgentTaskEffect({ db, taskId: 7, operationKey: "adopt-prepared",
    operationType: "provider.request", requestFingerprint: fingerprintA,
    attemptGeneration: 3, leaseToken, now });
  tasks.get(7).lease_token = leaseTokenB;
  tasks.get(7).lease_generation = 4;

  const adopted = await prepareAgentTaskEffect({ db, taskId: 7, operationKey: "adopt-prepared",
    operationType: "provider.request", requestFingerprint: fingerprintA,
    attemptGeneration: 4, leaseToken: leaseTokenB, now: "2026-12-21T16:01:00.000Z" });
  assert.equal(adopted.created, false);
  assert.equal(adopted.effect.id, prepared.effect.id);
  assert.equal(adopted.effect.attemptGeneration, 3);
  assert.equal(adopted.effect.lastLeaseGeneration, 3);

  const dispatch = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken: leaseTokenB, leaseGeneration: 4, expectedState: "prepared",
    nextState: "dispatching", now: "2026-12-21T16:01:01.000Z" });
  assert.equal(dispatch.transitioned, true);
  assert.equal(dispatch.effect.attemptGeneration, 3);
  assert.equal(dispatch.effect.lastLeaseGeneration, 4);

  const stale = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "dispatching",
    nextState: "applied", now: "2026-12-21T16:01:02.000Z" });
  assert.equal(stale.transitioned, false);
  assert.equal(effects.get(prepared.effect.id).state, "dispatching");
});

test("a newer fenced lease can reconcile an unknown effect but cannot redispatch it", async () => {
  const { db, tasks } = createDatabase();
  const prepared = await prepareAgentTaskEffect({ db, taskId: 7, operationKey: "adopt-unknown",
    operationType: "provider.request", requestFingerprint: fingerprintA,
    attemptGeneration: 3, leaseToken, now });
  await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "prepared", nextState: "dispatching", now });
  await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken, leaseGeneration: 3, expectedState: "dispatching", nextState: "unknown", now });

  tasks.get(7).lease_token = leaseTokenB;
  tasks.get(7).lease_generation = 4;
  const reconciled = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken: leaseTokenB, leaseGeneration: 4, expectedState: "unknown",
    nextState: "reconciled_not_applied", now: "2026-12-21T16:01:00.000Z" });
  assert.equal(reconciled.transitioned, true);
  assert.equal(reconciled.effect.state, "reconciled_not_applied");
  assert.equal(reconciled.effect.attemptGeneration, 3);
  assert.equal(reconciled.effect.lastLeaseGeneration, 4);

  const redispatch = await transitionAgentTaskEffect({ db, taskId: 7, effectId: prepared.effect.id,
    leaseToken: leaseTokenB, leaseGeneration: 4, expectedState: "reconciled_not_applied",
    nextState: "dispatching", now });
  assert.equal(redispatch.transitioned, false);
});
