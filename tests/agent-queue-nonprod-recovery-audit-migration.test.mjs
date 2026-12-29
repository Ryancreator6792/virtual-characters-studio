import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  PRIOR_MIGRATIONS, REQUIRED_MIGRATIONS, REQUIRED_OBJECTS,
  assertMigrationLedger, assertRecoveryObjects
} from "../scripts/agent-queue-nonprod-recovery-audit-migration.mjs";

const dir = new URL("../migrations/agent-queue-nonprod/", import.meta.url);
const read = name => fs.readFileSync(new URL(name, dir), "utf8");
test("preflight accepts only the verified Nonprod chain with migrations 0010-0011 pending", () => {
  assert.doesNotThrow(() => assertMigrationLedger(PRIOR_MIGRATIONS, "preflight"));
  assert.throws(() => assertMigrationLedger([...PRIOR_MIGRATIONS, REQUIRED_MIGRATIONS[0]], "preflight"));
  assert.throws(() => assertMigrationLedger([...PRIOR_MIGRATIONS, "0012_unexpected.sql"], "preflight"));
});
test("verification requires both recovery migrations and rejects partial ledgers", () => {
  assert.doesNotThrow(() => assertMigrationLedger([...PRIOR_MIGRATIONS, ...REQUIRED_MIGRATIONS], "verify"));
  assert.throws(() => assertMigrationLedger([...PRIOR_MIGRATIONS, REQUIRED_MIGRATIONS[0]], "verify"));
});
test("preflight requires all recovery audit objects to be absent", () => {
  assert.doesNotThrow(() => assertRecoveryObjects([], "preflight"));
  assert.throws(() => assertRecoveryObjects(["agent_task_recovery_audit"], "preflight"));
});
test("verification requires the recovery audit table, indexes and append-only triggers", () => {
  assert.doesNotThrow(() => assertRecoveryObjects(REQUIRED_OBJECTS, "verify"));
  assert.throws(() => assertRecoveryObjects(REQUIRED_OBJECTS.slice(1), "verify"));
});
test("Nonprod recovery migrations are byte-identical to canonical migrations", () => {
  assert.equal(read(REQUIRED_MIGRATIONS[0]), fs.readFileSync(new URL("../migrations/0009_durable_task_recovery_audit.sql", import.meta.url), "utf8"));
  assert.equal(read(REQUIRED_MIGRATIONS[1]), fs.readFileSync(new URL("../migrations/0010_atomic_recovery_audit_transition.sql", import.meta.url), "utf8"));
});
test("full Nonprod migration chain preserves baseline and enforces append-only audit", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const name of [...PRIOR_MIGRATIONS]) db.exec(read(name));
  db.exec(read(REQUIRED_MIGRATIONS[0]));
  db.exec(read(REQUIRED_MIGRATIONS[1]));
  const rows = db.prepare("SELECT id,status,recovery_state,recovery_transition_id FROM agent_tasks ORDER BY id").all().map(row => ({ ...row }));
  assert.deepEqual(rows, [
    {id:101,status:"queued",recovery_state:"legacy",recovery_transition_id:null},
    {id:102,status:"processing",recovery_state:"legacy",recovery_transition_id:null},
    {id:103,status:"completed",recovery_state:"legacy",recovery_transition_id:null},
    {id:104,status:"failed",recovery_state:"legacy",recovery_transition_id:null}
  ]);
  const objects = db.prepare("SELECT name FROM sqlite_schema WHERE name IN (" + REQUIRED_OBJECTS.map(name => "'" + name + "'").join(",") + ")").all().map(row => row.name);
  assertRecoveryObjects(objects, "verify");
  db.prepare("INSERT INTO agent_task_recovery_audit (event_id,task_id,agent_id,stage,decision,reason_code,observed_at) VALUES (?,?,?,?,?,?,?)")
    .run("a".repeat(32),101,"scriptwriter","recover","awaiting_reconciliation","reconciliation_required","2026-12-30T00:00:00.000Z");
  assert.throws(() => db.prepare("UPDATE agent_task_recovery_audit SET decision='skip' WHERE event_id=?").run("a".repeat(32)));
  assert.throws(() => db.prepare("DELETE FROM agent_task_recovery_audit WHERE event_id=?").run("a".repeat(32)));
  assert.equal(db.prepare("SELECT COUNT(*) AS count FROM agent_task_recovery_audit").get().count,1);
  assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
  db.close();
});
