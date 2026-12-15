import migrationSql from "../migrations/0005_owner_companion_permission_storage.sql";
import { handleOwnerCompanionPermissionsRoute } from "../src/companion/owner-companion-permissions-route.js";

const RUN_PATH = "/__internal/nonprod-d1-test/run";
const EXPECTED_DATABASE_NAME = "vcs-owner-companion-nonprod";

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  let difference = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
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

  if (lines.length !== 0 || statements.length < 8) {
    throw new Error("The permission migration is incomplete or could not be parsed.");
  }
  return statements;
}

async function countRows(db, table) {
  const result = await db.prepare("SELECT COUNT(*) AS count FROM " + table).first();
  return Number(result?.count);
}

async function runRemoteSuite(db) {
  const statements = splitMigrationStatements(migrationSql);
  await db.batch(statements.map(statement => db.prepare(statement)));

  const schema = await db.prepare(`
    SELECT type, COUNT(*) AS count
    FROM sqlite_master
    WHERE (type = 'table' AND name IN (
      'owner_companion_permission_grants',
      'owner_companion_audit_log'
    ))
    OR (type = 'index' AND name IN (
      'idx_owner_companion_permission_grants_updated',
      'idx_owner_companion_audit_log_created',
      'idx_owner_companion_audit_log_capability',
      'idx_owner_companion_audit_log_correlation'
    ))
    OR (type = 'trigger' AND name IN (
      'owner_companion_audit_log_block_update',
      'owner_companion_audit_log_block_delete'
    ))
    GROUP BY type
  `).all();

  const counts = Object.fromEntries((schema.results || []).map(row => [row.type, Number(row.count)]));
  if (counts.table !== 2 || counts.index !== 4 || counts.trigger !== 2) {
    throw new Error("Remote migration schema verification failed.");
  }

  const grantRows = await countRows(db, "owner_companion_permission_grants");
  const auditRows = await countRows(db, "owner_companion_audit_log");
  if (grantRows !== 0 || auditRows !== 0) {
    throw new Error("The non-production permission tables were not empty before the test.");
  }

  const grantTable = "__vcs_remote_batch_probe_grants";
  const auditTable = "__vcs_remote_batch_probe_audit";
  const trigger = "__vcs_remote_batch_probe_fail_audit";

  await db.prepare("DROP TRIGGER IF EXISTS " + trigger).run();
  await db.prepare("DROP TABLE IF EXISTS " + auditTable).run();
  await db.prepare("DROP TABLE IF EXISTS " + grantTable).run();

  let rollbackVerified = false;
  let commitVerified = false;

  try {
    await db.prepare(
      "CREATE TABLE " + grantTable + " (id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL)"
    ).run();
    await db.prepare(
      "CREATE TABLE " + auditTable + " (id INTEGER PRIMARY KEY, event TEXT NOT NULL)"
    ).run();
    await db.prepare(`
      CREATE TRIGGER ${trigger}
      BEFORE INSERT ON ${auditTable}
      BEGIN
        SELECT RAISE(ABORT, 'forced remote audit failure');
      END;
    `).run();

    let batchFailed = false;
    try {
      await db.batch([
        db.prepare("INSERT INTO " + grantTable + " (id, enabled) VALUES (1, 1)"),
        db.prepare("INSERT INTO " + auditTable + " (id, event) VALUES (1, 'forced-failure')")
      ]);
    } catch {
      batchFailed = true;
    }

    const grantAfterFailure = await countRows(db, grantTable);
    const auditAfterFailure = await countRows(db, auditTable);
    rollbackVerified = batchFailed && grantAfterFailure === 0 && auditAfterFailure === 0;
    if (!rollbackVerified) {
      throw new Error("Remote D1 batch rollback verification failed.");
    }

    await db.prepare("DROP TRIGGER " + trigger).run();
    await db.batch([
      db.prepare("INSERT INTO " + grantTable + " (id, enabled) VALUES (2, 1)"),
      db.prepare("INSERT INTO " + auditTable + " (id, event) VALUES (2, 'committed')")
    ]);

    const grantAfterCommit = await countRows(db, grantTable);
    const auditAfterCommit = await countRows(db, auditTable);
    commitVerified = grantAfterCommit === 1 && auditAfterCommit === 1;
    if (!commitVerified) {
      throw new Error("Remote D1 batch commit verification failed.");
    }
  } finally {
    await db.prepare("DROP TRIGGER IF EXISTS " + trigger).run().catch(() => {});
    await db.prepare("DROP TABLE IF EXISTS " + auditTable).run().catch(() => {});
    await db.prepare("DROP TABLE IF EXISTS " + grantTable).run().catch(() => {});
  }

  const finalGrantRows = await countRows(db, "owner_companion_permission_grants");
  const finalAuditRows = await countRows(db, "owner_companion_audit_log");
  if (finalGrantRows !== 0 || finalAuditRows !== 0) {
    throw new Error("The permission schema contains unexpected test records.");
  }

  return {
    database: EXPECTED_DATABASE_NAME,
    migrationStatements: statements.length,
    schema: { tables: counts.table, indexes: counts.index, triggers: counts.trigger },
    batchAtomicity: { rollbackVerified, commitVerified },
    permissionRowsAfterTest: finalGrantRows,
    auditRowsAfterTest: finalAuditRows
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== RUN_PATH) return json({ error: "Not found." }, 404);
    if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

    const configuredToken = env?.D1_TEST_RUNNER_TOKEN;
    if (typeof configuredToken !== "string" || configuredToken.length < 48) {
      return json({ error: "Test runner is locked." }, 503);
    }
    if (!safeEqual(request.headers.get("Authorization"), "Bearer " + configuredToken)) {
      return json({ error: "Unauthorized." }, 401);
    }

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > 512) return json({ error: "Request too large." }, 413);

    let body;
    try {
      const raw = await request.text();
      if (raw.length > 512) return json({ error: "Request too large." }, 413);
      body = JSON.parse(raw);
    } catch {
      return json({ error: "Invalid request." }, 400);
    }

    if (
      !body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 2 ||
      body.operation !== "migration-and-atomicity-suite" ||
      body.confirmation !== "NONPROD_ONLY"
    ) {
      return json({ error: "Unsupported test operation." }, 400);
    }

    if (
      !env?.TEST_DB ||
      typeof env.TEST_DB.prepare !== "function" ||
      typeof env.TEST_DB.batch !== "function"
    ) {
      return json({ error: "Non-production D1 binding is unavailable." }, 503);
    }

    try {
      const result = await runRemoteSuite(env.TEST_DB);
      return json({ success: true, result });
    } catch {
      return json({ success: false, error: "Non-production D1 verification failed." }, 503);
    }
  }
};
