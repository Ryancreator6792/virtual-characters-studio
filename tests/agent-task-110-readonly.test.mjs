import test from "node:test";
import assert from "node:assert/strict";
import { inspectTask110ReadOnly } from "../scripts/inspect-agent-task-110-readonly.mjs";

const validTask = {
  id: 110, agent_role: "system_observer", task_type: "agent_registry_snapshot",
  input_data: JSON.stringify({
    requestedBy: "github_actions_recovery_smoke",
    purpose: "controlled_expired_lease_recovery_candidate",
    runId: "52709930000"
  }),
  status: "queued", attempts: 1, recovery_state: "retry_wait",
  lease_token: null, lease_expires_at: null, lease_generation: 2,
  recovery_transition_id: null,
  next_attempt_at: "2026-12-30T08:15:42.223Z",
  idempotency_scope: "nonprod-expired-lease-recovery-smoke-v1",
  idempotency_key: "candidate:52709930000"
};

function createFetch({ task = validTask, queryFailure = null, audit = [{
  event_id: "a1100000000000000000000000000001",
  agent_id: "system_observer", stage: "recover",
  decision: "reclaim_ready",
  reason_code: "expired_lease_requires_side_effect_journal_and_retry_policy"
}], effectCount = 0 } = {}) {
  const calls = [];
  return {
    calls,
    fetchImpl: async (url, options = {}) => {
      calls.push({ url: String(url), method: options.method || "GET", body: options.body });
      let result;
      if (String(url).endsWith("/d1/database/436b1bbd-a360-40f4-9777-eb7c550e0c61")) {
        result = { uuid: "436b1bbd-a360-40f4-9777-eb7c550e0c61", name: "vcs-agent-queue-nonprod" };
      } else {
        if (queryFailure) {
          return {
            ok: false, status: 400,
            json: async () => ({
              success: false,
              errors: [{ code: 7500, message: queryFailure }],
              messages: []
            })
          };
        }
        const sql = JSON.parse(options.body).sql;
        if (sql.includes("FROM agent_tasks")) result = [{ success: true, results: [task] }];
        else if (sql.includes("FROM agent_task_recovery_audit")) result = [{ success: true, results: audit }];
        else result = [{ success: true, results: [{ effect_count: effectCount }] }];
      }
      return { ok: true, json: async () => ({ success: true, result }) };
    }
  };
}

test("requires exact confirmation before any network request", async () => {
  let calls = 0;
  await assert.rejects(() => inspectTask110ReadOnly({
    token: "test", confirmation: "RUN_NONPROD_EXPIRED_LEASE_RECOVERY_SMOKE",
    fetchImpl: async () => { calls += 1; }
  }), /confirmation is missing/);
  assert.equal(calls, 0);
});

test("verifies Task110 without any D1 write or Queue API call", async () => {
  const mock = createFetch();
  const result = await inspectTask110ReadOnly({
    token: "test", confirmation: "READ_ONLY_TASK110_IDENTITY",
    fetchImpl: mock.fetchImpl, clock: () => new Date("2026-12-30T09:00:00.000Z")
  });
  assert.equal(result.task.id, 110);
  assert.equal(result.task.retryDue, true);
  assert.equal(result.effectCount, 0);
  assert.equal(result.safety.d1Writes, false);
  assert.equal(result.safety.queueApiCalls, false);
  assert.equal(mock.calls.filter(call => call.url.endsWith("/query")).length, 3);
  assert.ok(mock.calls.every(call => call.method === "GET" ||
    (call.method === "POST" && call.url.endsWith("/query"))));
  assert.ok(mock.calls.every(call => !/queues|messages|purge|dlq/i.test(call.url)));
  assert.ok(mock.calls.filter(call => call.url.endsWith("/query")).every(call =>
    /^\s*SELECT\b/i.test(JSON.parse(call.body).sql)));
});

test("reports exact observed identity fields and fails closed when they differ", async () => {
  const mock = createFetch({ task: { ...validTask, task_type: "episode_outline_draft" } });
  await assert.rejects(() => inspectTask110ReadOnly({
    token: "test", confirmation: "READ_ONLY_TASK110_IDENTITY",
    fetchImpl: mock.fetchImpl
  }), error => {
    assert.match(error.message, /identity mismatch/);
    assert.match(error.message, /episode_outline_draft/);
    assert.match(error.message, /agent_registry_snapshot/);
    assert.match(error.message, /observed/);
    return true;
  });
  assert.equal(mock.calls.filter(call => call.url.endsWith("/query")).length, 1);
  assert.ok(mock.calls.every(call => !/queues|messages|purge|dlq/i.test(call.url)));
});

test("keeps the creator run identity separate from the recovery diagnostic run identity", async () => {
  const mock = createFetch({ task: { ...validTask, idempotency_key: "candidate:52735509152" } });
  await assert.rejects(() => inspectTask110ReadOnly({
    token: "test", confirmation: "READ_ONLY_TASK110_IDENTITY",
    fetchImpl: mock.fetchImpl
  }), /identity mismatch/);
  assert.equal(mock.calls.filter(call => call.url.endsWith("/query")).length, 1);
});

test("reports exact Task110 input provenance fields on mismatch without further reads", async () => {
  const observedInput = {
    requestedBy: "github_actions_recovery_smoke",
    purpose: "controlled_expired_lease_recovery_candidate",
    runId: "52735509152"
  };
  const mock = createFetch({
    task: { ...validTask, input_data: JSON.stringify(observedInput) }
  });
  await assert.rejects(() => inspectTask110ReadOnly({
    token: "test", confirmation: "READ_ONLY_TASK110_IDENTITY",
    fetchImpl: mock.fetchImpl
  }), error => {
    assert.match(error.message, /input provenance mismatch/);
    assert.match(error.message, /52709930000/);
    assert.match(error.message, /52735509152/);
    assert.match(error.message, /expected/);
    assert.match(error.message, /observed/);
    return true;
  });
  assert.equal(mock.calls.filter(call => call.url.endsWith("/query")).length, 1);
  assert.ok(mock.calls.every(call => !/queues|messages|purge|dlq/i.test(call.url)));
});

test("fails closed when Task110 has any effect journal entry", async () => {
  const mock = createFetch({ effectCount: 1 });
  await assert.rejects(() => inspectTask110ReadOnly({
    token: "test", confirmation: "READ_ONLY_TASK110_IDENTITY",
    fetchImpl: mock.fetchImpl
  }), /effect journal entries/);
});


test("surfaces sanitized Cloudflare D1 query errors without retrying or mutating", async () => {
  const mock = createFetch({ queryFailure: "D1_COLUMN_NOTFOUND: no such column: missing_field" });
  await assert.rejects(() => inspectTask110ReadOnly({
    token: "test", confirmation: "READ_ONLY_TASK110_IDENTITY",
    fetchImpl: mock.fetchImpl
  }), error => {
    assert.match(error.message, /HTTP 400/);
    assert.match(error.message, /D1_COLUMN_NOTFOUND/);
    assert.match(error.message, /\/query/);
    return true;
  });
  assert.equal(mock.calls.filter(call => call.url.endsWith("/query")).length, 1);
  assert.ok(mock.calls.every(call => call.method === "GET" ||
    (call.method === "POST" && call.url.endsWith("/query"))));
  assert.ok(mock.calls.every(call => !/queues|messages|purge|dlq/i.test(call.url)));
});
