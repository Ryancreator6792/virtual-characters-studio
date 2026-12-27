import test from "node:test";
import assert from "node:assert/strict";
import { evaluateVisualExecutionPlanPreflight } from "../src/agents/visual-execution-plan-preflight.js";

const fingerprint = "a".repeat(64);
const observedAt = "2026-12-27T19:30:00.000Z";

function plan(overrides = {}) {
  return {
    documentType: "episode_visual_execution_plan",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_transform",
    executionPolicy: {
      mode: "review_only",
      executionEnabled: false,
      generationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true,
      ownerApprovalRequiredForGeneration: true
    },
    ...overrides
  };
}

function review(decision = "approved", planFingerprint = fingerprint) {
  return {
    decision,
    reviewed_by: "owner",
    created_at: "2026-12-27T19:20:00.000Z",
    plan_fingerprint: planFingerprint
  };
}

function evaluate(reviews, overrides = {}) {
  return evaluateVisualExecutionPlanPreflight({
    taskId: 42,
    plan: plan(),
    planFingerprint: fingerprint,
    reviews,
    observedAt,
    ...overrides
  });
}

test("satisfies only the current-version owner review gate", () => {
  const result = evaluate([review()]);
  assert.equal(result.status, "review_gate_satisfied");
  assert.equal(result.reviewGateSatisfied, true);
  assert.equal(result.nextStep, "separate_generation_authorization_required");
  assert.equal(result.generationAuthorized, false);
  assert.equal(result.executionInvoked, false);
  assert.equal(result.queuePublished, false);
  assert.equal(result.providerInvocation, false);
});

test("requires owner review when no review exists", () => {
  const result = evaluate([]);
  assert.equal(result.status, "owner_review_required");
  assert.equal(result.reason, "owner_review_missing");
  assert.equal(result.reviewGateSatisfied, false);
});

test("a stale latest review blocks even when an older review may have matched", () => {
  const result = evaluate([review("approved", "b".repeat(64)), review()]);
  assert.equal(result.status, "owner_review_required");
  assert.equal(result.reason, "latest_review_is_stale");
  assert.equal(result.latestReview.matchesCurrentPlan, false);
});

test("a current rejection blocks the review gate", () => {
  const result = evaluate([review("rejected")]);
  assert.equal(result.status, "blocked");
  assert.equal(result.reason, "latest_review_rejected");
});

test("rejects plans that enable any production side-effect flag", () => {
  for (const flag of [
    "executionEnabled",
    "generationEnabled",
    "externalAiCallsEnabled",
    "paidGenerationEnabled",
    "publishingEnabled"
  ]) {
    const unsafe = plan();
    unsafe.executionPolicy[flag] = true;
    const result = evaluate([review()], { plan: unsafe });
    assert.equal(result.status, "blocked", flag);
    assert.equal(result.reason, "plan_safety_contract_invalid", flag);
  }
});

test("fails closed for malformed inputs and never grants generation authority", () => {
  for (const patch of [
    { taskId: 0 },
    { planFingerprint: "not-a-digest" },
    { reviews: null },
    { observedAt: "not-a-time" }
  ]) {
    const result = evaluate([review()], patch);
    assert.equal(result.status, "unavailable");
    assert.equal(result.generationAuthorized, false);
    assert.equal(result.executionInvoked, false);
  }
});


test("rejects a current-version review without the owner principal", () => {
  const result = evaluate([{
    ...review(),
    reviewed_by: "unknown"
  }]);
  assert.equal(result.status, "blocked");
  assert.equal(result.reason, "latest_review_principal_invalid");
});
