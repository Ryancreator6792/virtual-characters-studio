import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  MIGRATION_OBJECTS,
  assertReadOnlySql,
  inspectMigrationSchema
} from "../scripts/manual-resume-authorization-d1-readonly-check.mjs";

const migration = fs.readFileSync(
  new URL("../migrations/0016_manual_resume_authorization.sql", import.meta.url),
  "utf8"
);

function fixture(applyMigration = false) {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE agent_tasks(id INTEGER PRIMARY KEY);");
  if (applyMigration) sqlite.exec(migration);
  const statements = [];
  const query = async sql => {
    assertReadOnlySql(sql);
    statements.push(sql);
    return sqlite.prepare(sql).all();
  };
  return { sqlite, query, statements };
}

test("reports Migration 0016 absent without attempting any write", async () => {
  const { sqlite, query, statements } = fixture(false);
  try {
    const result = await inspectMigrationSchema(query);
    assert.deepEqual(result, {
      status: "not_applied",
      presentObjects: 0,
      expectedObjects: MIGRATION_OBJECTS.length
    });
    assert.ok(statements.every(sql => /^(SELECT|PRAGMA)\b/i.test(sql.trim())));
  } finally {
    sqlite.close();
  }
});

test("recognizes the complete reviewed Migration 0016 schema", async () => {
  const { sqlite, query, statements } = fixture(true);
  try {
    const result = await inspectMigrationSchema(query);
    assert.deepEqual(result, {
      status: "applied",
      presentObjects: MIGRATION_OBJECTS.length,
      expectedObjects: MIGRATION_OBJECTS.length
    });
    assert.ok(statements.every(sql => /^(SELECT|PRAGMA)\b/i.test(sql.trim())));
  } finally {
    sqlite.close();
  }
});

test("fails closed on a partial Migration 0016 schema", async () => {
  const { sqlite, query } = fixture(false);
  try {
    sqlite.exec("CREATE TABLE owner_manual_resume_authorizations(authorization_id TEXT PRIMARY KEY)");
    await assert.rejects(
      () => inspectMigrationSchema(query),
      /partial or inconsistent/
    );
  } finally {
    sqlite.close();
  }
});

test("read-only SQL guard rejects mutations and multiple statements", () => {
  assertReadOnlySql("SELECT name FROM sqlite_schema");
  assertReadOnlySql("PRAGMA table_info(agent_tasks)");
  assert.throws(() => assertReadOnlySql("INSERT INTO agent_tasks(id) VALUES (1)"), /permits (SELECT and PRAGMA|exactly one)/);
  assert.throws(() => assertReadOnlySql("SELECT 1; DELETE FROM agent_tasks"), /permits (SELECT and PRAGMA|exactly one)/);
});
