import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  MIGRATION_0016_OBJECTS,
  MIGRATION_0017_OBJECTS,
  MIGRATION_OBJECTS,
  assertReadOnlySql,
  inspectMigrationSchema,
  planMigrationApplication
} from "../scripts/manual-resume-authorization-d1-readonly-check.mjs";

const migration0016 = fs.readFileSync(
  new URL("../migrations/0016_manual_resume_authorization.sql", import.meta.url),
  "utf8"
);
const migration0017 = fs.readFileSync(
  new URL("../migrations/0017_manual_resume_audit_invariants.sql", import.meta.url),
  "utf8"
);

function fixture(migration = "none") {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE agent_tasks(id INTEGER PRIMARY KEY);");
  if (migration === "0016" || migration === "0017") sqlite.exec(migration0016);
  if (migration === "0017") sqlite.exec(migration0017);
  const statements = [];
  const query = async sql => {
    assertReadOnlySql(sql);
    statements.push(sql);
    return sqlite.prepare(sql).all();
  };
  return { sqlite, query, statements };
}

test("reports both migrations absent without attempting any write", async () => {
  const { sqlite, query, statements } = fixture();
  try {
    const result = await inspectMigrationSchema(query);
    assert.deepEqual(result, {
      status: "not_applied",
      migration: "0016_and_0017",
      presentObjects: 0,
      expectedObjects: MIGRATION_OBJECTS.length
    });
    assert.ok(statements.every(sql => /^(SELECT|PRAGMA)\b/i.test(sql.trim())));
  } finally {
    sqlite.close();
  }
});

test("recognizes the complete Migration 0016 schema as a valid pre-0017 state", async () => {
  const { sqlite, query, statements } = fixture("0016");
  try {
    const result = await inspectMigrationSchema(query);
    assert.deepEqual(result, {
      status: "applied",
      migration: "0016",
      presentObjects: MIGRATION_0016_OBJECTS.length,
      expectedObjects: MIGRATION_OBJECTS.length
    });
    assert.ok(statements.every(sql => /^(SELECT|PRAGMA)\b/i.test(sql.trim())));
  } finally {
    sqlite.close();
  }
});

test("recognizes the complete ordered Migration 0016 plus 0017 schema", async () => {
  const { sqlite, query, statements } = fixture("0017");
  try {
    const result = await inspectMigrationSchema(query);
    assert.deepEqual(result, {
      status: "applied",
      migration: "0017",
      presentObjects: MIGRATION_OBJECTS.length,
      expectedObjects: MIGRATION_OBJECTS.length
    });
    assert.ok(statements.every(sql => /^(SELECT|PRAGMA)\b/i.test(sql.trim())));
  } finally {
    sqlite.close();
  }
});

test("fails closed on a partial Migration 0016 schema", async () => {
  const { sqlite, query } = fixture();
  try {
    sqlite.exec("CREATE TABLE owner_manual_resume_authorizations(authorization_id TEXT PRIMARY KEY)");
    await assert.rejects(
      () => inspectMigrationSchema(query),
      /Migration 0016 schema is partial or inconsistent/
    );
  } finally {
    sqlite.close();
  }
});

test("fails closed when only one Migration 0017 invariant object exists", async () => {
  const { sqlite, query } = fixture("0016");
  try {
    sqlite.exec("CREATE UNIQUE INDEX idx_owner_manual_resume_audit_one_event_per_type ON owner_manual_resume_authorization_audit(authorization_id,event_type)");
    await assert.rejects(
      () => inspectMigrationSchema(query),
      /Migration 0017 schema is partial or inconsistent/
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

test("plans both ordered migrations from an exact clean preflight", () => {
  assert.deepEqual(planMigrationApplication({
    status: "not_applied",
    migration: "0016_and_0017",
    presentObjects: 0,
    expectedObjects: 10,
    readOnly: true,
    writesPerformed: false,
    workerDeployed: false
  }), { apply0016: true, apply0017: true, state: "clean" });
});

test("resumes at Migration 0017 when Migration 0016 is already fully applied", () => {
  assert.deepEqual(planMigrationApplication({
    status: "applied",
    migration: "0016",
    presentObjects: 8,
    expectedObjects: 10,
    readOnly: true,
    writesPerformed: false,
    workerDeployed: false
  }), { apply0016: false, apply0017: true, state: "migration_0016_only" });
});

test("performs no migration writes when both ordered migrations are already complete", () => {
  assert.deepEqual(planMigrationApplication({
    status: "applied",
    migration: "0017",
    presentObjects: 10,
    expectedObjects: 10,
    readOnly: true,
    writesPerformed: false,
    workerDeployed: false
  }), { apply0016: false, apply0017: false, state: "complete" });
});

test("fails closed on partial, contradictory, or non-read-only preflight evidence", () => {
  const base = {
    status: "applied",
    migration: "0016",
    presentObjects: 8,
    expectedObjects: 10,
    readOnly: true,
    writesPerformed: false,
    workerDeployed: false
  };
  assert.throws(() => planMigrationApplication({ ...base, presentObjects: 7 }), /Unexpected or partial/);
  assert.throws(() => planMigrationApplication({ ...base, migration: "0017" }), /Unexpected or partial/);
  assert.throws(() => planMigrationApplication({ ...base, writesPerformed: true }), /Preflight must not have performed writes/);
  assert.throws(() => planMigrationApplication({ ...base, workerDeployed: true }), /Preflight must not have deployed/);
});
