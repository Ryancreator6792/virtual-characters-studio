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
})) {
  assert.ok(value, `${key} is required`);
}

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
  const payload = await api("/query", {
    method: "POST",
    body: JSON.stringify({ sql })
  });
  const first = Array.isArray(payload.result) ? payload.result[0] : payload.result;
  assert.ok(first, "D1 query response did not include a result");
  return first.results ?? [];
}

const identity = await api("");
assert.equal(identity.result?.name, expectedName, "D1 database name mismatch; refusing to continue");
assert.equal(identity.result?.uuid, databaseId, "D1 database UUID mismatch; refusing to continue");
console.log("Exact D1 name and UUID verified.");

if (mode === "preflight") {
  const objects = await query(`
    SELECT type, name
    FROM sqlite_schema
    WHERE name NOT LIKE 'sqlite_%'
      AND name NOT IN ('_cf_KV')
    ORDER BY type, name
  `);
  assert.equal(objects.length, 0,
    `Refusing to initialize a non-empty database. Found application schema objects: ${JSON.stringify(objects)}`);
  console.log("Preflight passed: database contains no application schema objects. Cloudflare-managed _cf_KV metadata was ignored; no writes performed.");
} else {
  const rows = await query(`
    SELECT id, agent_role, task_type, input_data, output_data, status, priority,
           attempts, error_message, created_at, started_at, completed_at,
           recovery_state, lease_generation, idempotency_key, next_attempt_at
    FROM agent_tasks ORDER BY id
  `);
  assert.equal(rows.length, 4, "Expected exactly four synthetic legacy task rows");
  assert.deepEqual(rows.map(row => row.id), [101, 102, 103, 104]);
  assert.deepEqual(rows.map(row => row.status), ["queued", "processing", "completed", "failed"]);
  assert.deepEqual(rows.map(row => row.recovery_state), ["legacy", "legacy", "legacy", "legacy"]);
  assert.deepEqual(rows.map(row => row.lease_generation), [0, 0, 0, 0]);
  assert.deepEqual(rows.map(row => row.idempotency_key), [null, null, null, null]);
  assert.deepEqual(rows.map(row => row.next_attempt_at), [null, null, null, null]);
  assert.equal(rows[2].output_data, '{"ok":true}');
  assert.equal(rows[3].error_message, "synthetic legacy failure");

  const objects = await query(`
    SELECT type, name FROM sqlite_schema
    WHERE name IN (
      'agent_task_events', 'agent_task_outbox',
      'idx_agent_tasks_idempotency_scope_key',
      'idx_agent_tasks_recovery_due',
      'idx_agent_tasks_lease_expiry',
      'idx_agent_task_events_task_created',
      'idx_agent_task_events_correlation',
      'idx_agent_task_outbox_delivery',
      'idx_agent_task_outbox_task_created',
      'agent_task_events_block_update',
      'agent_task_events_block_delete'
    )
  `);
  const names = new Set(objects.map(item => item.name));
  for (const name of [
    "agent_task_events", "agent_task_outbox",
    "idx_agent_tasks_idempotency_scope_key",
    "idx_agent_tasks_recovery_due", "idx_agent_tasks_lease_expiry",
    "idx_agent_task_events_task_created", "idx_agent_task_events_correlation",
    "idx_agent_task_outbox_delivery", "idx_agent_task_outbox_task_created",
    "agent_task_events_block_update", "agent_task_events_block_delete"
  ]) assert.ok(names.has(name), `Missing expected schema object: ${name}`);

  const fk = await query("PRAGMA foreign_key_check");
  assert.equal(fk.length, 0, "Foreign-key check failed");
  console.log("Remote verification passed: legacy rows/statuses preserved; recovery defaults and schema objects verified; foreign keys clean.");
}
