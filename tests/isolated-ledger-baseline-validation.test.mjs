import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ACCOUNT_ID, DATABASE_NAME, PRODUCTION_DATABASE_ID, COMMENT_ONLY_SQL,
  MIGRATION_NAMES, validateTarget, createCommentOnlyMigrations,
  validateCommentOnlyMigrations, validateEmptySchema,
  validatePostflightSchema, validateLedgerNames
} from "../scripts/isolated-ledger-baseline-validation.mjs";

function validEnv() {
  return {
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
    EXPECTED_DATABASE_NAME: DATABASE_NAME,
    D1_DATABASE_ID: "e40dfc60-fadb-4077-9acd-c8414a6c01e8",
    CLOUDFLARE_API_TOKEN: "test-token-only"
  };
}

test("accepts only the dedicated non-production target and required token", () => {
  assert.doesNotThrow(() => validateTarget(validEnv()));
  assert.throws(() => validateTarget({ ...validEnv(), D1_DATABASE_ID: PRODUCTION_DATABASE_ID }), /Production D1 is explicitly prohibited/);
  assert.throws(() => validateTarget({ ...validEnv(), EXPECTED_DATABASE_NAME: "virtual-characters-db" }), /database name mismatch/);
  assert.throws(() => validateTarget({ ...validEnv(), CLOUDFLARE_API_TOKEN: "" }), /test token is required/);
  assert.throws(() => validateTarget({ ...validEnv(), D1_DATABASE_ID: "not-a-uuid" }), /must be a UUID/);
});

test("creates exactly five fixed comment-only migration files", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-ledger-validation-unit-"));
  try {
    createCommentOnlyMigrations(directory);
    assert.deepEqual(fs.readdirSync(directory).sort(), [...MIGRATION_NAMES].sort());
    for (const name of MIGRATION_NAMES) assert.equal(fs.readFileSync(path.join(directory, name), "utf8"), COMMENT_ONLY_SQL);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("rejects extra migration files and non-comment SQL", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-ledger-validation-unit-"));
  try {
    createCommentOnlyMigrations(directory);
    fs.writeFileSync(path.join(directory, "0006_unapproved.sql"), COMMENT_ONLY_SQL);
    assert.throws(() => validateCommentOnlyMigrations(directory), /exactly the five approved filenames/);
    fs.unlinkSync(path.join(directory, "0006_unapproved.sql"));
    fs.writeFileSync(path.join(directory, MIGRATION_NAMES[0]), "CREATE TABLE unsafe (id INTEGER);\\n");
    assert.throws(() => validateCommentOnlyMigrations(directory), /fixed comment and newline/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("requires the validation database to have no user schema objects", () => {
  assert.doesNotThrow(() => validateEmptySchema([]));
  assert.throws(() => validateEmptySchema([{ type: "table", name: "users" }]), /not empty/);
});

test("postflight permits only the Wrangler ledger table", () => {
  const ledger = [{ type: "table", name: "d1_migrations", tbl_name: "d1_migrations", sql: "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)" }];
  assert.doesNotThrow(() => validatePostflightSchema(ledger));
  assert.throws(() => validatePostflightSchema([...ledger, { type: "index", name: "extra_idx", tbl_name: "d1_migrations", sql: "CREATE INDEX extra_idx ON d1_migrations(name)" }]), /Unexpected schema object/);
  assert.throws(() => validatePostflightSchema([{ type: "table", name: "application_table", tbl_name: "application_table", sql: "CREATE TABLE application_table (id)" }]), /Unexpected schema object/);
});

test("requires exactly the five approved ledger names in canonical order", () => {
  assert.doesNotThrow(() => validateLedgerNames(MIGRATION_NAMES.map(name => ({ name }))));
  assert.throws(() => validateLedgerNames(MIGRATION_NAMES.slice(1).map(name => ({ name }))), /exactly the five approved names/);
  assert.throws(() => validateLedgerNames([...MIGRATION_NAMES].reverse().map(name => ({ name }))), /exactly the five approved names/);
});
