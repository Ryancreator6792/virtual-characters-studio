import test from "node:test";
import assert from "node:assert/strict";
import { runReadOnlyDiagnostic } from "../scripts/inspect-agent-queue-nonprod-recovery-readonly.mjs";

test("diagnostic rejects any run other than the known failed run before network access", async () => {
  let calls = 0;
  await assert.rejects(() => runReadOnlyDiagnostic({
    token: "test", confirmation: "READ_ONLY_NONPROD_RECOVERY_DIAGNOSTIC",
    runId: "52709930001", fetchImpl: async () => { calls += 1; }
  }), /locked to the failed run identity/);
  assert.equal(calls, 0);
});

test("diagnostic rejects missing confirmation before network access", async () => {
  let calls = 0;
  await assert.rejects(() => runReadOnlyDiagnostic({
    token: "test", confirmation: "RUN_NONPROD_EXPIRED_LEASE_RECOVERY_SMOKE",
    runId: "52709930000", fetchImpl: async () => { calls += 1; }
  }), /Read-only confirmation is missing/);
  assert.equal(calls, 0);
});

test("diagnostic uses no queue mutation, pull, acknowledgement, purge, or D1 write endpoints", async () => {
  const urls = [];
  const methods = [];
  const sqlStatements = [];
  const payload = async (url, options) => {
    if (url.endsWith("/d1/database/436b1bbd-a360-40f4-9777-eb7c550e0c61")) {
      return { uuid: "436b1bbd-a360-40f4-9777-eb7c550e0c61", name: "vcs-agent-queue-nonprod" };
    }
    if (url.endsWith("/queues/3cf20668c6ad4f439e8e245fc44b9d4e")) {
      return { queue_id: "3cf20668c6ad4f439e8e245fc44b9d4e", queue_name: "vcs-agent-task-dispatch-nonprod" };
    }
    if (url.includes("/d1/database/") && url.endsWith("/query")) {
      const sql = JSON.parse(options.body).sql;
      if (sql.includes("FROM agent_tasks")) {
        return [{ success: true, results: [
          { id: 901, idempotency_key: "candidate:52709930000", status: "queued" },
          { id: 902, idempotency_key: "trigger:52709930000", status: "completed" }
        ] }];
      }
      return [{ success: true, results: [] }];
    }
    if (url.endsWith("/metrics")) return { backlog_count: 0, backlog_bytes: 0, oldest_message_timestamp_ms: 0 };
    throw new Error("Unexpected endpoint: " + url);
  };
  await runReadOnlyDiagnostic({
    token: "test", confirmation: "READ_ONLY_NONPROD_RECOVERY_DIAGNOSTIC",
    runId: "52709930000", sleepImpl: async () => {},
    fetchImpl: async (url, options) => {
      urls.push(String(url)); methods.push(options.method || "GET");
      if (String(url).endsWith("/query")) sqlStatements.push(options.body && JSON.parse(options.body).sql);
      return { ok: true, json: async () => ({ success: true, result: await payload(String(url), options) }) };
    }
  });
  assert.equal(urls.filter(url => url.endsWith("/metrics")).length, 5);
  assert.equal(sqlStatements.length, 5);
  assert.ok(sqlStatements.every(sql => typeof sql === "string" && /^\s*SELECT\b/i.test(sql)));
  for (let i = 0; i < urls.length; i += 1) {
    if (urls[i].endsWith("/query")) assert.equal(methods[i], "POST");
    else assert.equal(methods[i], "GET");
    assert.doesNotMatch(urls[i], /messages|purge|dlq/i);
  }
});
