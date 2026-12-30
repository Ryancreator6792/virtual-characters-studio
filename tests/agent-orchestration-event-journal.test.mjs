import test from "node:test";
import assert from "node:assert/strict";
import {
  appendAgentOrchestrationEvent,
  listAgentOrchestrationEvents
} from "../src/agents/agent-orchestration-event-journal.js";

function createDb() {
  const events = [];
  const planId = "plan-001";
  const taskKeys = new Set(["diagnose", "review"]);
  const db = {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) { values = args; return this; },
        async first() {
          assert.match(sql, /SELECT/);
          assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
          if (sql.includes("FROM agent_orchestration_events")) {
            return events.find(event => event.plan_id === values[0] &&
              event.idempotency_key === values[1]) ?? null;
          }
          if (sql.includes("FROM agent_orchestration_plans")) return { status: "planned" };
          if (sql.includes("FROM agent_orchestration_tasks")) {
            return taskKeys.has(values[1])
              ? { status: values[1] === "review" ? "owner_approval_required" : "planned" }
              : null;
          }
          return null;
        },
        async all() {
          assert.match(sql, /SELECT/);
          assert.doesNotMatch(sql, /INSERT|UPDATE|DELETE/i);
          return { results: events.filter(event => event.plan_id === values[0])
            .slice().sort((a, b) => a.event_sequence - b.event_sequence) };
        },
        _sql: sql,
        _values: () => values
      };
    },
    async batch(statements) {
      for (const statement of statements) {
        const sql = statement._sql;
        const v = statement._values();
        assert.match(sql, /^\s*INSERT INTO agent_orchestration_events/);
        const [eventId, id, taskId, sequence, type, status, actor, reason,
          key, metadata, requiredPlanId, expected, sequencePlanId, optionalTaskId,
          taskPlanId, requiredTaskId] = v;
        if (requiredPlanId !== planId || sequencePlanId !== planId ||
            (expected !== events.filter(event => event.plan_id === planId).length) ||
            (optionalTaskId !== null && (!taskKeys.has(optionalTaskId) || taskPlanId !== planId || requiredTaskId !== optionalTaskId))) {
          continue;
        }
        if (events.some(event => event.plan_id === id && event.idempotency_key === key)) continue;
        events.push({
          event_id: eventId, plan_id: id, task_key: taskId, event_sequence: sequence,
          event_type: type, status, actor, reason_code: reason, idempotency_key: key,
          metadata_json: metadata, created_at: "2026-12-30 00:00:00"
        });
      }
    }
  };
  return db;
}
const uuidFactory = () => ({ randomUUID: () => "00000000-0000-4000-8000-000000000001" });
const base = {
  db: createDb(), planId: "plan-001", type: "plan_status_changed",
  status: "running", actor: "system_orchestrator", reasonCode: "plan_started",
  idempotencyKey: "event:plan-started", metadata: {}, expectedSequence: 0,
  cryptoProvider: uuidFactory()
};

test("appends a status event and returns its persisted sequence", async () => {
  const result = await appendAgentOrchestrationEvent(base);
  assert.equal(result.created, true);
  assert.equal(result.event.sequence, 1);
  assert.equal(result.event.status, "running");
});

test("reuses an identical idempotent event without creating a duplicate", async () => {
  const db = createDb();
  const input = { ...base, db };
  const first = await appendAgentOrchestrationEvent(input);
  const replay = await appendAgentOrchestrationEvent({ ...input, cryptoProvider: uuidFactory() });
  assert.equal(first.created, true);
  assert.equal(replay.reused, true);
  assert.equal(replay.event.eventId, first.event.eventId);
});

test("rejects idempotency-key reuse with different event data", async () => {
  const db = createDb();
  await appendAgentOrchestrationEvent({ ...base, db });
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, status: "completed"
  }), /Idempotency key conflict/);
});

test("uses optimistic sequence control and refuses stale writes", async () => {
  const db = createDb();
  await appendAgentOrchestrationEvent({ ...base, db });
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, status: "blocked", idempotencyKey: "event:stale", expectedSequence: 0,
    cryptoProvider: { randomUUID: () => "00000000-0000-4000-8000-000000000002" }
  }), /was not accepted/);
  const result = await listAgentOrchestrationEvents({ db, planId: "plan-001" });
  assert.equal(result.version, 1);
});

test("rejects invalid event shape and unknown task targets", async () => {
  const db = createDb();
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, type: "task_status_changed", taskId: null
  }), /require a task ID/);
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, type: "task_status_changed", taskId: "missing",
    idempotencyKey: "event:missing"
  }), /target does not exist/);
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, type: "progress_note", status: "running",
    idempotencyKey: "event:note"
  }), /cannot change/);
});

test("rejects illegal transitions before persisting them", async () => {
  const db = createDb();
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, status: "completed", idempotencyKey: "event:illegal-first"
  }), /Illegal orchestration status transition from planned to completed/);
  const started = await appendAgentOrchestrationEvent({ ...base, db });
  assert.equal(started.event.status, "running");
  await appendAgentOrchestrationEvent({
    ...base, db, status: "completed", expectedSequence: 1,
    idempotencyKey: "event:completed",
    cryptoProvider: { randomUUID: () => "00000000-0000-4000-8000-000000000002" }
  });
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, status: "running", expectedSequence: 2,
    idempotencyKey: "event:restart-after-completion",
    cryptoProvider: { randomUUID: () => "00000000-0000-4000-8000-000000000003" }
  }), /Illegal orchestration status transition from completed to running/);
});

test("validates task transitions against the task's own event history", async () => {
  const db = createDb();
  await assert.rejects(appendAgentOrchestrationEvent({
    ...base, db, type: "task_status_changed", taskId: "review",
    status: "completed", idempotencyKey: "event:review-completed"
  }), /Illegal orchestration status transition from owner_approval_required to completed/);
  const result = await appendAgentOrchestrationEvent({
    ...base, db, type: "task_status_changed", taskId: "diagnose",
    status: "running", idempotencyKey: "event:diagnose-running"
  });
  assert.equal(result.event.taskId, "diagnose");
});

test("lists an ordered read-only event stream", async () => {
  const db = createDb();
  await appendAgentOrchestrationEvent({ ...base, db });
  const second = await appendAgentOrchestrationEvent({
    ...base, db, type: "progress_note", status: null, taskId: null,
    reasonCode: "diagnostic_completed", idempotencyKey: "event:diagnostic",
    expectedSequence: 1, cryptoProvider: { randomUUID: () => "00000000-0000-4000-8000-000000000002" }
  });
  const result = await listAgentOrchestrationEvents({ db, planId: "plan-001" });
  assert.equal(second.event.sequence, 2);
  assert.equal(result.version, 2);
  assert.equal(result.readOnly, true);
});
