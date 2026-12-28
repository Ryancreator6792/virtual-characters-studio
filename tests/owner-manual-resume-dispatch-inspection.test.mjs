import test from "node:test";
import assert from "node:assert/strict";
import { inspectOwnerManualResumeDispatch } from "../src/agents/owner-manual-resume-dispatch-inspection.js";

const NOW = "2026-12-28T10:00:00.000Z";
const sample = { delivery_state: "delivered", attempt_count: 2,
  available_at: "2026-12-28T09:00:00.000Z", created_at: "2026-12-28T08:59:00.000Z",
  delivered_at: "2026-12-28T09:01:00.000Z", agent_role: "system_observer",
  task_type: "system_health_check", status: "queued", recovery_state: "ready" };
function db(rows, capture = []) {
  return { prepare(sql) { capture.push(sql); return { bind(...args) {
    assert.deepEqual(args, [73, 21]);
    return { async all() { return { results: rows }; } };
  } }; } };
}

test("returns one task's bounded dispatch history without sensitive identifiers", async () => {
  const sql = [];
  const report = await inspectOwnerManualResumeDispatch({ db: db([sample], sql), taskId: 73, now: NOW });
  assert.equal(report.taskId, 73);
  assert.equal(report.observedAt, NOW);
  assert.equal(report.returnedItems, 1);
  assert.equal(report.items[0].deliveryState, "delivered");
  assert.equal(report.items[0].attemptCount, 2);
  assert.equal(report.safety.readOnly, true);
  assert.equal(report.safety.queuePublication, false);
  assert.equal(report.safety.taskExecution, false);
  assert.equal(report.safety.providerInvocation, false);
  assert.equal(report.safety.sensitiveIdentifiersOmitted, true);
  assert.doesNotMatch(JSON.stringify(report), /eventId|authorizationId|dedupe|payload|lease_token|fingerprint/i);
  assert.match(sql[0], /owner_manual_resume_committed/);
  assert.match(sql[0], /outbox\.task_id = \?/);
  assert.doesNotMatch(sql[0], /payload_json|dedupe_key|lease_token|correlation_id/);
});

test("reports empty history and bounded look-ahead", async () => {
  const empty = await inspectOwnerManualResumeDispatch({ db: db([]), taskId: 73, now: NOW });
  assert.deepEqual(empty.items, []);
  assert.equal(empty.hasMore, false);
  const many = Array.from({ length: 21 }, () => sample);
  const bounded = await inspectOwnerManualResumeDispatch({ db: db(many), taskId: 73, now: NOW });
  assert.equal(bounded.returnedItems, 20);
  assert.equal(bounded.hasMore, true);
});

test("fails closed for invalid input, malformed rows, and unavailable storage", async () => {
  await assert.rejects(inspectOwnerManualResumeDispatch({ db: db([]), taskId: 0 }), /positive task ID/);
  await assert.rejects(inspectOwnerManualResumeDispatch({ db: null, taskId: 73 }), /D1 database/);
  await assert.rejects(inspectOwnerManualResumeDispatch({ db: db([{ ...sample, delivery_state: "unknown" }]), taskId: 73, now: NOW }), /invalid data/);
  const broken = { prepare() { return { bind() { return { async all() { throw new Error("offline"); } }; } }; } };
  await assert.rejects(inspectOwnerManualResumeDispatch({ db: broken, taskId: 73, now: NOW }), /query failed/);
});
