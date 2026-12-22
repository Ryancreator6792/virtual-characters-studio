import assert from "node:assert/strict";

const accountId = "a1e4daaab4f7530b73066d440323d390";
const databaseId = "f0c1976f-c4ac-4fc9-bd74-20450c85b465";
const expectedName = "vcs-durable-recovery-audit-proof-nonprod";
const token = process.env.CLOUDFLARE_DURABLE_RECOVERY_AUDIT_PROOF_TOKEN;
assert.ok(token, "Protected Nonprod D1 token is required");

const apiBase = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}`;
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
assert.equal(identity.result?.name, expectedName, "D1 database name mismatch; refusing to continue");
assert.equal(identity.result?.uuid, databaseId, "D1 database UUID mismatch; refusing to continue");

const baseline = await query(`
  SELECT id, agent_role, status FROM agent_tasks ORDER BY id
`);
assert.deepEqual(baseline.map(row => row.id), [101, 102, 103, 104],
  "Synthetic baseline task identity mismatch; refusing to write");
assert.ok(baseline.every(row => row.agent_role === "scriptwriter"),
  "Unexpected baseline agent role; refusing to write");

const observedAt = "2026-12-22T00:00:00.000Z";
const expected = [
  ["a1000000000000000000000000000001", 101, "scriptwriter", "dry_run", "skip", "task_not_recovery_eligible", observedAt],
  ["a1000000000000000000000000000002", 102, "scriptwriter", "dry_run", "defer", "lease_active", observedAt],
  ["a1000000000000000000000000000003", 103, "scriptwriter", "dry_run", "skip", "task_not_recovery_eligible", observedAt],
  ["a1000000000000000000000000000004", 104, "scriptwriter", "dry_run", "dead_letter", "recovery_failed_closed", observedAt]
];

const current = await query(`
  SELECT event_id, task_id, agent_id, stage, decision, reason_code, observed_at
  FROM agent_task_recovery_audit ORDER BY event_id
`);
const expectedSorted = [...expected].sort((a, b) => a[0].localeCompare(b[0]));
if (current.length === 0) {
  const values = expected.map(row => `('${row[0]}', ${row[1]}, '${row[2]}', '${row[3]}', '${row[4]}', '${row[5]}', '${row[6]}')`).join(",\n");
  await query(`
    INSERT INTO agent_task_recovery_audit
      (event_id, task_id, agent_id, stage, decision, reason_code, observed_at)
    VALUES ${values}
  `);
} else {
  assert.deepEqual(current.map(row => [
    row.event_id, row.task_id, row.agent_id, row.stage, row.decision, row.reason_code, row.observed_at
  ]), expectedSorted, "Audit table is not in the exact expected one-time test state; refusing further writes");
}

const persisted = await query(`
  SELECT event_id, task_id, agent_id, stage, decision, reason_code, observed_at
  FROM agent_task_recovery_audit ORDER BY event_id
`);
assert.deepEqual(persisted.map(row => [
  row.event_id, row.task_id, row.agent_id, row.stage, row.decision, row.reason_code, row.observed_at
]), expectedSorted, "Persisted audit rows did not match the four expected synthetic events");

const baselineAfter = await query("SELECT id, agent_role, status FROM agent_tasks ORDER BY id");
assert.deepEqual(baselineAfter, baseline, "Baseline task rows changed during audit persistence proof");
const fk = await query("PRAGMA foreign_key_check");
assert.equal(fk.length, 0, "Foreign-key check failed");

const triggers = await query(`
  SELECT name FROM sqlite_schema
  WHERE type = 'trigger' AND name IN (
    'agent_task_recovery_audit_block_update',
    'agent_task_recovery_audit_block_delete'
  ) ORDER BY name
`);
assert.deepEqual(triggers.map(row => row.name), [
  "agent_task_recovery_audit_block_delete",
  "agent_task_recovery_audit_block_update"
]);

console.log("PASS: exact dedicated Nonprod D1 verified; four synthetic audit rows persisted and read back; four baseline tasks unchanged; append-only triggers present; foreign keys clean.");
console.log("No recovery coordinator/executor, Worker, Queue, Cron, Production, provider, or paid operation was invoked.");
