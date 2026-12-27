import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerRecoveryInspectionRoute } from "../src/companion/owner-recovery-inspection-route.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/recovery-inspections/9";

function request(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function report() {
  return {
    taskId: 9,
    observedAt: "2026-12-27T10:00:00.000Z",
    classification: "owner_reconciliation_review_required",
    safeToResume: false,
    executionInvoked: false,
    task: {
      agentRole: "system_observer", taskType: "system_health_check",
      status: "failed", recoveryState: "awaiting_reconciliation",
      leaseGeneration: 2, recoveryTransitionId: "transition-1", attempts: 1,
      lease: { hasToken: false, active: false, expiresAt: null },
      checkpoint: { present: false, valid: true, stageKey: null, stageVersion: null, digest: null },
      nextAttemptAt: null, createdAt: "2026-12-27T09:00:00.000Z",
      updatedAt: "2026-12-27T09:30:00.000Z"
    },
    executionPolicy: { registryVersion: "1", resumePolicyVersion: "1", maxAttempts: 2, secretFutureField: "private-policy-data" },
    evidence: {
      verified: true, effectCount: 1, auditCount: 1, unknownEffectCount: 1,
      effects: [{ effectId: 3, state: "unknown", operationType: "observer.read",
        attemptGeneration: 1, lastLeaseGeneration: 1, createdAt: "a",
        updatedAt: "b", resolvedAt: null }],
      issues: [], fingerprintInput: "private-fingerprint-input"
    },
    reconciliationLease: { present: false, active: false, actorId: "private-actor", generation: 2, expiresAt: null },
    approvals: { count: 1, pendingCount: 0, consumedCount: 1, revokedCount: 0,
      records: [{ approvalId: "private-approval-id" }] },
    budgetReservations: { status: "available", count: 1, matchedCount: 1,
      unmatchedCount: 0, reservedCount: 0, completedCount: 1, releasedCount: 0,
      unmatched: [{ reservationId: 10, requestKey: "private-request-key" }] },
    commits: { count: 0, outcomes: [] },
    sections: { task: { source: "agent_tasks", observedAt: "2026-12-27T10:00:00.000Z", records: 1, secretFutureField: "private-section-data" } }
  };
}

test("ignores unrelated paths", async () => {
  assert.equal(await handleOwnerRecoveryInspectionRoute(
    request("/health"), {}, access(), { inspectRecovery: async () => report() }
  ), null);
});

test("requires GET and validates the task identifier", async () => {
  const method = await handleOwnerRecoveryInspectionRoute(
    request(PATH, "POST"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
  );
  assert.equal(method.status, 405);
  for (const path of [
    "/api/companion/owner/recovery-inspections/0",
    "/api/companion/owner/recovery-inspections/09",
    "/api/companion/owner/recovery-inspections/1x",
    "/api/companion/owner/recovery-inspections/99999999999999999"
  ]) {
    const response = await handleOwnerRecoveryInspectionRoute(
      request(path), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access()
    );
    assert.equal(response.status, 400);
  }
});

test("requires a verified Cloudflare Access owner identity", async () => {
  const missing = await handleOwnerRecoveryInspectionRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, undefined
  );
  assert.equal(missing.status, 401);
  const other = await handleOwnerRecoveryInspectionRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, access("other@example.com")
  );
  assert.equal(other.status, 403);
});

test("returns a privacy-minimized inspection without mutation or execution", async () => {
  let called = false;
  const response = await handleOwnerRecoveryInspectionRoute(
    request(), {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: { prepare() { return {}; } }
    }, access(), {
      inspectRecovery: async args => {
        called = true;
        assert.equal(args.taskId, 9);
        return report();
      }
    }
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(called, true);
  assert.equal(body.inspection.classification, "owner_reconciliation_review_required");
  assert.equal(body.inspection.evidence.verified, true);
  assert.equal(body.inspection.task.checkpoint.present, false);
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.taskExecution, false);
  assert.equal(body.safety.queueDispatch, false);
  assert.equal(JSON.stringify(body).includes("private-fingerprint-input"), false);
  assert.equal(JSON.stringify(body).includes("private-actor"), false);
  assert.equal(JSON.stringify(body).includes("private-approval-id"), false);
  assert.equal(JSON.stringify(body).includes("private-request-key"), false);
  assert.equal(JSON.stringify(body).includes("private-policy-data"), false);
  assert.equal(JSON.stringify(body).includes("private-section-data"), false);
  assert.equal(JSON.stringify(body).includes("reservationId"), false);
});

test("fails closed when inspection storage or the inspection report is unavailable", async () => {
  const unavailable = await handleOwnerRecoveryInspectionRoute(
    request(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: {} }, access()
  );
  assert.equal(unavailable.status, 503);
  const failed = await handleOwnerRecoveryInspectionRoute(
    request(), {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: { prepare() { return {}; } }
    }, access(), { inspectRecovery: async () => { throw new Error("unavailable"); } }
  );
  assert.equal(failed.status, 503);
  const invalid = await handleOwnerRecoveryInspectionRoute(
    request(), {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: { prepare() { return {}; } }
    }, access(), { inspectRecovery: async () => ({ taskId: 8 }) }
  );
  assert.equal(invalid.status, 503);
});
