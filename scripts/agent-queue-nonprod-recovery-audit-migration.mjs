import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

export const DATABASE = Object.freeze({
  accountId: "a1e4daaab4f7530b73066d440323d390",
  databaseId: "436b1bbd-a360-40f4-9777-eb7c550e0c61",
  databaseName: "vcs-agent-queue-nonprod"
});
export const PRIOR_MIGRATIONS = Object.freeze([
  "0000_create_agent_task_legacy_baseline.sql",
  "0006_durable_agent_task_recovery.sql",
  "0007_durable_agent_task_queue_inbox.sql",
  "0008_monotonic_queue_inbox_heartbeats.sql",
  "0009_durable_agent_task_effect_journal.sql"
]);
export const REQUIRED_MIGRATIONS = Object.freeze([
  "0010_durable_task_recovery_audit.sql",
  "0011_atomic_recovery_audit_transition.sql"
]);
export const REQUIRED_OBJECTS = Object.freeze([
  "agent_task_recovery_audit",
  "idx_agent_task_recovery_audit_task_created",
  "idx_agent_task_recovery_audit_created",
  "agent_task_recovery_audit_block_update",
  "agent_task_recovery_audit_block_delete",
  "idx_agent_tasks_recovery_transition_id"
]);

export function assertMigrationLedger(names, mode) {
  const expected = mode === "preflight"
    ? PRIOR_MIGRATIONS
    : [...PRIOR_MIGRATIONS, ...REQUIRED_MIGRATIONS];
  assert.deepEqual([...names].sort(), [...expected].sort(),
    `Unexpected Nonprod migration ledger for ${mode}; refusing to continue.`);
}
export function assertRecoveryObjects(names, mode) {
  const present = new Set(names);
  const expectedPresent = mode === "verify";
  for (const name of REQUIRED_OBJECTS) {
    assert.equal(present.has(name), expectedPresent,
      expectedPresent ? `Missing recovery audit object: ${name}` :
        `Recovery audit object already exists before migration: ${name}`);
  }
}

async function main() {
  const mode = process.argv[2];
  const token = process.env.CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN;
  assert.ok(token, "CLOUDFLARE_AGENT_QUEUE_SMOKE_NONPROD_TOKEN is required");
  assert.ok(["preflight", "verify"].includes(mode), "Mode must be preflight or verify");
  const base = `https://api.cloudflare.com/client/v4/accounts/${DATABASE.accountId}/d1/database/${DATABASE.databaseId}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  async function api(path, init = {}) {
    const response = await fetch(base + path, {
      ...init, redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { ...headers, ...(init.headers ?? {}) }
    });
    const payload = await response.json();
    assert.equal(response.ok && payload.success === true, true,
      `Cloudflare API request failed (HTTP ${response.status}).`);
    return payload.result;
  }
  async function query(sql) {
    const result = await api("/query", { method: "POST", body: JSON.stringify({ sql }) });
    assert.ok(Array.isArray(result) && result.length === 1 && result[0]?.success === true,
      "D1 query response was incomplete.");
    return result[0].results ?? [];
  }
  const identity = await api("");
  assert.equal(identity.name, DATABASE.databaseName, "D1 name mismatch");
  assert.equal(identity.uuid, DATABASE.databaseId, "D1 UUID mismatch");
  const ledger = await query("SELECT name FROM d1_migrations ORDER BY name");
  assertMigrationLedger(ledger.map(row => row.name), mode);
  const objects = await query("SELECT name FROM sqlite_schema WHERE name IN (" +
    REQUIRED_OBJECTS.map(name => "'" + name + "'").join(",") + ")");
  assertRecoveryObjects(objects.map(row => row.name), mode);
  const columns = await query("PRAGMA table_info(agent_tasks)");
  const transitionColumnPresent = columns.some(column => column.name === "recovery_transition_id");
  assert.equal(transitionColumnPresent, mode === "verify",
    "Unexpected agent_tasks.recovery_transition_id state.");
  if (mode === "preflight") {
    const baseline = await query("SELECT id,status,recovery_state FROM agent_tasks WHERE id IN (101,102,103,104) ORDER BY id");
    assert.deepEqual(baseline, [
      {id:101,status:"queued",recovery_state:"legacy"},
      {id:102,status:"processing",recovery_state:"legacy"},
      {id:103,status:"completed",recovery_state:"legacy"},
      {id:104,status:"failed",recovery_state:"legacy"}
    ], "Synthetic Nonprod baseline differs; refusing to migrate.");
    console.log("Recovery audit migration preflight passed: exact Nonprod D1, migrations 0010-0011 pending, no writes performed.");
    return;
  }
  const audit = await query("SELECT COUNT(*) AS count FROM agent_task_recovery_audit");
  assert.equal(Number(audit[0]?.count), 0, "Recovery audit table must start empty.");
  const baseline = await query("SELECT id,status,recovery_state,recovery_transition_id FROM agent_tasks WHERE id IN (101,102,103,104) ORDER BY id");
  assert.deepEqual(baseline, [
    {id:101,status:"queued",recovery_state:"legacy",recovery_transition_id:null},
    {id:102,status:"processing",recovery_state:"legacy",recovery_transition_id:null},
    {id:103,status:"completed",recovery_state:"legacy",recovery_transition_id:null},
    {id:104,status:"failed",recovery_state:"legacy",recovery_transition_id:null}
  ], "Existing synthetic baseline tasks changed.");
  assert.equal((await query("PRAGMA foreign_key_check")).length, 0, "Foreign-key check failed.");
  console.log("Nonprod recovery audit schema verified; baseline tasks preserved; audit empty; no Worker or Queue operations performed.");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
