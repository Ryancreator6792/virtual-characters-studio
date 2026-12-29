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
  "0008_monotonic_queue_inbox_heartbeats.sql"
]);
export const REQUIRED_MIGRATION = "0009_durable_agent_task_effect_journal.sql";
export const REQUIRED_OBJECTS = Object.freeze([
  "agent_task_effects", "agent_task_effect_events",
  "idx_agent_task_effects_task_state", "idx_agent_task_effect_events_task_created",
  "agent_task_effects_identity_immutable", "agent_task_effects_valid_transition",
  "agent_task_effects_append_insert_event", "agent_task_effects_append_transition_event",
  "agent_task_effect_events_block_update", "agent_task_effect_events_block_delete"
]);

export function assertMigrationLedger(names, mode) {
  const expected = mode === "preflight" ? PRIOR_MIGRATIONS : [...PRIOR_MIGRATIONS, REQUIRED_MIGRATION];
  assert.deepEqual([...names].sort(), [...expected].sort(),
    `Unexpected Nonprod migration ledger for ${mode}; refusing to continue.`);
}
export function assertJournalObjects(names, mode) {
  const present = new Set(names);
  const expectedPresent = mode === "verify";
  for (const name of REQUIRED_OBJECTS) {
    assert.equal(present.has(name), expectedPresent,
      expectedPresent ? `Missing durable effect journal object: ${name}` :
        `Effect journal object already exists before migration: ${name}`);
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
    const response = await fetch(base + path, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });
    const payload = await response.json();
    assert.equal(response.ok && payload.success === true, true,
      `Cloudflare API request failed (HTTP ${response.status}).`);
    return payload.result;
  }
  async function query(sql) {
    const result = await api("/query", { method: "POST", body: JSON.stringify({ sql }) });
    const first = Array.isArray(result) ? result[0] : result;
    assert.ok(first, "D1 query response did not include a result");
    return first.results ?? [];
  }
  const identity = await api("");
  assert.equal(identity.name, DATABASE.databaseName, "D1 name mismatch");
  assert.equal(identity.uuid, DATABASE.databaseId, "D1 UUID mismatch");
  const ledger = await query("SELECT name FROM d1_migrations ORDER BY name");
  assertMigrationLedger(ledger.map(row => row.name), mode);
  const objects = await query("SELECT name FROM sqlite_schema WHERE name IN (" +
    REQUIRED_OBJECTS.map(name => "'" + name + "'").join(",") + ")");
  assertJournalObjects(objects.map(row => row.name), mode);
  if (mode === "preflight") {
    const effects = await query("SELECT COUNT(*) AS count FROM agent_task_effects");
    throw new Error("Preflight schema objects are absent but journal query unexpectedly succeeded.");
  }
  const counts = await query("SELECT (SELECT COUNT(*) FROM agent_task_effects) AS effects, " +
    "(SELECT COUNT(*) FROM agent_task_effect_events) AS events");
  assert.equal(counts[0]?.effects, 0, "Effect journal must start empty");
  assert.equal(counts[0]?.events, 0, "Effect event journal must start empty");
  const fk = await query("PRAGMA foreign_key_check");
  assert.equal(fk.length, 0, "Foreign-key check failed");
  console.log("Nonprod durable effect journal migration verified; existing task rows were not modified.");
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
