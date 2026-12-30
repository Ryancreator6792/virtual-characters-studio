import test from "node:test";
import assert from "node:assert/strict";
import {
  recordAgentOrchestrationIndependentReview,
  listAgentOrchestrationIndependentReviews
} from "../src/agents/agent-orchestration-independent-review.js";

const attempt = { attemptId: "attempt-1", agentId: "executor-agent", status: "completed" };
const attemptReadback = { attempt, integrity: { verified: true, readOnly: true } };
const lifecycleReadback = { attemptId: "attempt-1",
  projection: { status: "completed", terminal: true },
  integrity: { verified: true, readOnly: true } };
const now = Date.parse("2026-12-30T16:30:00.000Z");
const uuid = "00000000-0000-4000-8000-000000000099";
function fixture({ existing = null, stored = null, rows = [] } = {}) {
  const calls = [];
  const db = {
    prepare(sql) {
      let values = [];
      const statement = { bind(...args) { values = args; return statement; },
        async first() {
          calls.push({ kind: "first", sql, values });
          if (sql.includes("WHERE attempt_id = ? AND idempotency_key = ?")) return calls.some(call => call.kind === "batch") ? stored : existing;
          return stored;
        },
        async all() { calls.push({ kind: "all", sql, values }); return { results: rows }; }
      };
      calls.push({ kind: "prepare", sql, values });
      return statement;
    },
    async batch(items) { calls.push({ kind: "batch", count: items.length }); return [{ success: true }]; }
  };
  return { db, calls };
}
function input(overrides = {}) {
  return { db: fixture().db, attemptReadback, lifecycleReadback,
    reviewerId: "independent-qa-agent", reviewVersion: 1, outcome: "approved",
    evidence: { checks: [{ id: "schema", passed: true }], artifactSha256: "a".repeat(64) },
    idempotencyKey: "review:attempt-1:v1", now,
    cryptoProvider: { randomUUID: () => uuid, subtle: globalThis.crypto.subtle },
    ...overrides };
}
const storedReview = {
  review_id: uuid, attempt_id: "attempt-1", reviewer_id: "independent-qa-agent",
  review_version: 1, outcome: "approved", evidence_digest: "57ee25b40a2bed1a75cbd7008d40573a8ed95bfea2452ee79e4493b69858dee6",
  evidence_json: '{"artifactSha256":"' + "a".repeat(64) + '","checks":[{"id":"schema","passed":true}]}',
  idempotency_key: "review:attempt-1:v1", reason_code: "independent_quality_review",
  created_at: new Date(now).toISOString()
};

test("records a separate immutable review with a computed evidence digest", async () => {
  const f = fixture({ stored: storedReview });
  const result = await recordAgentOrchestrationIndependentReview(input({ db: f.db }));
  assert.equal(result.created, true);
  assert.equal(result.review.reviewerId, "independent-qa-agent");
  assert.match(result.review.evidenceDigest, /^[a-f0-9]{64}$/);
  assert.equal(result.safety.executionAuthorized, false);
  assert.equal(f.calls.find(call => call.kind === "batch").count, 1);
  const insert = f.calls.find(call => call.kind === "prepare" && call.sql.includes("INSERT INTO agent_orchestration_reviews"));
  assert.match(insert.sql, /agent_id = \? AND status = 'completed'/);
  assert.match(insert.sql, /attempt_completed/);
});

test("rejects self-review", async () => {
  const f = fixture();
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({
    db: f.db, reviewerId: "executor-agent"
  })), /cannot review its own attempt/);
  assert.equal(f.calls.some(call => call.kind === "batch"), false);
});

test("rejects unverified or non-terminal evidence before writing", async () => {
  const f = fixture();
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({
    db: f.db, lifecycleReadback: { ...lifecycleReadback, integrity: { verified: false, readOnly: true } }
  })), /verified read-only/);
  await assert.rejects(() => recordAgentOrchestrationIndependentReview(input({
    db: f.db, lifecycleReadback: { ...lifecycleReadback, projection: { status: "running", terminal: false } }
  })), /only a completed attempt/);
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
