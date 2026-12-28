import test from "node:test";
import assert from "node:assert/strict";
import { getOwnerReconciliationQueue } from "../src/agents/owner-reconciliation-queue-read-model.js";

const NOW = "2026-12-27T18:30:00.000Z";
const ROW = {
  task_id: 12,
  agent_role: "technology_operator",
  task_status: "failed",
  recovery_state: "awaiting_reconciliation",
  effect_id: 4,
  operation_type: "image_generation",
  effect_state: "unknown",
  error_class: "provider_timeout",
  effect_created_at: "2026-12-27T18:00:00.000Z",
  effect_updated_at: "2026-12-27T18:05:00.000Z"
};

function database(rows, failure = false) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      calls.push(sql);
      return {
        bind(...values) {
          calls.push(values);
          return {
            async all() {
              if (failure) throw new Error("database unavailable");
              return { results: rows };
            }
          };
        }
      };
    },
    async batch() {
      throw new Error("read model must never batch writes");
    }
  };
}

test("returns a bounded, privacy-minimized reconciliation queue with provenance", async () => {
  const db = database([ROW, { ...ROW, task_id: 13, effect_id: 5 }]);
  const result = await getOwnerReconciliationQueue({ db, limit: 1, now: NOW });
  assert.equal(result.observedAt, NOW);
  assert.deepEqual(result.source, ["agent_tasks", "agent_task_effects"]);
  assert.equal(result.readOnly, true);
  assert.equal(result.totalReturned, 1);
  assert.equal(result.hasMore, true);
  assert.deepEqual(result.items[0], {
    taskId: 12,
    agentRole: "technology_operator",
    taskStatus: "failed",
    recoveryState: "awaiting_reconciliation",
    effectId: 4,
    operationType: "image_generation",
    effectState: "unknown",
    errorClass: "provider_timeout",
    createdAt: ROW.effect_created_at,
    updatedAt: ROW.effect_updated_at
  });
  assert.equal(db.calls.some(value => typeof value === "string" && !value.trim().startsWith("SELECT")), false);
  assert.deepEqual(db.calls.at(-1), [2]);
  assert.equal(JSON.stringify(result).includes("operationKey"), false);
  assert.equal(JSON.stringify(result).includes("requestFingerprint"), false);
  assert.equal(JSON.stringify(result).includes("leaseToken"), false);
});

test("accepts canonical UTC timestamps with and without fractional seconds", async () => {
  const row = { ...ROW, effect_created_at: "2026-12-27T18:00:00Z", effect_updated_at: "2026-12-27T18:05:00Z" };
  const result = await getOwnerReconciliationQueue({ db: database([row]), now: NOW });
  assert.equal(result.items[0].createdAt, row.effect_created_at);
  const fractional = { ...ROW, effect_created_at: "2026-12-27T18:00:00.125Z" };
  const fractionalResult = await getOwnerReconciliationQueue({ db: database([fractional]), now: NOW });
  assert.equal(fractionalResult.items[0].createdAt, fractional.effect_created_at);
});

test("rejects non-canonical and impossible UTC timestamps", async () => {
  for (const timestamp of [
    "not-a-date",
    "2026-12-27 18:00:00Z",
    "2026-12-27T18:00:00+00:00",
    "2026-12-27T18:00:00.1Z",
    "2026-02-30T18:00:00.000Z",
    ""
  ]) {
    await assert.rejects(() => getOwnerReconciliationQueue({
      db: database([{ ...ROW, effect_updated_at: timestamp }]),
      now: NOW
    }), /invalid data/);
  }
});

test("rejects padded identity and operation metadata", async () => {
  for (const patch of [
    { agent_role: " technology_operator" },
    { agent_role: "technology_operator " },
    { operation_type: " image_generation" },
    { operation_type: "image_generation " },
    { error_class: " provider_timeout" }
  ]) {
    await assert.rejects(() => getOwnerReconciliationQueue({
      db: database([{ ...ROW, ...patch }]),
      now: NOW
    }), /invalid data/);
  }
});

test("returns an empty queue without inventing candidates", async () => {
  const result = await getOwnerReconciliationQueue({ db: database([]), now: NOW });
  assert.deepEqual(result.items, []);
  assert.equal(result.hasMore, false);
  assert.equal(result.totalReturned, 0);
});

test("rejects invalid limits, timestamps, and malformed database rows", async () => {
  for (const limit of [0, 51, 1.5, "10"]) {
    await assert.rejects(() => getOwnerReconciliationQueue({ db: database([]), limit, now: NOW }));
  }
  await assert.rejects(() => getOwnerReconciliationQueue({ db: database([]), now: "invalid" }));
  await assert.rejects(() => getOwnerReconciliationQueue({ db: database([]), now: "2026-12-27 18:30:00Z" }));
  await assert.rejects(() => getOwnerReconciliationQueue({ db: database([{ ...ROW, effect_state: "applied" }]), now: NOW }));
  await assert.rejects(() => getOwnerReconciliationQueue({ db: database([{ ...ROW, task_status: "processing" }]), now: NOW }));
});

test("fails closed when reconciliation storage is unavailable", async () => {
  await assert.rejects(() => getOwnerReconciliationQueue({ db: database([], true), now: NOW }));
});
