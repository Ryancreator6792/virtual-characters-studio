import test from "node:test";
import assert from "node:assert/strict";
import {
  recordAgentOrchestrationIndependentReview,
  listAgentOrchestrationIndependentReviews
} from "../src/agents/agent-orchestration-independent-review.js";

const now = Date.parse("2026-12-30T16:30:00.000Z");
const uuid = "00000000-0000-4000-8000-000000000099";
const attemptRow = {
  attempt_id: "attempt-1", plan_id: "plan-1", task_key: "task-1",
  assignment_id: "assignment-1", agent_id: "executor-agent",
  attempt_number: 1, idempotency_key: "attempt:1", admission_event_version: 1,
  lease_token: "lease-token-1234567890", lease_generation: 1,
  lease_expires_at: "2026-12-30T17:00:00.000Z", status: "completed",
  result_json: '{"ok":true}', checkpoint_json: null,
  created_at: "2026-12-30T16:00:00.000Z", updated_at: "2026-12-30T16:10:00.000Z"
};
const lifecycleRows = [
  { event_id: "event-start", attempt_id: "attempt-1", event_sequence: 1,
    event_type: "attempt_started", status: "running", lease_generation: 1,
    idempotency_key: "start:1",
    metadata_json: JSON.stringify({ operation: "start", reasonCode: "agent_execution_lifecycle", previousLeaseExpiresAt: attemptRow.lease_expires_at, nextLeaseExpiresAt: null }),
    created_at: "2026-12-30T16:01:00.000Z" },
  { event_id: "event-complete", attempt_id: "attempt-1", event_sequence: 2,
    event_type: "attempt_completed", status: "completed", lease_generation: 1,
    idempotency_key: "complete:1",
    metadata_json: JSON.stringify({ operation: "complete", reasonCode: "agent_execution_lifecycle", previousLeaseExpiresAt: attemptRow.lease_expires_at, nextLeaseExpiresAt: null, resultJson: attemptRow.result_json, checkpointJson: null }),
    created_at: "2026-12-30T16:10:00.000Z" }
];
const storedReview = {
  review_id: uuid, attempt_id: "attempt-1", reviewer_id: "independent-qa-agent",
  review_version: 1, outcome: "approved",
  evidence_digest: "57ee25b40a2bed1a75cbd7008d40573a8ed95bfea2452ee79e4493b69858dee6",
  evidence_json: '{"artifactSha256":"' + "a".repeat(64) + '","checks":[{"id":"schema","passed":true}]}',
  idempotency_key: "review:attempt-1:v1", reason_code: "independent_quality_review",
  created_at: new Date(now).toISOString()
};

function fixture({ existing = null, stored = storedReview, rows = [],
  attempt = attemptRow, events = lifecycleRows } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      let values = [];
      const statement = {
        bind(...args) { values = args; return statement; },
        async first() {
          calls.push({ kind: "first", sql, values });
          if (sql.includes("FROM agent_orchestration_attempts")) return attempt;
          if (sql.includes("FROM agent_orchestration_reviews") &&
              sql.includes("idempotency_key")) {
            return calls.some(call => call.kind === "batch") ? stored : existing;
          }
          return null;
        },
        async all() {
          calls.push({ kind: "all", sql, values });
          if (sql.includes("FROM agent_orchestration_attempt_events")) return { results: events };
          return { results: rows };
        }
      };
      calls.push({ kind: "prepare", sql, values });
      return statement;
    },
    async batch(items) { calls.push({ kind: "batch", count: items.length }); return [{ success: true }]; }
  };
  return { db, calls };
}

function input(overrides = {}) {
  return {
    db: fixture().db, attemptId: "attempt-1",
    reviewerId: "independent-qa-agent", reviewVersion: 1, outcome: "approved",
    evidence: { checks: [{ id: "schema", passed: true }], artifactSha256: "a".repeat(64) },
    idempotencyKey: "review:attempt-1:v1", now,
    cryptoProvider: { randomUUID: () => uuid, subtle: globalThis.crypto.subtle },
    ...overrides
  };
}

test("records a review only after loading a completed attempt and verified lifecycle from D1", async () => {
  const f = fixture();
  const result = await recordAgentOrchestrationIndependentReview(input({ db: f.db }));
  assert.equal(result.created, true);
  assert.equal(result.review.reviewerId, "independent-qa-agent");
  assert.match(result.review.evidenceDigest, /^[a-f0-9]{64}$/);
  assert.equal(result.safety.executionAuthorized, false);
  assert.equal(f.calls.find(call => call.kind === "batch").count, 1);
  const attemptRead = f.calls.find(call => call.kind === "first" && call.sql.includes("FROM agent_orchestration_attempts"));
  const eventRead = f.calls.find(call => call.kind === "all" && call.sql.includes("FROM agent_orchestration_attempt_events"));
  assert.ok(attemptRead);
  assert.ok(eventRead);
  const insert = f.calls.find(call => call.kind === "prepare" && call.sql.includes("INSERT INTO agent_orchestration_reviews"));
  assert.match(insert.sql, /agent_id = \? AND status = 'completed'/);
  assert.match(insert.sql, /attempt_completed/);
});

test("caller-supplied verified readbacks cannot replace missing database evidence", async () => {
  const f = fixture({ attempt: null });
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({
    db: f.db,
    attemptReadback: { attempt: { attemptId: "attempt-1", agentId: "executor-agent", status: "completed" },
      integrity: { verified: true, readOnly: true } },
    lifecycleReadback: { attemptId: "attempt-1",
      projection: { status: "completed", terminal: true },
      integrity: { verified: true, readOnly: true } }
  })), /attempt does not exist/);
  assert.equal(f.calls.some(call => call.kind === "batch"), false);
});

test("rejects self-review", async () => {
  const f = fixture();
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({
    db: f.db, reviewerId: "executor-agent"
  })), /cannot review its own attempt/);
  assert.equal(f.calls.some(call => call.kind === "batch"), false);
});

test("rejects incomplete or corrupted lifecycle evidence before writing", async () => {
  const f = fixture({ events: [lifecycleRows[0]] });
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({ db: f.db })),
    /projection does not match/);
  const corrupted = fixture({ events: [{ ...lifecycleRows[1], event_sequence: 3 }] });
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({ db: corrupted.db })),
    /sequence, identity, or lease generation/);
  assert.equal(f.calls.some(call => call.kind === "batch"), false);
});

test("rejects malformed outcomes and cyclic evidence", async () => {
  const f = fixture();
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({
    db: f.db, outcome: "maybe"
  })), /outcome is invalid/);
  const cyclic = {}; cyclic.self = cyclic;
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({
    db: f.db, evidence: cyclic
  })), /acyclic JSON/);
  assert.equal(f.calls.some(call => call.kind === "batch"), false);
});

test("replays an identical review and rejects conflicting idempotency reuse", async () => {
  const f = fixture({ existing: storedReview });
  const result = await recordAgentOrchestrationIndependentReview(input({ db: f.db }));
  assert.equal(result.replayed, true);
  const conflict = fixture({ existing: { ...storedReview, outcome: "rejected" } });
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({ db: conflict.db })),
    /conflicts with a different review request/);
});

test("reads review history without mutation", async () => {
  const f = fixture({ rows: [storedReview] });
  const result = await listAgentOrchestrationIndependentReviews({ db: f.db, attemptId: "attempt-1" });
  assert.equal(result.reviews.length, 1);
  assert.equal(result.integrity.verified, true);
  assert.equal(f.calls.some(call => call.kind === "batch"), false);
});
