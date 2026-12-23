import assert from "node:assert/strict";

export const EXPECTED_DATABASE = Object.freeze({
  accountId: "a1e4daaab4f7530b73066d440323d390",
  databaseId: "4ff159ed-76cb-4d52-91dd-db882132db37",
  databaseName: "vcs-durable-task-stage-a1-nonprod"
});

export const MIGRATION_0016_OBJECTS = Object.freeze([
  "owner_manual_resume_authorizations",
  "idx_owner_manual_resume_authorizations_task",
  "owner_manual_resume_authorization_audit",
  "idx_owner_manual_resume_authorization_audit_auth",
  "owner_manual_resume_authorizations_identity_immutable",
  "owner_manual_resume_authorizations_status_transition_guard",
  "owner_manual_resume_authorization_audit_block_update",
  "owner_manual_resume_authorization_audit_block_delete"
]);

export const MIGRATION_0017_OBJECTS = Object.freeze([
  "idx_owner_manual_resume_audit_one_event_per_type",
  "owner_manual_resume_authorization_audit_validate_insert"
]);

// Retain the combined export for callers that need the complete expected schema.
export const MIGRATION_OBJECTS = Object.freeze([
  ...MIGRATION_0016_OBJECTS,
  ...MIGRATION_0017_OBJECTS
]);

export function assertReadOnlySql(sql) {
  const statement = String(sql).trim();
  assert.match(statement, /^(SELECT|PRAGMA)\b/i,
    "Read-only verifier permits SELECT and PRAGMA statements only");
  assert.ok(!statement.includes(";") && !statement.includes("--") && !statement.includes("/*"),
    "Read-only verifier permits exactly one comment-free statement");
}

export async function inspectMigrationSchema(query) {
  const objects = await query(`
    SELECT type, name, sql
    FROM sqlite_schema
    WHERE name IN (${MIGRATION_OBJECTS.map(name => "'" + name + "'").join(",")})
    ORDER BY type, name
  `);
  const names = new Set(objects.map(row => row.name));
  const presentBase = MIGRATION_0016_OBJECTS.filter(name => names.has(name));
  const presentExtension = MIGRATION_0017_OBJECTS.filter(name => names.has(name));
  const present = [...presentBase, ...presentExtension];

  if (present.length === 0) {
    const taskTables = await query(`
      SELECT name FROM sqlite_schema WHERE type='table' AND name='agent_tasks'
    `);
    assert.equal(taskTables.length, 1,
      "Target D1 does not contain the required agent_tasks base table; refusing to classify migration state");
    return {
      status: "not_applied",
      migration: "0016_and_0017",
      presentObjects: 0,
      expectedObjects: MIGRATION_OBJECTS.length
    };
  }

  assert.deepEqual(presentBase, MIGRATION_0016_OBJECTS,
    `Migration 0016 schema is partial or inconsistent (${presentBase.length}/${MIGRATION_0016_OBJECTS.length} expected objects). No writes performed.`);

  assert.ok(presentExtension.length === 0 || presentExtension.length === MIGRATION_0017_OBJECTS.length,
    `Migration 0017 schema is partial or inconsistent (${presentExtension.length}/${MIGRATION_0017_OBJECTS.length} expected objects). No writes performed.`);

  const authorizationColumns = await query("PRAGMA table_info(owner_manual_resume_authorizations)");
  const auditColumns = await query("PRAGMA table_info(owner_manual_resume_authorization_audit)");
  const expectedAuthorizationColumns = [
    "authorization_id", "owner_id", "task_id", "scope", "inspection_digest",
    "issued_at", "expires_at", "revoked_at", "consumed_at", "consumed_by"
  ];
  const expectedAuditColumns = [
    "event_id", "authorization_id", "owner_id", "task_id",
    "inspection_digest", "event_type", "event_at"
  ];
  assert.deepEqual(authorizationColumns.map(row => row.name), expectedAuthorizationColumns,
    "Migration 0016 authorization table columns do not match the reviewed schema");
  assert.deepEqual(auditColumns.map(row => row.name), expectedAuditColumns,
    "Migration 0016 audit table columns do not match the reviewed schema");

  const authorizationForeignKeys = await query("PRAGMA foreign_key_list(owner_manual_resume_authorizations)");
  const auditForeignKeys = await query("PRAGMA foreign_key_list(owner_manual_resume_authorization_audit)");
  assert.ok(authorizationForeignKeys.some(row =>
    row.table === "agent_tasks" && row.from === "task_id" && row.to === "id"),
  "Authorization task foreign key is missing");
  assert.ok(auditForeignKeys.some(row =>
    row.table === "owner_manual_resume_authorizations" &&
    row.from === "authorization_id" && row.to === "authorization_id"),
  "Audit authorization foreign key is missing");
  assert.ok(auditForeignKeys.some(row =>
    row.table === "agent_tasks" && row.from === "task_id" && row.to === "id"),
  "Audit task foreign key is missing");

  const triggerSql = new Map(objects.filter(row => row.type === "trigger").map(row => [row.name, row.sql ?? ""]));
  const triggerRequirements = [
    ["owner_manual_resume_authorizations_identity_immutable", "Manual resume authorization identity is immutable"],
    ["owner_manual_resume_authorizations_status_transition_guard", presentExtension.length === MIGRATION_0017_OBJECTS.length ? "Invalid or out-of-window manual resume authorization transition" : "Invalid manual resume authorization transition"],
    ["owner_manual_resume_authorization_audit_block_update", "Manual resume authorization audit is append-only"],
    ["owner_manual_resume_authorization_audit_block_delete", "Manual resume authorization audit is append-only"]
  ];
  for (const [name, message] of triggerRequirements) {
    const sql = triggerSql.get(name) ?? "";
    assert.ok(sql.includes("RAISE(ABORT") && sql.includes(message),
      `Migration 0016/0017 trigger definition is incomplete: ${name}`);
  }

  if (presentExtension.length === MIGRATION_0017_OBJECTS.length) {
    const indexSql = objects.find(row =>
      row.name === "idx_owner_manual_resume_audit_one_event_per_type")?.sql ?? "";
    assert.match(indexSql, /^CREATE UNIQUE INDEX\b/i,
      "Migration 0017 lifecycle receipt index must be unique");

    const auditValidationSql = triggerSql.get("owner_manual_resume_authorization_audit_validate_insert") ?? "";
    assert.ok(
      auditValidationSql.includes("RAISE(ABORT") &&
      auditValidationSql.includes("Manual resume audit receipt does not match authorization lifecycle state"),
      "Migration 0017 audit receipt validation trigger is incomplete"
    );

    return {
      status: "applied",
      migration: "0017",
      presentObjects: MIGRATION_OBJECTS.length,
      expectedObjects: MIGRATION_OBJECTS.length
    };
  }

  return {
    status: "applied",
    migration: "0016",
    presentObjects: MIGRATION_0016_OBJECTS.length,
    expectedObjects: MIGRATION_OBJECTS.length
  };
}

export function planMigrationApplication(state) {
  assert.ok(state && typeof state === "object", "Migration state must be an object");
  assert.equal(state.readOnly, true, "Migration planning requires read-only evidence");
  assert.equal(state.writesPerformed, false, "Preflight must not have performed writes");
  assert.equal(state.workerDeployed, false, "Preflight must not have deployed a Worker");

  if (state.status === "not_applied" &&
      state.migration === "0016_and_0017" &&
      state.presentObjects === 0 &&
      state.expectedObjects === MIGRATION_OBJECTS.length) {
    return Object.freeze({ apply0016: true, apply0017: true, state: "clean" });
  }

  if (state.status === "applied" &&
      state.migration === "0016" &&
      state.presentObjects === MIGRATION_0016_OBJECTS.length &&
      state.expectedObjects === MIGRATION_OBJECTS.length) {
    return Object.freeze({ apply0016: false, apply0017: true, state: "migration_0016_only" });
  }

  if (state.status === "applied" &&
      state.migration === "0017" &&
      state.presentObjects === MIGRATION_OBJECTS.length &&
      state.expectedObjects === MIGRATION_OBJECTS.length) {
    return Object.freeze({ apply0016: false, apply0017: false, state: "complete" });
  }

  assert.fail("Unexpected or partial ordered Migration 0016/0017 state; refusing all writes");
}

async function main() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const databaseId = process.env.D1_DATABASE_ID;
  const expectedName = process.env.EXPECTED_DATABASE_NAME;
  const token = process.env.CLOUDFLARE_D1_TEST_TOKEN;

  assert.equal(accountId, EXPECTED_DATABASE.accountId, "Unexpected Cloudflare account; refusing to query");
  assert.equal(databaseId, EXPECTED_DATABASE.databaseId, "Unexpected D1 UUID; refusing to query");
  assert.equal(expectedName, EXPECTED_DATABASE.databaseName, "Unexpected D1 name; refusing to query");
  assert.ok(token, "CLOUDFLARE_D1_TEST_TOKEN is required");

  const apiBase = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}`;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  async function api(path = "", init = {}) {
    const response = await fetch(`${apiBase}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) }
    });
    const payload = await response.json();
    assert.equal(response.ok, true,
      `Cloudflare API HTTP ${response.status}: ${JSON.stringify(payload.errors ?? [])}`);
    assert.equal(payload.success, true,
      `Cloudflare API returned success=false: ${JSON.stringify(payload.errors ?? [])}`);
    return payload;
  }

  const identity = await api("");
  assert.equal(identity.result?.name, expectedName, "D1 database name mismatch");
  assert.equal(identity.result?.uuid, databaseId, "D1 database UUID mismatch");

  async function query(sql) {
    assertReadOnlySql(sql);
    const payload = await api("/query", {
      method: "POST",
      body: JSON.stringify({ sql })
    });
    const first = Array.isArray(payload.result) ? payload.result[0] : payload.result;
    assert.ok(first, "D1 query response did not include a result");
    return first.results ?? [];
  }

  const state = await inspectMigrationSchema(query);
  console.log(JSON.stringify({
    database: expectedName,
    databaseId,
    migrations: ["0016_manual_resume_authorization.sql", "0017_manual_resume_audit_invariants.sql"],
    ...state,
    readOnly: true,
    writesPerformed: false,
    workerDeployed: false
  }));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
