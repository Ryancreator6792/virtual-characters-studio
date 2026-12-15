import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import {
  handleOwnerCompanionPermissionsRoute
} from "../src/companion/owner-companion-permissions-route.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/permissions";

function makeRequest({ capability = "project_metadata_write", enabled, expectedRevision }) {
  return new Request("https://vcs.example.workers.dev" + PATH, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ capability, enabled, expectedRevision })
  });
}

function makeAccess() {
  return {
    async getIdentity() {
      return { email: OWNER_EMAIL };
    }
  };
}

function splitMigrationStatements(sql) {
  const statements = [];
  let lines = [];
  let inTrigger = false;

  for (const line of sql.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("--")) continue;

    if (trimmed.startsWith("CREATE TRIGGER")) inTrigger = true;
    lines.push(line);

    if (inTrigger ? trimmed === "END;" : trimmed.endsWith(";")) {
      statements.push(lines.join("\n").trim().replace(/;$/, ""));
      lines = [];
      inTrigger = false;
    }
  }

  assert.equal(lines.length, 0, "Migration parser found an incomplete SQL statement.");
  return statements;
}

async function submitPermissionChange(DB, { enabled, expectedRevision }) {
  return handleOwnerCompanionPermissionsRoute(
    makeRequest({ enabled, expectedRevision }),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      OWNER_COMPANION_PERMISSION_WRITES_ENABLED: "true",
      DB
    },
    makeAccess()
  );
}

async function getGrant(DB) {
  return DB.prepare(
    "SELECT enabled, revision, updated_at FROM owner_companion_permission_grants WHERE owner_id = 'owner' AND capability = ?"
  ).bind("project_metadata_write").first();
}

async function getAuditCount(DB) {
  const row = await DB.prepare(
    "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = ?"
  ).bind("project_metadata_write").first();
  return row.count;
}

test("real local D1 batch commits grant and audit together and rolls both back on audit failures", async () => {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "",
    compatibilityDate: "2026-12-15",
    d1Databases: { DB: "owner-companion-permission-integration" }
  }));

  try {
    const DB = await miniflare.getD1Database("DB");
    const migration = await readFile(
      new URL("../migrations/0005_owner_companion_permission_storage.sql", import.meta.url),
      "utf8"
    );
    const migrationStatements = splitMigrationStatements(migration);
    assert.ok(migrationStatements.length >= 8, "Expected the full permission storage migration.");
    await DB.batch(migrationStatements.map(statement => DB.prepare(statement)));

    // Case 1: the audit insert itself fails. The preceding grant insert must roll back.
    await DB.prepare(`
      CREATE TRIGGER fail_owner_companion_audit_insert
      BEFORE INSERT ON owner_companion_audit_log
      WHEN NEW.event_type IN ('permission_changed', 'permission_revoked')
      BEGIN
        SELECT RAISE(ABORT, 'forced audit insert failure');
      END;
    `).run();

    let response = await submitPermissionChange(DB, {
      enabled: true,
      expectedRevision: 0
    });
    assert.equal(response.status, 503);
    assert.equal(await getGrant(DB), null);
    assert.equal(await getAuditCount(DB), 0);

    await DB.exec("DROP TRIGGER fail_owner_companion_audit_insert");

    // Case 2: the conditional audit SELECT returns no row. The NOT NULL guard
    // must fail and force the entire D1 batch to roll back.
    await DB.prepare(`
      CREATE TRIGGER mismatch_grant_timestamp_after_insert
      AFTER INSERT ON owner_companion_permission_grants
      BEGIN
        UPDATE owner_companion_permission_grants
        SET updated_at = 'deliberately-mismatched'
        WHERE owner_id = NEW.owner_id AND capability = NEW.capability;
      END;
    `).run();

    response = await submitPermissionChange(DB, {
      enabled: true,
      expectedRevision: 0
    });
    assert.equal(response.status, 503);
    assert.equal(await getGrant(DB), null);
    assert.equal(await getAuditCount(DB), 0);

    await DB.exec("DROP TRIGGER mismatch_grant_timestamp_after_insert");

    // Case 3: normal grant and audit insertion commit together.
    response = await submitPermissionChange(DB, {
      enabled: true,
      expectedRevision: 0
    });
    const successBody = await response.json();
    assert.equal(response.status, 200);
    assert.equal(successBody.audit.recorded, true);
    assert.deepEqual(
      { enabled: (await getGrant(DB)).enabled, revision: (await getGrant(DB)).revision },
      { enabled: 1, revision: 1 }
    );
    assert.equal(await getAuditCount(DB), 1);

    // A stale revision must not create another audit event or change the grant.
    response = await submitPermissionChange(DB, {
      enabled: false,
      expectedRevision: 0
    });
    assert.equal(response.status, 409);
    assert.equal((await getGrant(DB)).enabled, 1);
    assert.equal((await getGrant(DB)).revision, 1);
    assert.equal(await getAuditCount(DB), 1);

    // Case 4: an audit failure while updating an existing grant must preserve
    // the previous enabled state and revision.
    await DB.prepare(`
      CREATE TRIGGER fail_owner_companion_audit_update
      BEFORE INSERT ON owner_companion_audit_log
      WHEN NEW.event_type = 'permission_revoked'
      BEGIN
        SELECT RAISE(ABORT, 'forced audit update failure');
      END;
    `).run();

    response = await submitPermissionChange(DB, {
      enabled: false,
      expectedRevision: 1
    });
    assert.equal(response.status, 503);
    assert.equal((await getGrant(DB)).enabled, 1);
    assert.equal((await getGrant(DB)).revision, 1);
    assert.equal(await getAuditCount(DB), 1);

    await DB.exec("DROP TRIGGER fail_owner_companion_audit_update");

    // Case 5: revocation succeeds and its audit event is committed.
    response = await submitPermissionChange(DB, {
      enabled: false,
      expectedRevision: 1
    });
    const revokeBody = await response.json();
    assert.equal(response.status, 200);
    assert.equal(revokeBody.audit.recorded, true);
    assert.equal((await getGrant(DB)).enabled, 0);
    assert.equal((await getGrant(DB)).revision, 2);
    assert.equal(await getAuditCount(DB), 2);
  } finally {
    await miniflare.dispose();
  }
});

console.log("Owner Companion local D1 batch rollback integration tests passed.");
