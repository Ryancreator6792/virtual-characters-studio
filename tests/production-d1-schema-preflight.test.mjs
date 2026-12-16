import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { compareSchemaObjects } from "../scripts/production-d1-schema-preflight.mjs";

const manifest = JSON.parse(fs.readFileSync(new URL("../docs/production-d1-schema-baseline-manifest.json", import.meta.url), "utf8"));

test("reviewed Production schema manifest matches itself", () => {
  const result = compareSchemaObjects(manifest.schemaObjects, manifest.schemaObjects);
  assert.equal(result.matches, true);
  assert.deepEqual(result.missing, []);
  assert.deepEqual(result.unexpected, []);
  assert.deepEqual(result.changed, []);
});

test("schema preflight rejects a missing object", () => {
  const result = compareSchemaObjects(manifest.schemaObjects, manifest.schemaObjects.slice(1));
  assert.equal(result.matches, false);
  assert.equal(result.missing.length, 1);
});

test("schema preflight rejects an unexpected object", () => {
  const result = compareSchemaObjects(manifest.schemaObjects, [
    ...manifest.schemaObjects,
    { type: "index", name: "unexpected_index", tbl_name: "projects", sql: "CREATE INDEX unexpected_index ON projects(id)" }
  ]);
  assert.equal(result.matches, false);
  assert.equal(result.unexpected.length, 1);
});

test("schema preflight rejects changed DDL", () => {
  const actual = manifest.schemaObjects.map(item => ({ ...item }));
  actual[0].sql += " /* unexpected drift */";
  const result = compareSchemaObjects(manifest.schemaObjects, actual);
  assert.equal(result.matches, false);
  assert.equal(result.changed.length, 1);
});

test("manifest records the reviewed Production identity and no existing ledger", () => {
  assert.equal(manifest.database.name, "virtual-characters-db");
  assert.equal(manifest.database.id, "5ca631c3-ce1e-4b7d-82d5-1d64b18c113a");
  assert.equal(manifest.d1MigrationsTablePresent, false);
  assert.deepEqual(manifest.schemaObjectCounts, { table: 13, index: 22, trigger: 2 });
});
