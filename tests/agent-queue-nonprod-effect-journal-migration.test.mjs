import test from "node:test";
import assert from "node:assert/strict";
import {
  PRIOR_MIGRATIONS, REQUIRED_MIGRATION, REQUIRED_OBJECTS,
  assertMigrationLedger, assertJournalObjects
} from "../scripts/agent-queue-nonprod-effect-journal-migration.mjs";

test("preflight accepts exactly the verified Nonprod migration chain with 0009 pending", () => {
  assert.doesNotThrow(() => assertMigrationLedger(PRIOR_MIGRATIONS, "preflight"));
  assert.throws(() => assertMigrationLedger([...PRIOR_MIGRATIONS, REQUIRED_MIGRATION], "preflight"));
  assert.throws(() => assertMigrationLedger([...PRIOR_MIGRATIONS, "0010_unexpected.sql"], "preflight"));
});
test("verification requires migration 0009 and rejects missing ledger entries", () => {
  assert.doesNotThrow(() => assertMigrationLedger([...PRIOR_MIGRATIONS, REQUIRED_MIGRATION], "verify"));
  assert.throws(() => assertMigrationLedger(PRIOR_MIGRATIONS, "verify"));
});
test("preflight requires all effect journal objects to be absent", () => {
  assert.doesNotThrow(() => assertJournalObjects([], "preflight"));
  assert.throws(() => assertJournalObjects(["agent_task_effects"], "preflight"));
});
test("verification requires every effect journal table, index and trigger", () => {
  assert.doesNotThrow(() => assertJournalObjects(REQUIRED_OBJECTS, "verify"));
  assert.throws(() => assertJournalObjects(REQUIRED_OBJECTS.slice(1), "verify"));
});
