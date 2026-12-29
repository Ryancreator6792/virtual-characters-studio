import test from "node:test";
import assert from "node:assert/strict";
import {
  PRIOR_MIGRATIONS,
  REQUIRED_MIGRATION,
  assertExpectedMigrationLedger,
  assertHeartbeatColumn
} from "../scripts/agent-queue-nonprod-incremental-migration.mjs";

test("preflight permits exactly the known baseline migrations with 0008 pending", () => {
  assert.doesNotThrow(() => assertExpectedMigrationLedger(PRIOR_MIGRATIONS, "preflight"));
});

test("preflight rejects unknown or missing migrations", () => {
  assert.throws(() => assertExpectedMigrationLedger([...PRIOR_MIGRATIONS, "0009_unexpected.sql"], "preflight"));
  assert.throws(() => assertExpectedMigrationLedger(PRIOR_MIGRATIONS.slice(0, 2), "preflight"));
});

test("verification requires the complete migration chain including 0008", () => {
  assert.doesNotThrow(() => assertExpectedMigrationLedger([...PRIOR_MIGRATIONS, REQUIRED_MIGRATION], "verify"));
  assert.throws(() => assertExpectedMigrationLedger(PRIOR_MIGRATIONS, "verify"));
});

test("heartbeat column must be absent before and present after migration", () => {
  assert.doesNotThrow(() => assertHeartbeatColumn([{ name: "event_id" }], "preflight"));
  assert.doesNotThrow(() => assertHeartbeatColumn([{ name: "heartbeat_at" }], "verify"));
  assert.throws(() => assertHeartbeatColumn([{ name: "heartbeat_at" }], "preflight"));
  assert.throws(() => assertHeartbeatColumn([{ name: "event_id" }], "verify"));
});
