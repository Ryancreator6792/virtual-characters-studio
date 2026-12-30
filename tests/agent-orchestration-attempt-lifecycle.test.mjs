import test from "node:test";
import assert from "node:assert/strict";
import { transitionAgentOrchestrationAttempt, listAgentOrchestrationAttemptEvents } from "../src/agents/agent-orchestration-attempt-lifecycle.js";

const now = Date.parse("2026-12-30T16:00:00.000Z");
const token = "00000000-0000-4000-8000-000000000001";
const attemptId = "attempt-0001";
const base = { attempt_id: attemptId, plan_id: "plan-1", task_key: "task-1",
  assignment_id: "assignment-1", agent_id: "qa_agent", attempt_number: 1,
  idempotency_key: "claim-1", admission_event_version: 0, lease_token: token,
  lease_generation: 1, lease_expires_at: new Date(now + 60_000).toISOString(),
  status: "claimed", result_json: null, checkpoint_json: null,
  created_at: "2026-12-30 16:00:00", updated_at: "2026-12-30 16:00:00" };
function fixture({ current = base, stored = null, event = null, events = [] } = {}) {
  const statements = [];
  let persistedEvent = event;
  const db = {
    prepare(sql) {
      let values = [];
      const statement = { bind(...args) { values = args; return statement; },
        async first() {
          statements.push({ kind: "first", sql, values });
          if (sql.includes("SELECT attempt_id, plan_id, task_key")) return statements.some(item => item.kind === "batch") ? stored : (current ?? base);
          if (sql.includes("FROM agent_orchestration_attempt_events")) return persistedEvent;
          if (sql.includes("SELECT attempt_id, status, lease_token")) return current;
          return stored;
        },
        async all() { statements.push({ kind: "all", sql, values }); return { results: events }; }
      };
      statements.push({ kind: "prepare", sql, get values() { return values; } });
      return statement;
    },
    async batch(items) {
      statements.push({ kind: "batch", count: items.length });
      const append = statements.find(item => item.kind === "prepare" &&
        item.sql.includes("INSERT INTO agent_orchestration_attempt_events"));
      if (append) {
        const values = append.values;
        persistedEvent = { event_id: values[0], event_sequence: 1,
          event_type: values[3], status: values[4], lease_generation: values[5],
          idempotency_key: values[6] };
      }
      return [{ success: true }, { success: true }];
    }
  };
  return { db, statements };
}
const uuid = () => "00000000-0000-4000-8000-000000000009";
const input = overrides => ({ db: fixture().db, attemptId, leaseToken: token,
  leaseGeneration: 1, operation: "start", idempotencyKey: "start-1", now,
  cryptoProvider: { randomUUID: uuid }, ...overrides });

test("starts a claimed attempt with a fenced atomic audit write", async () => {
  const f = fixture({ stored: { ...base, status: "running" } });
  const result = await transitionAgentOrchestrationAttempt(input({ db: f.db }));
  assert.equal(result.attempt.status, "running");
  assert.equal(result.created, true);
  assert.equal(f.statements.find(item => item.kind === "batch").count, 2);
  assert.match(f.statements.find(item => item.kind === "prepare" && item.sql.includes("UPDATE agent_orchestration_attempts")).sql, /lease_generation/);
  assert.match(f.statements.find(item => item.kind === "prepare" && item.sql.includes("UPDATE agent_orchestration_attempts")).sql, /lifecycle_nonce/);
});
test("renews only within bounded lease duration", async () => {
  const f = fixture({ current: { ...base, status: "running" }, stored: {
    ...base, status: "running", lease_expires_at: new Date(now + 120_000).toISOString()
  }});
  const result = await transitionAgentOrchestrationAttempt(input({ db: f.db,
    operation: "renew", idempotencyKey: "renew-1", leaseDurationMs: 120_000 }));
  assert.equal(result.attempt.leaseExpiresAt, new Date(now + 120_000).toISOString());
});
test("rejects stale lease tokens and invalid transitions before mutation", async () => {
  const f = fixture({ current: { ...base, lease_token: "stale-token" } });
  await assert.rejects(() => transitionAgentOrchestrationAttempt(input({ db: f.db })), /fenced by a newer lease/);
  assert.equal(f.statements.some(item => item.kind === "batch"), false);
});
test("finalizes a running attempt with durable result and checkpoint", async () => {
  const f = fixture({ current: { ...base, status: "running" }, stored: {
    ...base, status: "completed", result_json: JSON.stringify({ passed: true }),
    checkpoint_json: JSON.stringify({ step: "verification" })
  }});
  const result = await transitionAgentOrchestrationAttempt(input({ db: f.db,
    operation: "complete", idempotencyKey: "complete-1",
    result: { passed: true }, checkpoint: { step: "verification" } }));
  assert.equal(result.attempt.status, "completed");
  assert.deepEqual(result.attempt.result, { passed: true });
});
test("reads contiguous append-only lifecycle events", async () => {
  const f = fixture({ current: { ...base, status: "running" }, events: [{ attempt_id: attemptId, event_id: "event-1",
    event_sequence: 1, event_type: "attempt_started", status: "running",
    lease_generation: 1, idempotency_key: "start-1", metadata_json: JSON.stringify({ operation: "start", reasonCode: "test",
      previousLeaseExpiresAt: base.lease_expires_at, nextLeaseExpiresAt: null }),
    created_at: "2026-12-30 16:00:00" }] });
  const result = await listAgentOrchestrationAttemptEvents({ db: f.db, attemptId });
  assert.equal(result.events.length, 1);
  assert.equal(result.integrity.verified, true);
});

test("rejects lifecycle streams whose event order conflicts with the state machine", async () => {
  const f = fixture({ current: { ...base, status: "running" }, events: [{
    attempt_id: attemptId, event_id: "event-1", event_sequence: 1,
    event_type: "attempt_completed", status: "completed", lease_generation: 1,
    idempotency_key: "complete-1",
    metadata_json: JSON.stringify({ operation: "complete", reasonCode: "test", resultJson: "{}" }),
    created_at: "2026-12-30 16:00:00"
  }] });
  await assert.rejects(() => listAgentOrchestrationAttemptEvents({ db: f.db, attemptId }),
    /violates the attempt state machine/);
});
test("rejects a valid-looking event stream that disagrees with the attempt row", async () => {
  const f = fixture({ current: { ...base, status: "completed" }, events: [{
    attempt_id: attemptId, event_id: "event-1", event_sequence: 1,
    event_type: "attempt_started", status: "running", lease_generation: 1,
    idempotency_key: "start-1",
    metadata_json: JSON.stringify({ operation: "start", reasonCode: "test",
      previousLeaseExpiresAt: base.lease_expires_at, nextLeaseExpiresAt: null }),
    created_at: "2026-12-30 16:00:00"
  }] });
  await assert.rejects(() => listAgentOrchestrationAttemptEvents({ db: f.db, attemptId }),
    /does not match the persisted attempt status/);
});

test("rejects terminal result metadata that differs from the persisted attempt row", async () => {
  const resultJson = JSON.stringify({ passed: true });
  const checkpointJson = JSON.stringify({ step: "verified" });
  const completedAttempt = { ...base, status: "completed",
    result_json: resultJson, checkpoint_json: checkpointJson };
  const rows = [
    { attempt_id: attemptId, event_id: "event-start", event_sequence: 1,
      event_type: "attempt_started", status: "running", lease_generation: 1,
      idempotency_key: "start-1",
      metadata_json: JSON.stringify({ operation: "start", reasonCode: "test",
        previousLeaseExpiresAt: base.lease_expires_at, nextLeaseExpiresAt: null }),
      created_at: "2026-12-30 16:00:00" },
    { attempt_id: attemptId, event_id: "event-complete", event_sequence: 2,
      event_type: "attempt_completed", status: "completed", lease_generation: 1,
      idempotency_key: "complete-1",
      metadata_json: JSON.stringify({ operation: "complete", reasonCode: "test",
        previousLeaseExpiresAt: base.lease_expires_at, nextLeaseExpiresAt: null,
        resultJson: JSON.stringify({ passed: false }), checkpointJson }),
      created_at: "2026-12-30 16:01:00" }
  ];
  const f = fixture({ current: completedAttempt, events: rows });
  await assert.rejects(() => listAgentOrchestrationAttemptEvents({ db: f.db, attemptId }),
    /result or checkpoint evidence does not match/);
});

test("rejects a broken lease renewal chain and a mismatched final lease expiry", async () => {
  const initialExpiry = base.lease_expires_at;
  const renewedExpiry = new Date(now + 120_000).toISOString();
  const runningAttempt = { ...base, status: "running", lease_expires_at: renewedExpiry };
  const rows = [
    { attempt_id: attemptId, event_id: "event-start", event_sequence: 1,
      event_type: "attempt_started", status: "running", lease_generation: 1,
      idempotency_key: "start-1",
      metadata_json: JSON.stringify({ operation: "start", reasonCode: "test",
        previousLeaseExpiresAt: initialExpiry, nextLeaseExpiresAt: null }),
      created_at: "2026-12-30 16:00:00" },
    { attempt_id: attemptId, event_id: "event-renew", event_sequence: 2,
      event_type: "lease_renewed", status: "running", lease_generation: 1,
      idempotency_key: "renew-1",
      metadata_json: JSON.stringify({ operation: "renew", reasonCode: "test",
        previousLeaseExpiresAt: new Date(now + 90_000).toISOString(),
        nextLeaseExpiresAt: renewedExpiry }),
      created_at: "2026-12-30 16:01:00" }
  ];
  const f = fixture({ current: runningAttempt, events: rows });
  await assert.rejects(() => listAgentOrchestrationAttemptEvents({ db: f.db, attemptId }),
    /lease renewal evidence is invalid or does not continue/);
});
