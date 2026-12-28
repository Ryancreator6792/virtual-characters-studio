import test from "node:test";
import assert from "node:assert/strict";
import { getOwnerManualResumeDispatchOverview } from "../src/agents/owner-manual-resume-dispatch-overview.js";

const NOW = "2026-12-28T10:00:00.000Z";
function row(overrides = {}) {
  return { task_id: 73, delivery_state: "pending", attempt_count: 0,
    available_at: "2026-12-28T09:59:00.000Z", created_at: "2026-12-28T09:58:00.000Z",
    delivered_at: null, agent_role: "system_observer", task_type: "system_health_check",
    status: "queued", recovery_state: "ready", ...overrides };
}
function database(summaryRows, itemRows, statements = []) {
  let query = 0;
  return { prepare(sql) {
    statements.push(sql); query += 1;
    return {
      bind(...values) {
        assert.equal(values.length, 1);
        assert.ok(Number.isSafeInteger(values[0]) && values[0] >= 2);
        return { async all() { return { results: itemRows }; } };
      },
      async all() { return { results: summaryRows }; }
    };
  } };
}

test("returns bounded dispatch counts and privacy-minimized items", async () => {
  const statements = [];
  const db = database([
    { delivery_state: "pending", item_count: 2 },
    { delivery_state: "delivered", item_count: 4 },
    { delivery_state: "dead_letter", item_count: 1 }
  ], [
    row(),
    row({ task_id: 72, delivery_state: "delivered", attempt_count: 1, delivered_at: "2026-12-28T09:59:30.000Z" }),
    row({ task_id: 71 })
  ], statements);
  const report = await getOwnerManualResumeDispatchOverview({ db, limit: 2, now: NOW });
  assert.equal(report.observedAt, NOW);
  assert.equal(report.source, "agent_task_events + agent_task_outbox + agent_tasks");
  assert.equal(report.totalCount, 7);
  assert.deepEqual(report.counts, { pending: 2, delivering: 0, delivered: 4, deadLetter: 1 });
  assert.equal(report.returnedItems, 2);
  assert.equal(report.hasMore, true);
  assert.equal(report.items[0].taskId, 73);
  assert.equal(report.items[1].deliveryState, "delivered");
  assert.equal(report.safety.readOnly, true);
  assert.equal(report.safety.databaseWrites, false);
  assert.equal(report.safety.queuePublication, false);
  assert.equal(report.safety.taskExecution, false);
  assert.equal(report.safety.providerCalls, false);
  assert.equal(report.safety.sensitiveIdentifiersOmitted, true);
  const serialized = JSON.stringify(report);
  for (const forbidden of ["eventId", "authorizationId", "payload_json", "dedupe_key", "lease_token", "request_fingerprint"]) {
    assert.equal(serialized.includes(forbidden), false);
  }
  assert.equal(statements.length, 2);
  assert.match(statements[0], /owner_manual_resume_committed/);
  assert.match(statements[1], /delivery_state/);
  assert.doesNotMatch(statements.join("\n"), /payload_json|dedupe_key|lease_token|correlation_id/);
});

test("returns zeroed counts for an empty dispatch history", async () => {
  const report = await getOwnerManualResumeDispatchOverview({ db: database([], []), now: NOW });
  assert.equal(report.totalCount, 0);
  assert.deepEqual(report.counts, { pending: 0, delivering: 0, delivered: 0, deadLetter: 0 });
  assert.deepEqual(report.items, []);
  assert.equal(report.hasMore, false);
});

test("rejects malformed summary and item rows", async () => {
  await assert.rejects(
    getOwnerManualResumeDispatchOverview({ db: database([{ delivery_state: "unknown", item_count: 1 }], []), now: NOW }),
    /summary contains invalid data/
  );
  await assert.rejects(
    getOwnerManualResumeDispatchOverview({ db: database([], [row({ delivery_state: "unknown" })]), now: NOW }),
    /rows contain invalid data/
  );
});

test("validates database, limits, and observation timestamp", async () => {
  await assert.rejects(getOwnerManualResumeDispatchOverview({ db: null }), /D1 database/);
  await assert.rejects(getOwnerManualResumeDispatchOverview({ db: database([], []), limit: 0 }), /limit must be between/);
  await assert.rejects(getOwnerManualResumeDispatchOverview({ db: database([], []), now: "invalid" }), /valid timestamp/);
});

test("fails closed when either read query is unavailable", async () => {
  let calls = 0;
  const db = { prepare() {
    calls += 1;
    return {
      async all() { if (calls === 2) throw new Error("simulated failure"); return { results: [] }; },
      bind() { return { async all() { throw new Error("simulated failure"); } }; }
    };
  } };
  await assert.rejects(
    getOwnerManualResumeDispatchOverview({ db, now: NOW }),
    /overview query failed/
  );
});
