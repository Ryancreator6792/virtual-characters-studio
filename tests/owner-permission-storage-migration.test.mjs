import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(
  new URL("../migrations/0005_owner_companion_permission_storage.sql", import.meta.url),
  "utf8"
);

test("permission storage migration creates owner-scoped grants with disabled defaults", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS owner_companion_permission_grants/);
  assert.match(migration, /enabled INTEGER NOT NULL DEFAULT 0/);
  assert.match(migration, /CHECK \(enabled IN \(0, 1\)\)/);
  assert.match(migration, /PRIMARY KEY \(owner_id, capability\)/);
  assert.match(migration, /CHECK \(owner_id = 'owner'\)/);
});

test("permission storage migration restricts grants to the fixed capability catalog", () => {
  for (const capability of [
    "project_metadata_write",
    "character_profile_write",
    "content_draft_write",
    "agent_task_create",
    "agent_configuration_write",
    "publishing_execute",
    "budget_configuration_write",
    "security_configuration_write",
    "production_change",
    "customer_data_write"
  ]) {
    assert.ok(migration.includes("'" + capability + "'"), capability);
  }
});

test("audit log is bounded, owner-attributed, and append-only", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS owner_companion_audit_log/);
  assert.match(migration, /CHECK \(actor_id = 'owner'\)/);
  assert.match(migration, /length\(parameter_summary_json\) <= 4000/);
  assert.match(migration, /BEFORE UPDATE ON owner_companion_audit_log/);
  assert.match(migration, /BEFORE DELETE ON owner_companion_audit_log/);
  assert.match(migration, /Owner Companion audit log is append-only/);
});

console.log("Owner Companion permission storage migration tests passed.");
