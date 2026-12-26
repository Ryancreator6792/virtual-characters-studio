import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspectDurableTaskRecovery } from "../src/agents/agent-task-recovery-inspection.js";

const now = "2026-12-22T14:00:00.000Z";
const taskId = 9;
const auditId = "a".repeat(32);
const baseTask = {
  id: taskId, agent_role: "system_observer", task_type: "system_health_check", status: "failed",
  recovery_state: "awaiting_reconciliation", attempts: 1, next_attempt_at: null,
  lease_generation: 2, lease_expires_at: null, lease_token: null, has_lease_token: 0,
  recovery_transition_id: auditId, stage_key: null, stage_version: null, checkpoint_json: null,
  created_at: "2026-12-22T13:00:00.000Z", updated_at: "2026-12-22T13:02:00.000Z"
};
const effect = {
  id: 3, task_id: taskId, operation_key: "provider:synthetic:9",
  operation_type: "provider.request", request_fingerprint: "f".repeat(64),
  attempt_generation: 2, last_lease_generation: 2, state: "unknown",
  created_at: "2026-12-22T13:00:00.000Z", updated_at: "2026-12-22T13:02:00.000Z",
  resolved_at: "2026-12-22T13:02:00.000Z"
};
const events = [
  { event_id: "1".repeat(32), effect_id: 3, task_id: taskId, event_type: "effect.prepared",
    from_state: null, to_state: "prepared", attempt_generation: 2, created_at: effect.created_at },
  { event_id: "2".repeat(32), effect_id: 3, task_id: taskId, event_type: "effect.dispatching",
    from_state: "prepared", to_state: "dispatching", attempt_generation: 2, created_at: "2026-12-22T13:01:00.000Z" },
  { event_id: "3".repeat(32), effect_id: 3, task_id: taskId, event_type: "effect.unknown",
    from_state: "dispatching", to_state: "unknown", attempt_generation: 2, created_at: effect.updated_at }
];
const audit = { event_id: auditId, task_id: taskId, agent_id: "system_observer",
  stage: "recover", decision: "awaiting_reconciliation", reason_code: "reconciliation_required",
  observed_at: effect.updated_at, created_at: effect.updated_at };

function harness(overrides = {}) {
  const data = {
    task: { ...baseTask }, effects: [{ ...effect }], events: events.map(x => ({ ...x })),
    audits: [{ ...audit }], lease: null, approvals: [], commits: [],
    ...overrides
  };
  const calls = [];
  const db = {
    prepare(sql) {
      const normalized = sql.replace(/\s+/g, " ").trim();
      calls.push(normalized);
      assert.match(normalized, /^SELECT\b/i, "inspection must issue SELECT statements only");
      return {
        bind(...values) {
          return {
            async first() {
              if (normalized.includes("FROM agent_tasks")) return data.task;
              if (normalized.includes("FROM agent_task_reconciliation_leases")) return data.lease;
              return null;
            },
            async all() {
              if (normalized.includes("FROM ai_budget_reservations")) { if (data.budgetQueryFails) throw new Error("budget table unavailable"); return { results: data.budgetReservations }; }
              if (normalized.includes("FROM agent_task_effects") && normalized.includes("SELECT id,task_id")) return { results: data.effects };
              if (normalized.includes("FROM agent_task_effects")) return { results: data.effects.map(({id,operation_key,state,operation_type,attempt_generation,last_lease_generation,created_at,updated_at,resolved_at}) => ({id,operation_key,state,operation_type,attempt_generation,last_lease_generation,created_at,updated_at,resolved_at})) };
              if (normalized.includes("FROM agent_task_recovery_audit")) return { results: data.audits };
              if (normalized.includes("FROM agent_task_effect_events")) return { results: data.events };
              if (normalized.includes("FROM owner_reconciliation_approvals")) return { results: data.approvals };
              if (normalized.includes("FROM owner_reconciliation_resolution_commits")) return { results: data.commits };
              return { results: [] };
            }
          };
        }
      };
    }
  };
  return { db, calls, data };
}

test("reports an unknown effect requiring owner review and never exposes lease credentials", async () => {
  const h = harness({ lease: { actor_id: "owner", generation: 4,
    expires_at: "2026-12-22T14:05:00.000Z", updated_at: now,
    lease_token: "secret-should-never-be-selected" } });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.evidence.verified, true, JSON.stringify(result.evidence.issues));
  assert.equal(result.classification, "reconciliation_lease_active");
  assert.equal(result.safeToResume, false);
  assert.equal(result.executionInvoked, false);
  assert.equal(result.evidence.verified, true);
  assert.equal(result.evidence.unknownEffectCount, 1);
  assert.deepEqual(result.evidence.effects.map(item => ({ effectId: item.effectId, state: item.state })), [
    { effectId: 3, state: "unknown" }
  ]);
  assert.equal(result.task.leaseGeneration, baseTask.lease_generation);
  assert.equal(result.task.recoveryTransitionId, auditId);
  assert.equal(result.reconciliationLease.active, true);
  assert.equal(JSON.stringify(result).includes("secret-should-never-be-selected"), false);
  assert.equal(h.calls.every(sql => /^SELECT\b/i.test(sql)), true);
  assert.equal(h.calls.some(sql => /,\s*lease_token\s*,/i.test(sql)), false);
});

test("expired or absent reconciliation lease leaves the task awaiting owner review", async () => {
  const h = harness({ lease: { actor_id: "owner", generation: 3,
    expires_at: "2026-12-22T13:59:00.000Z", updated_at: "2026-12-22T13:50:00.000Z" } });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.classification, "owner_reconciliation_review_required");
  assert.equal(result.reconciliationLease.active, false);
});

test("invalid evidence fails closed even when an approval is pending", async () => {
  const brokenAudit = { ...audit, decision: "reclaim_ready" };
  const h = harness({ audits: [brokenAudit], approvals: [{
    approval_id: "approval-1", resolution: "applied",
    expires_at: "2026-12-22T14:10:00.000Z", consumed_at: null, revoked_at: null
  }] });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.classification, "evidence_invalid_manual_review_required");
  assert.equal(result.safeToResume, false);
  assert.equal(result.approvals.pendingCount, 1);
  assert.equal(result.evidence.verified, false);
});

test("a durable resolution receipt is reported as committed but never resumed", async () => {
  const h = harness({ task: { ...baseTask, status: "failed", recovery_state: "awaiting_reconciliation" },
    commits: [{ effect_id: 3, resolution: "applied", lease_generation: 4, committed_at: now }] });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.classification, "reconciliation_committed_task_not_resumed");
  assert.equal(result.commits.count, 1);
  assert.deepEqual(result.commits.outcomes[0], {
    effectId: 3, resolution: "applied", leaseGeneration: 4, committedAt: now
  });
  assert.equal(result.safeToResume, false);
  assert.equal(result.executionInvoked, false);
});

test("missing task returns a stable read-only not-found report", async () => {
  const h = harness({ task: null });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.classification, "task_not_found");
  assert.equal(result.safeToResume, false);
  assert.equal(result.sections.task.records, 0);
});

test("rejects invalid task identifiers and timestamps before querying", async () => {
  const h = harness();
  await assert.rejects(inspectDurableTaskRecovery({ db: h.db, taskId: 0, now }), /positive integer/);
  await assert.rejects(inspectDurableTaskRecovery({ db: h.db, taskId, now: "invalid" }), /valid timestamp/);
  assert.equal(h.calls.length, 0);
});

console.log("Durable recovery inspection tests passed.");


test("reports checkpoint identity and digest without returning checkpoint contents", async () => {
  const secretBody = JSON.stringify({ internalCursor: "must-not-be-exposed" });
  const h = harness({
    task: {
      ...baseTask,
      stage_key: "observer-snapshot",
      stage_version: "1",
      checkpoint_json: secretBody
    }
  });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.task.checkpoint.present, true);
  assert.equal(result.task.checkpoint.valid, true);
  assert.equal(result.task.checkpoint.stageKey, "observer-snapshot");
  assert.equal(result.task.checkpoint.stageVersion, "1");
  assert.match(result.task.checkpoint.digest, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(result).includes("must-not-be-exposed"), false);
  assert.equal(result.task.lease.hasToken, false);
});

test("marks malformed checkpoint metadata invalid without exposing its body", async () => {
  const h = harness({
    task: {
      ...baseTask,
      stage_key: null,
      stage_version: "1",
      checkpoint_json: "{invalid"
    }
  });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.task.checkpoint.present, true);
  assert.equal(result.task.checkpoint.valid, false);
  assert.equal(result.task.checkpoint.digest, null);
});

test("reports deterministic effect-linked budget reservations without exposing request keys", async () => {
  const digest = createHash("sha256").update(effect.operation_key).digest("hex");
  const requestKey = "effect:v1:" + taskId + ":" + digest;
  const h = harness({ budgetReservations: [
    { id: 11, budget_id: 2, request_key: requestKey, reserved_amount_usd: 0.05, actual_cost_usd: null, status: "reserved", created_at: now, updated_at: now },
    { id: 12, budget_id: 3, request_key: requestKey, reserved_amount_usd: 0.05, actual_cost_usd: 0.03, status: "completed", created_at: now, updated_at: now },
    { id: 13, budget_id: 4, request_key: "legacy-task-request", reserved_amount_usd: 0.02, actual_cost_usd: null, status: "reserved", created_at: now, updated_at: now }
  ] });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.budgetReservations.status, "available");
  assert.equal(result.budgetReservations.count, 3);
  assert.equal(result.budgetReservations.matchedCount, 2);
  assert.equal(result.budgetReservations.unmatchedCount, 1);
  assert.equal(result.budgetReservations.reservedCount, 2);
  assert.equal(result.budgetReservations.completedCount, 1);
  assert.deepEqual(result.budgetReservations.byEffect[0].reservations.map(item => item.status), ["reserved", "completed"]);
  assert.equal(result.budgetReservations.unmatched[0].reservationId, 13);
  assert.equal(JSON.stringify(result).includes(requestKey), false);
  assert.equal(JSON.stringify(result).includes("legacy-task-request"), false);
  assert.equal(result.sections.budgetReservations.status, "available");
  assert.equal(h.calls.every(sql => sql.startsWith("SELECT")), true);
});

test("reports budget reservation inspection as unavailable without failing the recovery report", async () => {
  const h = harness({ budgetQueryFails: true });
  const result = await inspectDurableTaskRecovery({ db: h.db, taskId, now });
  assert.equal(result.evidence.verified, true);
  assert.equal(result.budgetReservations.status, "unavailable");
  assert.equal(result.budgetReservations.count, 0);
  assert.equal(result.sections.budgetReservations.status, "unavailable");
  assert.equal(result.safeToResume, false);
});
