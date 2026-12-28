import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { inspectOwnerReconciliationPreflight as inspect } from "../src/agents/owner-reconciliation-preflight.js";

const now = "2026-12-26T16:00:00.000Z";
const task = { id: 42, agent_role: "system_observer", status: "failed",
  recovery_state: "awaiting_reconciliation", recovery_transition_id: "d".repeat(32),
  lease_generation: 0, lease_expires_at: null, next_attempt_at: null };
const effect = { id: 7, task_id: 42, operation_key: "op-42", operation_type: "provider.request",
  request_fingerprint: "f".repeat(64), attempt_generation: 1, last_lease_generation: 1,
  state: "unknown", created_at: "2026-12-26T15:00:00.000Z",
  updated_at: "2026-12-26T15:01:00.000Z", resolved_at: "2026-12-26T15:01:00.000Z" };
const events = [
  { event_id: "a".repeat(32), effect_id: 7, task_id: 42, event_type: "effect.prepared",
    from_state: null, to_state: "prepared", attempt_generation: 1, created_at: effect.created_at },
  { event_id: "b".repeat(32), effect_id: 7, task_id: 42, event_type: "effect.dispatching",
    from_state: "prepared", to_state: "dispatching", attempt_generation: 1, created_at: "2026-12-26T15:00:30.000Z" },
  { event_id: "c".repeat(32), effect_id: 7, task_id: 42, event_type: "effect.unknown",
    from_state: "dispatching", to_state: "unknown", attempt_generation: 1, created_at: effect.updated_at }
];
const audit = { event_id: task.recovery_transition_id, task_id: 42, agent_id: "system_observer",
  stage: "recover", decision: "awaiting_reconciliation", reason_code: "reconciliation_required",
  observed_at: effect.updated_at, created_at: effect.updated_at };
const effectSnapshot = { id: 7, taskId: 42, operationKey: effect.operation_key,
  operationType: effect.operation_type, requestFingerprint: effect.request_fingerprint, correlationId: null,
  attemptGeneration: 1, lastLeaseGeneration: 1, state: "unknown",
  createdAt: effect.created_at, updatedAt: effect.updated_at, resolvedAt: effect.resolved_at,
  events: events.map(event => ({ eventId: event.event_id, effectId: event.effect_id,
    taskId: event.task_id, eventType: event.event_type, fromState: event.from_state,
    toState: event.to_state, correlationId: null, attemptGeneration: event.attempt_generation, createdAt: event.created_at })) };
const auditSnapshot = { eventId: audit.event_id, taskId: audit.task_id, agentId: audit.agent_id,
  stage: audit.stage, decision: audit.decision, reasonCode: audit.reason_code,
  observedAt: audit.observed_at, createdAt: audit.created_at };
const taskSnapshot = { id: 42, agentRole: "system_observer", status: "failed",
  recoveryState: "awaiting_reconciliation", recoveryTransitionId: "d".repeat(32),
  leaseGeneration: 0, leaseExpiresAt: null, nextAttemptAt: null };
const fingerprintInput = JSON.stringify({ schema: "agent-task-recovery-evidence:v2",
  task: taskSnapshot, effects: [effectSnapshot], audits: [auditSnapshot] });
const evidenceDigest = createHash("sha256").update(fingerprintInput).digest("hex");
const approval = { approval_id: "approval-42", owner_id: "owner", task_id: 42,
  effect_id: 7, resolution: "applied", operation_key: effect.operation_key,
  request_fingerprint: effect.request_fingerprint, evidence_digest: evidenceDigest,
  expires_at: "2026-12-26T16:05:00.000Z", consumed_at: null, revoked_at: null };

function fixture({ taskRow = task, effectRow = effect, approvalRow = approval,
  eventRows = events, auditRows = [audit] } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      calls.push(sql.trim().replace(/\s+/g, " "));
      return { bind(...values) {
        return {
          async first() {
            if (sql.includes("FROM agent_tasks")) return taskRow;
            if (sql.includes("FROM agent_task_effects")) return effectRow;
            if (sql.includes("FROM owner_reconciliation_approvals")) return approvalRow;
            return null;
          },
          async all() {
            if (sql.includes("FROM agent_task_effects")) return { results: effectRow ? [effectRow] : [] };
            if (sql.includes("FROM agent_task_recovery_audit")) return { results: auditRows };
            if (sql.includes("FROM agent_task_effect_events")) return { results: eventRows };
            return { results: [] };
          }
        };
      } };
    },
    async batch() { throw new Error("read-only preflight must never call D1 batch"); }
  };
  return { db, calls };
}
const access = { async getIdentity() { return { email: "owner@example.com" }; } };
const args = overrides => ({ access, expectedEmail: "owner@example.com", db: fixture().db,
  taskId: 42, effectId: 7, approvalId: "approval-42", resolution: "applied", now, ...overrides });

test("preflight verifies trusted owner, current evidence, exact approval and remains read-only", async () => {
  const h = fixture();
  const result = await inspect({ ...args({ db: h.db }) });
  assert.equal(result.ready, true);
  assert.equal(result.reason, "owner_reconciliation_preflight_passed");
  assert.equal(result.evidenceVerified, true);
  assert.equal(result.evidenceDigestMatched, true);
  assert.equal(result.commitAllowed, false);
  assert.equal(result.mutationPerformed, false);
  assert.equal(result.leaseAcquired, false);
  assert.equal(result.taskResumed, false);
  assert.equal(result.retryScheduled, false);
  assert.equal(result.providerInvoked, false);
  assert.equal(h.calls.every(sql => sql.startsWith("SELECT")), true);
});

test("untrusted or mismatched Access identity is denied before database inspection", async () => {
  const h = fixture();
  const result = await inspect({ ...args({ db: h.db,
    access: { async getIdentity() { return { email: "attacker@example.com" }; } } }) });
  assert.equal(result.ready, false);
  assert.equal(result.reason, "owner_identity_mismatch");
  assert.equal(h.calls.length, 0);
});

test("invalid evidence history fails closed before approval matching", async () => {
  const h = fixture({ eventRows: events.slice(0, 2) });
  const result = await inspect({ ...args({ db: h.db }) });
  assert.equal(result.ready, false);
  assert.equal(result.reason, "evidence_invalid_manual_review_required");
  assert.equal(result.mutationPerformed, false);
});

test("stale evidence digest, revoked approval, and resolution mismatch are denied", async () => {
  for (const patch of [
    { evidence_digest: "0".repeat(64) },
    { revoked_at: now },
    { resolution: "not_applied" }
  ]) {
    const h = fixture({ approvalRow: { ...approval, ...patch } });
    const result = await inspect({ ...args({ db: h.db }) });
    assert.equal(result.ready, false);
    assert.equal(result.commitAllowed, false);
    assert.equal(result.mutationPerformed, false);
  }
});

test("missing cryptographic digest support fails closed", async () => {
  const h = fixture();
  const result = await inspect({ ...args({ db: h.db, cryptoProvider: null }) });
  assert.equal(result.ready, false);
  assert.equal(result.reason, "evidence_digest_unavailable");
  assert.equal(result.commitAllowed, false);
});
