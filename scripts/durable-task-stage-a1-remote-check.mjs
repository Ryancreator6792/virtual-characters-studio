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

assert.ok(["preflight", "fresh-preflight", "verify"].includes(mode), "Mode must be preflight, fresh-preflight, or verify");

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

if (mode === "fresh-preflight") {
  // Fresh migration proof: accept only a genuinely empty application schema.
  // Cloudflare's internal _cf_KV table is excluded; all other objects fail closed.
  const objects = await query(`
    SELECT type, name
    FROM sqlite_schema
    WHERE name NOT LIKE 'sqlite_%'
      AND name NOT IN ('_cf_KV')
    ORDER BY type, name
  `);
  assert.deepEqual(objects, [],
    `Fresh migration proof requires an empty application schema. Found objects: ${JSON.stringify(objects)}. No writes performed.`);
  console.log("Fresh preflight passed: exact database identity verified and no application schema objects found. No writes performed.");
} else if (mode === "preflight") {
  // The rehearsal fixture must be a legacy-schema database, not an empty database.
  // This is intentionally stricter than accepting arbitrary existing schema.
  const objects = await query(`
    SELECT type, name
    FROM sqlite_schema
    WHERE name NOT LIKE 'sqlite_%'
      AND name NOT IN ('_cf_KV')
    ORDER BY type, name
  `);

  const objectNames = new Set(objects.map(item => item.name));
  const legacyTables = ["projects", "characters", "content", "agent_tasks"];
  const recoveryObjects = [
    "agent_task_events",
    "agent_task_outbox",
    "idx_agent_tasks_idempotency_scope_key",
    "idx_agent_tasks_recovery_due",
    "idx_agent_tasks_lease_expiry",
    "idx_agent_task_events_task_created",
    "idx_agent_task_events_correlation",
    "idx_agent_task_outbox_delivery",
    "idx_agent_task_outbox_task_created",
    "agent_task_events_block_update",
    "agent_task_events_block_delete"
  ];

  const missingLegacyTables = legacyTables.filter(name => !objectNames.has(name));
  assert.deepEqual(missingLegacyTables, [],
    `Refusing to rehearse against a database that does not match the reviewed legacy fixture. Missing tables: ${JSON.stringify(missingLegacyTables)}. No writes performed.`);

  const presentRecoveryObjects = recoveryObjects.filter(name => objectNames.has(name));
  const taskColumns = await query("PRAGMA table_info(agent_tasks)");
  const taskColumnNames = new Set(taskColumns.map(column => column.name));
  const recoveryColumns = [
    "idempotency_scope", "idempotency_key", "request_fingerprint",
    "lease_token", "lease_expires_at", "heartbeat_at", "lease_generation",
    "next_attempt_at", "recovery_state", "stage_key", "stage_version",
    "checkpoint_json"
  ];
  const presentRecoveryColumns = recoveryColumns.filter(name => taskColumnNames.has(name));
  const hasRecoveryArtifacts = presentRecoveryObjects.length > 0 || presentRecoveryColumns.length > 0;

  if (hasRecoveryArtifacts) {
    const completeRecoverySchema =
      presentRecoveryObjects.length === recoveryObjects.length &&
      presentRecoveryColumns.length === recoveryColumns.length;

    assert.fail(
      completeRecoverySchema
        ? `Stage A1 recovery schema is already present in this D1 (${recoveryObjects.length} supporting objects and ${recoveryColumns.length} recovery columns). Migration 0006 appears to have been applied already. Refusing to insert synthetic baseline rows or replay the migration. Use a separately provisioned, owner-approved legacy-only D1 for a fresh rehearsal. No writes performed.`
        : `D1 contains a partial Stage A1 recovery schema (${presentRecoveryObjects.length}/${recoveryObjects.length} supporting objects; ${presentRecoveryColumns.length}/${recoveryColumns.length} recovery columns). Refusing to initialize or repair it automatically. Perform a read-only schema review before any further action. No writes performed.`
    );
  }

  const unexpectedObjects = objects.filter(item => !legacyTables.includes(item.name));
  assert.deepEqual(unexpectedObjects, [],
    `Refusing to use a D1 that differs from the reviewed legacy fixture. Unexpected schema objects: ${JSON.stringify(unexpectedObjects)}. No writes performed.`);

  console.log("Preflight passed: exact reviewed legacy schema found; Migration 0006 artifacts are absent. No writes performed.");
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
