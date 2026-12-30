import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAgentOrchestrationReviewGate } from "../src/agents/agent-orchestration-review-gate.js";

const attemptReadback = { attempt: { attemptId: "attempt-1", agentId: "executor", status: "completed" },
  integrity: { verified: true, readOnly: true } };
const lifecycleReadback = { attemptId: "attempt-1",
  projection: { status: "completed", terminal: true },
  integrity: { verified: true, readOnly: true } };
const digest = "a".repeat(64);
const review = (reviewerId, outcome = "approved", reviewVersion = 1) => ({
  reviewId: "review-" + reviewerId + "-" + reviewVersion,
  attemptId: "attempt-1", reviewerId, outcome, reviewVersion, evidenceDigest: digest
});
const readback = reviews => ({ attemptId: "attempt-1", reviews,
  integrity: { verified: true, readOnly: true } });
const input = overrides => ({ attemptReadback, lifecycleReadback,
  reviewReadback: readback([review("qa-1")]), ...overrides });

test("approves a completed attempt only after an independent approval", () => {
  const result = evaluateAgentOrchestrationReviewGate(input({}));
  assert.equal(result.accepted, true);
  assert.equal(result.decision, "independent_review_approved");
  assert.equal(result.safety.executionAuthorized, false);
});

test("keeps the gate pending when no independent review exists", () => {
  const result = evaluateAgentOrchestrationReviewGate(input({ reviewReadback: readback([]) }));
  assert.equal(result.accepted, false);
  assert.equal(result.decision, "independent_review_pending");
});

test("rejects the gate when any latest reviewer rejects or requests revision", () => {
  const rejected = evaluateAgentOrchestrationReviewGate(input({
    reviewReadback: readback([review("qa-1"), review("qa-2", "rejected")])
  }));
  assert.equal(rejected.accepted, false);
  assert.equal(rejected.decision, "independent_review_rejected");
  const revise = evaluateAgentOrchestrationReviewGate(input({
    reviewReadback: readback([review("qa-1"), review("qa-2", "needs_revision")])
  }));
  assert.equal(revise.accepted, false);
  assert.equal(revise.decision, "independent_review_requires_revision");
});

test("uses the latest review version per reviewer", () => {
  const result = evaluateAgentOrchestrationReviewGate(input({
    reviewReadback: readback([review("qa-1"), review("qa-1", "needs_revision", 2)])
  }));
  assert.equal(result.accepted, false);
  assert.equal(result.needsRevisionReviewerCount, 1);
});

test("rejects duplicate review versions from the same reviewer", () => {
  assert.throws(() => evaluateAgentOrchestrationReviewGate(input({
    reviewReadback: readback([review("qa-1"), {
      ...review("qa-1"), reviewId: "review-qa-1-duplicate"
    }])
  })), /ordering or identity is invalid/);
});

test("supports a bounded two-reviewer threshold", () => {
  const result = evaluateAgentOrchestrationReviewGate(input({
    requiredReviewers: 2,
    reviewReadback: readback([review("qa-1"), review("qa-2")])
  }));
  assert.equal(result.accepted, true);
});

test("fails closed for self-review, foreign evidence, or unverified readbacks", () => {
  assert.throws(() => evaluateAgentOrchestrationReviewGate(input({
    reviewReadback: readback([review("executor")])
  })), /invalid, self-authored, or foreign evidence/);
  assert.throws(() => evaluateAgentOrchestrationReviewGate(input({
    reviewReadback: { ...readback([review("qa-1")]), attemptId: "other" }
  })), /same completed attempt/);
  assert.throws(() => evaluateAgentOrchestrationReviewGate(input({
    reviewReadback: { ...readback([review("qa-1")]), integrity: { verified: false, readOnly: true } }
  })), /verified read-only/);
});

test("does not mutate task state or authorize execution", () => {
  const result = evaluateAgentOrchestrationReviewGate(input({}));
  assert.equal(result.safety.readOnly, true);
  assert.equal(result.safety.taskStateChanged, false);
  assert.equal(result.safety.executionAuthorized, false);
  assert.equal(result.safety.toolInvoked, false);
});
