import test from "node:test";
import assert from "node:assert/strict";
import { evaluateOwnerManualResumeEligibility } from "../src/agents/owner-manual-resume-eligibility-evaluator.js";
import { AGENT_REGISTRY_VERSION } from "../src/agents/agent-registry.js";
import { DURABLE_TASK_RESUME_POLICY_VERSION } from "../src/agents/agent-task-resume-policy-registry.js";

const now = "2026-12-24T12:00:00.000Z";
const timestamp = "2026-12-24T11:59:00.000Z";

function candidate(overrides = {}) {
  return {
    taskId: 9,
    observedAt: now,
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
      updatedAt: timestamp,
      lease: { hasToken: false, active: false, expiresAt: null },
      checkpoint: { present: false, valid: true, stageKey: null, stageVersion: null, digest: null }
    },
    executionPolicy: {
      registryVersion: AGENT_REGISTRY_VERSION,
      resumePolicyVersion: DURABLE_TASK_RESUME_POLICY_VERSION,
      agentEnabled: true,
      agentMaxRetries: 1,
      maxAttempts: 2,
      durableExecutorAllowed: true,
      restartSafeWithoutCheckpoint: true,
      checkpointResumeEnabled: false
    },
    evidence: {
      verified: true,
      effectCount: 1,
      issues: [],
      effects: [{
        effectId: 3,
        state: "not_applied",
        operationType: "observer.read",
        attemptGeneration: 1,
        lastLeaseGeneration: 1,
        createdAt: timestamp,
        updatedAt: timestamp,
        resolvedAt: timestamp
      }]
    },
    reconciliationLease: { present: false, active: false, actorId: null, generation: null, expiresAt: null },
    approvals: { pendingCount: 0, records: [] },
    commits: { count: 0, outcomes: [] },
    ...overrides
  };
}

test("returns a policy candidate only when every explicit gate passes", () => {
  const result = evaluateOwnerManualResumeEligibility({ inspection: candidate(), now });
  assert.equal(result.policyEligible, true);
  assert.equal(result.reason, "all_read_only_eligibility_gates_passed");
  assert.equal(result.atomicCommitRequired, true);
  assert.equal(result.executionInvoked, false);
});

test("never accepts a report that claims resume safety or execution", () => {
  for (const patch of [{ safeToResume: true }, { executionInvoked: true }]) {
    const result = evaluateOwnerManualResumeEligibility({
      inspection: { ...candidate(), ...patch }, now
    });
    assert.equal(result.policyEligible, false);
    assert.equal(result.reason, "inspection_contract_invalid");
  }
});

test("rejects stale, future-dated, and malformed observations", () => {
  for (const observedAt of [
    "2026-12-24T11:58:00.000Z",
    "2026-12-24T12:00:01.000Z",
    "not-a-time"
  ]) {
    assert.equal(evaluateOwnerManualResumeEligibility({
      inspection: { ...candidate(), observedAt }, now
    }).policyEligible, false);
  }
});

test("allows only failed tasks awaiting reconciliation with no transition in progress", () => {
  for (const patch of [
    { status: "queued" },
    { status: "processing" },
    { status: "completed" },
    { recoveryState: "retry_wait" },
    { recoveryState: "dead_letter" },
    { recoveryTransitionId: "a".repeat(32) }
  ]) {
    const result = evaluateOwnerManualResumeEligibility({
      inspection: candidate({ task: { ...candidate().task, ...patch } }), now
    });
    assert.equal(result.policyEligible, false);
  }
});

test("rejects active execution or reconciliation leases", () => {
  const activeExecution = candidate({
    task: { ...candidate().task, lease: { hasToken: true, active: false, expiresAt: timestamp } }
  });
  const activeReconciliation = candidate({ reconciliationLease: { active: true } });
  assert.equal(evaluateOwnerManualResumeEligibility({ inspection: activeExecution, now }).reason,
    "execution_lease_present_or_active");
  assert.equal(evaluateOwnerManualResumeEligibility({ inspection: activeReconciliation, now }).reason,
    "reconciliation_lease_active_or_inconsistent");
});

test("requires the exact current agent registry and retry budget", () => {
  for (const executionPolicy of [
    { ...candidate().executionPolicy, registryVersion: "unknown" },
    { ...candidate().executionPolicy, agentEnabled: false },
    { ...candidate().executionPolicy, maxAttempts: 99 },
    { ...candidate().executionPolicy, resumePolicyVersion: "unknown" }
  ]) {
    assert.equal(evaluateOwnerManualResumeEligibility({
      inspection: candidate({ executionPolicy }), now
    }).policyEligible, false);
  }
  const exhausted = candidate({ task: { ...candidate().task, attempts: 2 } });
  assert.equal(evaluateOwnerManualResumeEligibility({ inspection: exhausted, now }).reason,
    "retry_budget_exhausted");
});

test("rejects task types outside the trusted durable restart policy", () => {
  const result = evaluateOwnerManualResumeEligibility({
    inspection: candidate({
      task: { ...candidate().task, taskType: "episode_screenplay_generate" },
      executionPolicy: { ...candidate().executionPolicy, durableExecutorAllowed: false }
    }),
    now
  });
  assert.equal(result.policyEligible, false);
  assert.equal(result.reason, "task_type_not_allowlisted_or_restart_safe");
});

test("rejects checkpoints until a versioned checkpoint continuation contract exists", () => {
  const result = evaluateOwnerManualResumeEligibility({
    inspection: candidate({
      task: { ...candidate().task, checkpoint: {
        present: true, valid: true, stageKey: "story-outline", stageVersion: "2", digest: "a".repeat(64)
      }}
    }),
    now
  });
  assert.equal(result.policyEligible, false);
  assert.equal(result.reason, "checkpoint_resume_not_registered");
});

test("rejects invalid evidence and missing effect journal entries", () => {
  for (const evidence of [
    { ...candidate().evidence, verified: false },
    { ...candidate().evidence, issues: [{ code: "bad" }] },
    { ...candidate().evidence, effects: [], effectCount: 0 },
    { ...candidate().evidence, effects: [], effectCount: 1 }
  ]) {
    assert.equal(evaluateOwnerManualResumeEligibility({
      inspection: candidate({ evidence }), now
    }).policyEligible, false);
  }
});

test("permits only not-applied effects or effect-linked reconciled-not-applied receipts", () => {
  const effect = candidate().evidence.effects[0];
  for (const state of ["prepared", "dispatching", "unknown", "applied", "reconciled_applied"]) {
    assert.equal(evaluateOwnerManualResumeEligibility({
      inspection: candidate({ evidence: { ...candidate().evidence,
        effects: [{ ...effect, state }] } }), now
    }).policyEligible, false);
  }
  const reconciled = candidate({
    evidence: { ...candidate().evidence, effects: [{ ...effect, state: "reconciled_not_applied" }] },
    commits: { count: 1, outcomes: [{
      effectId: 3, resolution: "not_applied", leaseGeneration: 4, committedAt: timestamp
    }] }
  });
  assert.equal(evaluateOwnerManualResumeEligibility({ inspection: reconciled, now }).policyEligible, true);
});

test("rejects mismatched, duplicate, missing, and orphaned resolution receipts", () => {
  const effect = { ...candidate().evidence.effects[0], state: "reconciled_not_applied" };
  const valid = { effectId: 3, resolution: "not_applied", leaseGeneration: 4, committedAt: timestamp };
  for (const commits of [
    { count: 0, outcomes: [] },
    { count: 1, outcomes: [{ ...valid, effectId: 4 }] },
    { count: 1, outcomes: [{ ...valid, resolution: "applied" }] },
    { count: 2, outcomes: [valid, valid] }
  ]) {
    assert.equal(evaluateOwnerManualResumeEligibility({
      inspection: candidate({
        evidence: { ...candidate().evidence, effects: [effect] }, commits
      }), now
    }).policyEligible, false);
  }
});

test("rejects unresolved or contradictory approvals", () => {
  const pending = candidate({ approvals: {
    pendingCount: 1,
    records: [{ approvalId: "approval-pending", expiresAt: timestamp, consumedAt: null, revokedAt: null }]
  } });
  const contradictory = candidate({ approvals: {
    pendingCount: 0,
    records: [{ approvalId: "approval-conflict", expiresAt: timestamp, consumedAt: timestamp, revokedAt: timestamp }]
  } });
  assert.equal(evaluateOwnerManualResumeEligibility({ inspection: pending, now }).reason,
    "approval_unresolved");
  assert.equal(evaluateOwnerManualResumeEligibility({ inspection: contradictory, now }).reason,
    "approval_state_inconsistent");
});

console.log("Owner manual resume eligibility evaluator tests passed.");


test("accepts a released reconciliation lease record with no live holder", () => {
  const inspection = candidate({
    reconciliationLease: {
      present: true, active: false, actorId: null, generation: 4, expiresAt: null
    }
  });
  assert.equal(evaluateOwnerManualResumeEligibility({ inspection, now }).policyEligible, true);
});
