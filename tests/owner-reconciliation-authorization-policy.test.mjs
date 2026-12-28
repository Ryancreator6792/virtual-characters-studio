import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOwnerReconciliationAuthorization as evaluate } from "../src/agents/owner-reconciliation-authorization-policy.js";

const now = "2026-12-22T13:00:00.000Z";
const principal = Object.freeze({ authenticated: true, type: "owner", id: "owner" });
const task = { id: 42, status: "failed", recoveryState: "awaiting_reconciliation" };
const effect = { id: 7, taskId: 42, state: "unknown", operationKey: "op-42", requestFingerprint: "f".repeat(64) };
const action = { taskId: 42, effectId: 7, resolution: "applied", operationKey: "op-42",
  requestFingerprint: "f".repeat(64), evidenceDigest: "e".repeat(64) };
const approval = { approvalId: "approval-1", ownerId: "owner", taskId: 42, effectId: 7,
  resolution: "applied", operationKey: "op-42", requestFingerprint: "f".repeat(64),
  evidenceDigest: "e".repeat(64), expiresAt: "2026-12-22T13:05:00.000Z",
  consumedAt: null, revokedAt: null };
const input = overrides => ({ principal, task, effect, action, approval, now, ...overrides });

test("authorizes only the exact owner, task, effect, resolution, and evidence tuple", () => {
  const result = evaluate(input());
  assert.equal(result.authorized, true);
  assert.equal(result.approvalId, "approval-1");
  assert.equal(result.resolution, "applied");
});

test("fails closed without the exact verified owner principal", () => {
  for (const value of [undefined, null, { id: "owner" },
    { authenticated: false, type: "owner", id: "owner" },
    { authenticated: true, type: "agent", id: "owner" },
    { authenticated: true, type: "owner", id: "other" }]) {
    assert.equal(evaluate(input({ principal: value })).reason, "verified_owner_required");
  }
});

test("caller-supplied actor identity cannot substitute for a verified principal", () => {
  const { principal: ignored, ...withoutPrincipal } = input();
  assert.equal(evaluate({ ...withoutPrincipal, actorId: "owner" }).reason, "verified_owner_required");
});

test("rejects task or effect state changes and cross-task effects", () => {
  assert.equal(evaluate(input({ task: { ...task, status: "running" } })).reason, "task_not_reconcilable");
  assert.equal(evaluate(input({ task: { ...task, recoveryState: "ready" } })).reason, "task_not_reconcilable");
  assert.equal(evaluate(input({ effect: { ...effect, state: "applied" } })).reason, "effect_not_reconcilable");
  assert.equal(evaluate(input({ effect: { ...effect, taskId: 99 } })).reason, "effect_not_reconcilable");
});

test("rejects approval mismatch for every material action dimension", () => {
  const mutations = [
    { taskId: 99 }, { effectId: 99 }, { resolution: "not_applied" },
    { operationKey: "other-op" }, { requestFingerprint: "a".repeat(64) },
    { evidenceDigest: "b".repeat(64) }, { ownerId: "other" }
  ];
  for (const patch of mutations) {
    assert.equal(evaluate(input({ approval: { ...approval, ...patch } })).reason, "approval_tuple_mismatch");
  }
  assert.equal(evaluate(input({ action: { ...action, evidenceDigest: "c".repeat(64) } })).reason, "approval_tuple_mismatch");
});

test("rejects consumed, revoked, expired, and malformed approvals", () => {
  assert.equal(evaluate(input({ approval: { ...approval, consumedAt: now } })).reason, "approval_already_consumed");
  assert.equal(evaluate(input({ approval: { ...approval, revokedAt: now } })).reason, "approval_revoked");
  assert.equal(evaluate(input({ approval: { ...approval, expiresAt: now } })).reason, "approval_expired_or_invalid");
  assert.equal(evaluate(input({ approval: { ...approval, expiresAt: "invalid" } })).reason, "approval_expired_or_invalid");
  for (const expiresAt of [
    "2026-12-22T13:05:00Z",
    "2026-12-22T13:05:00.000+00:00",
    "2026-12-22T15:05:00.000+02:00",
    "2026-12-22",
    "2026-02-30T13:05:00.000Z",
    "2026-12-22T13:05:00.123456Z"
  ]) {
    assert.equal(evaluate(input({ approval: { ...approval, expiresAt } })).reason,
      "approval_expired_or_invalid", expiresAt);
  }
});

test("does not mutate inputs or claim to consume approval", () => {
  const before = structuredClone({ task, effect, approval, action });
  const result = evaluate(input());
  assert.deepEqual({ task, effect, approval, action }, before);
  assert.equal(Object.hasOwn(result, "consumedAt"), false);
});
