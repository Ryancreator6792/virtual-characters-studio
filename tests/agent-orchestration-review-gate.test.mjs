import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAgentOrchestrationReviewGate } from "../src/agents/agent-orchestration-review-gate.js";

const attemptId = "attempt-1";
const evidenceJson = '{"checks":[{"id":"schema","passed":true}]}';
const now = "2026-12-30 16:30:00";

async function digest(value) {
  const bytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

const attemptRow = {
  attempt_id: attemptId, plan_id: "plan-1", task_key: "task-1",
  assignment_id: "assignment-1", agent_id: "executor-agent", attempt_number: 1,
  idempotency_key: "claim-1", admission_event_version: 0,
  lease_token: "lease-token-000000000001", lease_generation: 1,
  lease_expires_at: "2026-12-30T16:31:00.000Z", status: "completed",
  result_json: '{"passed":true}', checkpoint_json: null,
  created_at: now, updated_at: now
};
const events = [
  { event_id: "event-start", attempt_id: attemptId, event_sequence: 1,
    event_type: "attempt_started", status: "running", lease_generation: 1,
    idempotency_key: "start-1",
    metadata_json: JSON.stringify({ operation: "start", reasonCode: "test", previousLeaseExpiresAt: attemptRow.lease_expires_at, nextLeaseExpiresAt: null }), created_at: now },
  { event_id: "event-complete", attempt_id: attemptId, event_sequence: 2,
    event_type: "attempt_completed", status: "completed", lease_generation: 1,
    idempotency_key: "complete-1",
    metadata_json: JSON.stringify({ operation: "complete", reasonCode: "test", previousLeaseExpiresAt: attemptRow.lease_expires_at, nextLeaseExpiresAt: null, resultJson: attemptRow.result_json, checkpointJson: null }), created_at: now }
];

async function reviewRow(reviewerId, outcome = "approved", reviewVersion = 1, digestOverride) {
  return {
    review_id: "review-" + reviewerId + "-" + reviewVersion,
    attempt_id: attemptId, reviewer_id: reviewerId, review_version: reviewVersion,
    outcome, evidence_digest: digestOverride ?? await digest(evidenceJson),
    evidence_json: evidenceJson,
    idempotency_key: "review-" + reviewerId + "-" + reviewVersion,
    reason_code: "independent_quality_review", created_at: now
  };
}

function database({ attempt = attemptRow, lifecycleEvents = events, reviews = [] } = {}) {
  const calls = [];
  return {
    calls,
    db: {
      prepare(sql) {
        let values = [];
        const statement = {
          bind(...args) { values = args; return statement; },
          async first() {
            calls.push({ kind: "first", sql, values });
            return attempt;
          },
          async all() {
            calls.push({ kind: "all", sql, values });
            if (sql.includes("agent_orchestration_attempt_events")) return { results: lifecycleEvents };
            if (sql.includes("agent_orchestration_reviews")) return { results: reviews };
            throw new Error("Unexpected database read.");
          }
        };
        return statement;
      }
    }
  };
}

test("approves only after reading a completed attempt and independent persisted review", async () => {
  const f = database({ reviews: [await reviewRow("qa-1")] });
  const result = await evaluateAgentOrchestrationReviewGate({ db: f.db, attemptId });
  assert.equal(result.accepted, true);
  assert.equal(result.decision, "independent_review_approved");
  assert.equal(result.safety.databaseBackedEvidence, true);
  assert.equal(result.safety.callerSuppliedReadbacksAccepted, false);
  assert.equal(result.safety.executionAuthorized, false);
  assert.equal(f.calls.filter(call => call.kind === "all").length, 2);
});

test("remains pending when the database contains no independent review", async () => {
  const result = await evaluateAgentOrchestrationReviewGate({ db: database().db, attemptId });
  assert.equal(result.accepted, false);
  assert.equal(result.decision, "independent_review_pending");
});

test("rejects when the latest persisted review rejects or requests revision", async () => {
  const rejected = await evaluateAgentOrchestrationReviewGate({
    db: database({ reviews: [await reviewRow("qa-1"), await reviewRow("qa-2", "rejected")] }).db,
    attemptId
  });
  assert.equal(rejected.decision, "independent_review_rejected");
  const revision = await evaluateAgentOrchestrationReviewGate({
    db: database({ reviews: [await reviewRow("qa-1"), await reviewRow("qa-2", "needs_revision")] }).db,
    attemptId
  });
  assert.equal(revision.decision, "independent_review_requires_revision");
});

test("uses the latest version per reviewer and fails closed on duplicate versions", async () => {
  const result = await evaluateAgentOrchestrationReviewGate({
    db: database({ reviews: [await reviewRow("qa-1"), await reviewRow("qa-1", "needs_revision", 2)] }).db,
    attemptId
  });
  assert.equal(result.accepted, false);
  assert.equal(result.needsRevisionReviewerCount, 1);
  const duplicate = await reviewRow("qa-1");
  await assert.rejects(() => evaluateAgentOrchestrationReviewGate({
    db: database({ reviews: [duplicate, { ...duplicate, review_id: "duplicate-id" }] }).db,
    attemptId
  }), /ordering or identity is invalid/);
});

test("rejects self-review and corrupted persisted evidence", async () => {
  const selfReview = await reviewRow("executor-agent");
  await assert.rejects(() => evaluateAgentOrchestrationReviewGate({
    db: database({ reviews: [selfReview] }).db,
    attemptId
  }), /invalid, self-authored, or foreign evidence/);
  const corruptedReview = await reviewRow("qa-1", "approved", 1, "f".repeat(64));
  await assert.rejects(() => evaluateAgentOrchestrationReviewGate({
    db: database({ reviews: [corruptedReview] }).db,
    attemptId
  }), /digest does not match/);
});

test("does not trust caller-supplied readback objects or integrity flags", async () => {
  const f = database({ attempt: { ...attemptRow, status: "running" } });
  const forgedReview = await reviewRow("qa-1");
  await assert.rejects(() => evaluateAgentOrchestrationReviewGate({
    db: f.db, attemptId,
    attemptReadback: { attempt: { ...attemptRow, status: "completed" }, integrity: { verified: true, readOnly: true } },
    lifecycleReadback: { attemptId, projection: { status: "completed", terminal: true },
      integrity: { verified: true, readOnly: true } },
    reviewReadback: { attemptId, reviews: [forgedReview],
      integrity: { verified: true, readOnly: true } }
  }), /projection does not match the persisted attempt status/);
});

test("rejects malformed lifecycle evidence and invalid reviewer thresholds", async () => {
  const malformed = events.map(event => ({ ...event }));
  malformed[1].event_sequence = 3;
  await assert.rejects(() => evaluateAgentOrchestrationReviewGate({
    db: database({ lifecycleEvents: malformed }).db, attemptId
  }), /sequence, identity, or lease generation is invalid/);
  await assert.rejects(() => evaluateAgentOrchestrationReviewGate({
    db: database().db, attemptId, requiredReviewers: 4
  }), /between 1 and 3/);
});

test("does not authorize execution or invoke tools", async () => {
  const result = await evaluateAgentOrchestrationReviewGate({
    db: database({ reviews: [await reviewRow("qa-1")] }).db, attemptId
  });
  assert.equal(result.safety.readOnly, true);
  assert.equal(result.safety.taskStateChanged, false);
  assert.equal(result.safety.executionAuthorized, false);
  assert.equal(result.safety.toolInvoked, false);
  assert.equal(result.safety.externalProviderCalls, false);
});
