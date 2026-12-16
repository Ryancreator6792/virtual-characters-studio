import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import manifest from "../docs/production-d1-schema-baseline-manifest.json" with { type: "json" };
import {
  ACCOUNT_ID, DATABASE_ID, DATABASE_NAME, CONFIRMATION, COMMENT_ONLY_SQL,
  MIGRATION_NAMES, validateTarget, createCommentOnlyMigrations,
  validateCommentOnlyMigrations, comparePreflightSchema,
  comparePostflightSchema, validateLedgerNames
} from "../scripts/production-d1-ledger-baseline.mjs";

function validEnv() {
  return {
    CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID,
    D1_DATABASE_ID: DATABASE_ID,
    EXPECTED_DATABASE_NAME: DATABASE_NAME,
    PRODUCTION_D1_LEDGER_BASELINE_CONFIRMATION: CONFIRMATION,
    CLOUDFLARE_D1_READ_TOKEN: "read-token-test-only",
    CLOUDFLARE_API_TOKEN: "write-token-test-only"
  };
}

test("accepts only the fixed Production target and both credentials", () => {
  assert.doesNotThrow(() => validateTarget(validEnv()));
  assert.throws(() => validateTarget({ ...validEnv(), D1_DATABASE_ID: "00000000-0000-0000-0000-000000000000" }), /UUID mismatch/);
  assert.throws(() => validateTarget({ ...validEnv(), CLOUDFLARE_D1_READ_TOKEN: "" }), /Read-only D1 token/);
  assert.throws(() => validateTarget({ ...validEnv(), CLOUDFLARE_API_TOKEN: "" }), /baseline token/);
  assert.throws(() => validateTarget({ ...validEnv(), PRODUCTION_D1_LEDGER_BASELINE_CONFIRMATION: "" }), /confirmation/);
});

test("generates exactly five fixed comment-only migration files", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-ledger-unit-"));
  try {
    createCommentOnlyMigrations(directory);
    assert.deepEqual(fs.readdirSync(directory).sort(), [...MIGRATION_NAMES].sort());
    for (const name of MIGRATION_NAMES) assert.equal(fs.readFileSync(path.join(directory, name), "utf8"), COMMENT_ONLY_SQL);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("rejects extra migration files and any non-comment SQL", () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-ledger-unit-"));
  try {
    createCommentOnlyMigrations(directory);
    fs.writeFileSync(path.join(directory, "0006_unapproved.sql"), COMMENT_ONLY_SQL);
    assert.throws(() => validateCommentOnlyMigrations(directory), /exactly the five approved filenames/);
    fs.unlinkSync(path.join(directory, "0006_unapproved.sql"));
    fs.writeFileSync(path.join(directory, MIGRATION_NAMES[2]), "DROP TABLE ai_budget_reservations;\n");
    assert.throws(() => validateCommentOnlyMigrations(directory), /only the fixed comment/);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("preflight accepts the reviewed schema and refuses an existing ledger", () => {
  const result = comparePreflightSchema(manifest.schemaObjects);
  assert.equal(result.matches, true);
  assert.equal(result.ledgerPresent, false);
  const withLedger = [...manifest.schemaObjects, {
    type: "table", name: "d1_migrations", tbl_name: "d1_migrations", sql: "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)"
  }];
  assert.equal(comparePreflightSchema(withLedger).ledgerPresent, true);
});

test("postflight excludes only the Wrangler ledger table and rejects extra ledger objects", () => {
  const ledgerTableOnly = [...manifest.schemaObjects,
    { type: "table", name: "d1_migrations", tbl_name: "d1_migrations", sql: "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT)" }
  ];
  assert.equal(comparePostflightSchema(ledgerTableOnly).matches, true);

  const withUnexpectedIndex = [...ledgerTableOnly,
    { type: "index", name: "idx_ledger_test", tbl_name: "d1_migrations", sql: "CREATE INDEX idx_ledger_test ON d1_migrations(name)" }
  ];
  assert.equal(comparePostflightSchema(withUnexpectedIndex).matches, false);

  const withUnexpectedTrigger = [...ledgerTableOnly,
    { type: "trigger", name: "trg_ledger_test", tbl_name: "d1_migrations", sql: "CREATE TRIGGER trg_ledger_test AFTER INSERT ON d1_migrations BEGIN SELECT 1; END" }
  ];
  assert.equal(comparePostflightSchema(withUnexpectedTrigger).matches, false);

  const drifted = manifest.schemaObjects.map(item => ({ ...item }));
  drifted[0] = { ...drifted[0], sql: "CREATE INDEX altered ON ai_budget_reservations(budget_id)" };
  assert.equal(comparePostflightSchema(drifted).matches, false);
});

test("requires exactly the five expected ledger names in their canonical order", () => {
  assert.doesNotThrow(() => validateLedgerNames(MIGRATION_NAMES.map(name => ({ name }))));
  assert.throws(() => validateLedgerNames(MIGRATION_NAMES.slice(1).map(name => ({ name }))), /exactly the five approved names/);
  assert.throws(() => validateLedgerNames([...MIGRATION_NAMES].reverse().map(name => ({ name }))), /exactly the five approved names/);
});
