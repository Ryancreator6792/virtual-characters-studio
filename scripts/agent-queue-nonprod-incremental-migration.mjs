import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

export const EXPECTED_DATABASE = Object.freeze({
  accountId: "a1e4daaab4f7530b73066d440323d390",
  databaseId: "436b1bbd-a360-40f4-9777-eb7c550e0c61",
  databaseName: "vcs-agent-queue-nonprod"
});

export const PRIOR_MIGRATIONS = Object.freeze([
  "0000_create_agent_task_legacy_baseline.sql",
  "0006_durable_agent_task_recovery.sql",
  "0007_durable_agent_task_queue_inbox.sql"
]);
export const REQUIRED_MIGRATION = "0008_monotonic_queue_inbox_heartbeats.sql";

export function assertExpectedMigrationLedger(names, mode) {
  const expected = mode === "preflight" ? PRIOR_MIGRATIONS : [...PRIOR_MIGRATIONS, REQUIRED_MIGRATION];
  assert.deepEqual([...names].sort(), [...expected].sort(),
    `Unexpected Nonprod migration ledger for ${mode}; refusing to continue. Expected ${JSON.stringify(expected)}, received ${JSON.stringify(names)}`);
}

export function assertHeartbeatColumn(columns, mode) {
  const present = columns.some(column => column.name === "heartbeat_at");
  assert.equal(present, mode === "verify",
    mode === "preflight"
      ? "heartbeat_at already exists although migration 0008 is not recorded; refusing to apply"
      : "Migration 0008 did not create agent_task_queue_inbox.heartbeat_at");
}

async function main() {
  const mode = process.argv[2];
  const token = process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN;
  assert.ok(token, "CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN is required");
  assert.ok(["preflight", "verify"].includes(mode), "Mode must be preflight or verify");

  const apiBase = `https://api.cloudflare.com/client/v4/accounts/${EXPECTED_DATABASE.accountId}/d1/database/${EXPECTED_DATABASE.databaseId}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  async function api(path, init = {}) {
    const response = await fetch(`${apiBase}${path}`, {
      ...init, headers: { ...headers, ...(init.headers ?? {}) }
    });
    const payload = await response.json();
    assert.equal(response.ok, true, `Cloudflare API HTTP ${response.status}: ${JSON.stringify(payload.errors ?? [])}`);
    assert.equal(payload.success, true, `Cloudflare API success=false: ${JSON.stringify(payload.errors ?? [])}`);
    return payload;
  }

  async function query(sql) {
    const payload = await api("/query", { method: "POST", body: JSON.stringify({ sql }) });
    const first = Array.isArray(payload.result) ? payload.result[0] : payload.result;
    assert.ok(first, "D1 query response did not include a result");
    return first.results ?? [];
  }

  const identity = await api("");
  assert.equal(identity.result?.name, EXPECTED_DATABASE.databaseName, "D1 database name mismatch");
  assert.equal(identity.result?.uuid, EXPECTED_DATABASE.databaseId, "D1 database UUID mismatch");
  console.log("Exact Nonprod D1 identity verified.");

  const ledger = await query("SELECT name FROM d1_migrations ORDER BY name");
  assertExpectedMigrationLedger(ledger.map(row => row.name), mode);
  const inboxColumns = await query("PRAGMA table_info(agent_task_queue_inbox)");
  assert.ok(inboxColumns.length > 0, "agent_task_queue_inbox table is missing");
  assertHeartbeatColumn(inboxColumns, mode);

  if (mode === "preflight") {
    console.log("Incremental migration preflight passed: only migration 0008 is pending; heartbeat_at is absent; no writes performed.");
    return;
  }

  const foreignKeyViolations = await query("PRAGMA foreign_key_check");
  assert.equal(foreignKeyViolations.length, 0, "Foreign-key check failed after migration");
  console.log("Incremental migration verification passed: migration 0008 is recorded and heartbeat_at exists.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
