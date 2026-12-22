import test from "node:test";
import assert from "node:assert/strict";
import { validateFreshManualResumeInspection } from "../src/agents/owner-manual-resume-authorization-policy.js";

const now = "2026-12-22T16:00:30.000Z";
const currentTask = {
  id: 73, status: "failed", recovery_state: "awaiting_reconciliation",
  lease_generation: 4, updated_at: "2026-12-22T16:00:00.000Z"
};
const inspection = {
  taskId: 73, observedAt: "2026-12-22T16:00:10.000Z",
  classification: "owner_reconciliation_review_required",
  safeToResume: false, executionInvoked: false,
  evidence: { verified: true },
  task: {
    status: currentTask.status,
    recoveryState: currentTask.recovery_state,
    leaseGeneration: currentTask.lease_generation,
    updatedAt: currentTask.updated_at
  }
};

test("accepts a fresh inspection bound to the exact current task snapshot", () => {
  const result = validateFreshManualResumeInspection({ inspection, currentTask, now });
  assert.equal(result.valid, true);
  assert.equal(result.taskId, 73);
  assert.equal(result.leaseGeneration, 4);
  assert.equal(result.executionInvoked, false);
});

test("rejects changed status, recovery state, lease generation, or update timestamp", () => {
  for (const patch of [
    { status: "queued" },
    { recovery_state: "retry_wait" },
    { lease_generation: 5 },
    { updated_at: "2026-12-22T16:00:01.000Z" }
  ]) {
    const changed = { ...currentTask, ...patch };
    const result = validateFreshManualResumeInspection({ inspection, currentTask: changed, now });
    assert.equal(result.valid, false);
    assert.equal(result.reason, "task_snapshot_changed_since_inspection");
  }
});

test("rejects stale, future-dated, or malformed inspections", () => {
  assert.equal(validateFreshManualResumeInspection({
    inspection: { ...inspection, observedAt: "2026-12-22T15:58:00.000Z" }, currentTask, now
  }).reason, "inspection_stale_or_timestamp_invalid");
  assert.equal(validateFreshManualResumeInspection({
    inspection: { ...inspection, observedAt: "2026-12-22T16:01:00.000Z" }, currentTask, now
  }).reason, "inspection_stale_or_timestamp_invalid");
  assert.equal(validateFreshManualResumeInspection({
    inspection: { ...inspection, observedAt: "not-a-date" }, currentTask, now
  }).reason, "inspection_stale_or_timestamp_invalid");
});

test("fails closed on unverified evidence and malformed task identity", () => {
  assert.equal(validateFreshManualResumeInspection({
    inspection: { ...inspection, evidence: { verified: false } }, currentTask, now
  }).reason, "recovery_evidence_not_verified");
  assert.equal(validateFreshManualResumeInspection({
    inspection, currentTask: { ...currentTask, id: 74 }, now
  }).reason, "current_task_snapshot_invalid_or_mismatched");
});

test("rejects any inspection that claims resume safety or execution", () => {
  assert.equal(validateFreshManualResumeInspection({
    inspection: { ...inspection, safeToResume: true }, currentTask, now
  }).reason, "inspection_contract_invalid");
  assert.equal(validateFreshManualResumeInspection({
    inspection: { ...inspection, executionInvoked: true }, currentTask, now
  }).reason, "inspection_contract_invalid");
});

console.log("Manual resume inspection binding tests passed.");
