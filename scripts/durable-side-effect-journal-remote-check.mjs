import assert from "node:assert/strict";

const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const databaseId = process.env.D1_DATABASE_ID;
const expectedName = process.env.EXPECTED_DATABASE_NAME;
const token = process.env.CLOUDFLARE_D1_TEST_TOKEN;
const mode = process.argv[2];

for (const [key, value] of Object.entries({
  CLOUDFLARE_ACCOUNT_ID: accountId,
  D1_DATABASE_ID: databaseId,
  EXPECTED_DATABASE_NAME: expectedName,
  CLOUDFLARE_D1_TEST_TOKEN: token
})) assert.ok(value, `${key} is required`);

assert.ok(["preflight", "verify"].includes(mode), "Mode must be preflight or verify");

const apiBase = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}`;
const headers = {
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json"
};

async function api(path, init = {}) {
  const response = await fetch(`${apiBase}${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) }
  });
  const payload = await response.json();
  assert.equal(response.ok, true, `Cloudflare API HTTP ${response.status}: ${JSON.stringify(payload.errors ?? [])}`);
  assert.equal(payload.success, true, `Cloudflare API returned success=false: ${JSON.stringify(payload.errors ?? [])}`);
  return payload;
}

async function query(sql) {
  const payload = await api("/query", { method: "POST", body: JSON.stringify({ sql }) });
  const first = Array.isArray(payload.result) ? payload.result[0] : payload.result;
  assert.ok(first, "D1 query response did not include a result");
  return first.results ?? [];
}

const identity = await api("");
assert.equal(identity.result?.name, expectedName, "D1 database name mismatch; refusing to continue");
assert.equal(identity.result?.uuid, databaseId, "D1 database UUID mismatch; refusing to continue");
console.log("Exact isolated Nonprod D1 name and UUID verified.");

const taskRows = await query("SELECT id, status FROM agent_tasks ORDER BY id");
assert.deepEqual(taskRows.map(row => row.id), [101, 102, 103, 104],
  "Expected the four reviewed synthetic Stage A1 task rows.");
assert.deepEqual(taskRows.map(row => row.status), ["queued", "processing", "completed", "failed"],
  "Legacy task statuses changed; refusing to continue.");

const expectedObjects = [
  "agent_task_effects", "agent_task_effect_events",
  "idx_agent_task_effects_task_state",
  "idx_agent_task_effect_events_task_created",
  "agent_task_effects_identity_immutable",
  "agent_task_effects_valid_transition",
  "agent_task_effects_append_insert_event",
  "agent_task_effects_append_transition_event",
  "agent_task_effect_events_block_update",
  "agent_task_effect_events_block_delete"
];

const present = await query(`
  SELECT name FROM sqlite_schema
  WHERE name IN (${expectedObjects.map(name => `'${name}'`).join(", ")})
`);
const presentNames = new Set(present.map(row => row.name));

if (mode === "preflight") {
  const alreadyPresent = expectedObjects.filter(name => presentNames.has(name));
  assert.deepEqual(alreadyPresent, [],
    `Migration 0008 objects already exist or are partially present: ${JSON.stringify(alreadyPresent)}. No writes performed.`);
  const existingEffects = await query("SELECT COUNT(*) AS count FROM sqlite_schema WHERE name = 'agent_task_effects'");
  assert.equal(existingEffects[0]?.count ?? 0, 0);
  console.log("Read-only preflight passed: Migration 0006 baseline and synthetic rows are present; Migration 0008 objects are absent. No writes performed.");
} else {
  const missing = expectedObjects.filter(name => !presentNames.has(name));
  assert.deepEqual(missing, [], `Migration 0008 is incomplete. Missing objects: ${JSON.stringify(missing)}`);
  const effects = await query("SELECT COUNT(*) AS count FROM agent_task_effects");
  const events = await query("SELECT COUNT(*) AS count FROM agent_task_effect_events");
  assert.equal(effects[0]?.count ?? -1, 0, "Expected no effect records after schema-only migration.");
  assert.equal(events[0]?.count ?? -1, 0, "Expected no effect events after schema-only migration.");
  const fk = await query("PRAGMA foreign_key_check");
  assert.equal(fk.length, 0, "Foreign-key check failed.");
  const after = await query("SELECT id, status FROM agent_tasks ORDER BY id");
  assert.deepEqual(after, taskRows, "Migration changed the synthetic legacy task rows.");
  console.log("Remote verification passed: all Migration 0008 objects present; legacy rows unchanged; empty journal; foreign keys clean.");
}
