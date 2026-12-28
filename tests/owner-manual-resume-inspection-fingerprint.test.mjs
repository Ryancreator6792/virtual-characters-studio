import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createOwnerManualResumeInspectionFingerprint } from "../src/agents/owner-manual-resume-inspection-fingerprint.js";

function inspection() {
  return {
    taskId: 9,
    observedAt: "2026-12-28T08:00:00.000Z",
    safeToResume: false,
    executionInvoked: false,
    task: {
      agentRole: "system_observer",
      taskType: "system_health_check",
      status: "failed",
      recoveryState: "awaiting_reconciliation",
      leaseGeneration: 2,
      recoveryTransitionId: null,
      attempts: 1,
      updatedAt: "2026-12-28T07:59:00.000Z",
      lease: { hasToken: false, active: false, expiresAt: null },
      checkpoint: {
        present: true, valid: true, stageKey: "observer-snapshot",
        stageVersion: "1", digest: "a".repeat(64)
      }
    },
    executionPolicy: {
      registryVersion: "agents-v1", resumePolicyVersion: "1.0.0",
      agentEnabled: true, agentMaxRetries: 1, maxAttempts: 2,
      durableExecutorAllowed: true, restartSafeWithoutCheckpoint: true,
      checkpointResumeEnabled: false
    },
    evidence: {
      verified: true, effectCount: 1, issues: [],
      effects: [{
        effectId: 3, state: "not_applied", operationType: "observer.read",
        attemptGeneration: 1, lastLeaseGeneration: 1,
        createdAt: "2026-12-28T07:58:00.000Z",
        updatedAt: "2026-12-28T07:59:00.000Z",
        resolvedAt: "2026-12-28T07:59:00.000Z"
      }]
    },
    reconciliationLease: { present: true, active: true, actorId: "owner-1", generation: 3, expiresAt: "2026-12-28T08:00:30.000Z" },
    approvals: {
      pendingCount: 1,
      records: [{
        approvalId: "approval-0000000001",
        expiresAt: "2026-12-28T08:00:30.000Z",
        consumedAt: null,
        revokedAt: null
      }]
    },
    commits: { count: 0, outcomes: [] }
  };
}

test("produces a deterministic versioned SHA-256 fingerprint without returning snapshot data", async () => {
  const snapshot = inspection();
  const first = await createOwnerManualResumeInspectionFingerprint(snapshot, webcrypto);
  const second = await createOwnerManualResumeInspectionFingerprint(snapshot, webcrypto);
  assert.deepEqual(first, second);
  assert.equal(first.version, "v1");
  assert.match(first.sha256, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(first).includes("observer-snapshot"), false);
  assert.equal(JSON.stringify(first).includes("effectId"), false);
});

test("keeps the snapshot fingerprint stable when only observation time and derived activity counts change", async () => {
  const first = inspection();
  const second = structuredClone(first);
  second.observedAt = "2026-12-28T08:00:45.000Z";
  second.reconciliationLease.active = false;
  second.task.lease.active = true;
  second.approvals.pendingCount = 0;
  const firstFingerprint = await createOwnerManualResumeInspectionFingerprint(first, webcrypto);
  const secondFingerprint = await createOwnerManualResumeInspectionFingerprint(second, webcrypto);
  assert.equal(firstFingerprint.sha256, secondFingerprint.sha256);
});

test("binds checkpoint identity, effect state, approvals, and policy provenance", async () => {
  const base = inspection();
  const baseHash = await createOwnerManualResumeInspectionFingerprint(base, webcrypto);
  const changes = [
    value => { value.task.checkpoint.digest = "b".repeat(64); },
    value => { value.task.checkpoint.stageVersion = "2"; },
    value => { value.evidence.effects[0].state = "unknown"; },
    value => { value.approvals.records[0].consumedAt = "2026-12-28T08:00:10.000Z"; },
    value => { value.executionPolicy.resumePolicyVersion = "2.0.0"; },
    value => { value.commits.count = 1; },
    value => { value.reconciliationLease.generation = 4; }
  ];
  for (const change of changes) {
    const mutated = structuredClone(base);
    change(mutated);
    const nextHash = await createOwnerManualResumeInspectionFingerprint(mutated, webcrypto);
    assert.notEqual(nextHash.sha256, baseHash.sha256);
  }
});

test("fails closed when the inspection or SHA-256 provider is unavailable", async () => {
  await assert.rejects(
    createOwnerManualResumeInspectionFingerprint(null, webcrypto),
    /valid inspection/
  );
  await assert.rejects(
    createOwnerManualResumeInspectionFingerprint(inspection(), {}),
    /SHA-256 provider/
  );
});
