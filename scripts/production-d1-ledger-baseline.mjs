import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import manifest from "../docs/production-d1-schema-baseline-manifest.json" with { type: "json" };
import { compareSchemaObjects } from "./production-d1-schema-preflight.mjs";

export const ACCOUNT_ID = "b13bdf6258abca0765d2376a1414a9f6";
export const DATABASE_ID = "5ca631c3-ce1e-4b7d-82d5-1d64b18c113a";
export const DATABASE_NAME = "virtual-characters-db";
export const CONFIRMATION = "I_APPROVE_VCS_PRODUCTION_D1_LEDGER_BASELINE";
export const COMMENT_ONLY_SQL = "-- VCS production ledger baseline only; intentionally no application SQL.\n";
export const MIGRATION_NAMES = Object.freeze([
  "0001_create_image_jobs.sql",
  "0002_create_ai_budget_tables.sql",
  "0003_fix_budget_reservation_keys.sql",
  "0004_create_visual_execution_plan_reviews.sql",
  "0005_owner_companion_permission_storage.sql"
]);

export function validateTarget(env) {
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT_ID, "Cloudflare account ID mismatch.");
  assert.equal(env.D1_DATABASE_ID, DATABASE_ID, "Production D1 UUID mismatch.");
  assert.equal(env.EXPECTED_DATABASE_NAME, DATABASE_NAME, "Production D1 name mismatch.");
  assert.equal(env.PRODUCTION_D1_LEDGER_BASELINE_CONFIRMATION, CONFIRMATION, "Production baseline confirmation is missing.");
  assert.ok(env.CLOUDFLARE_D1_READ_TOKEN, "Read-only D1 token is required.");
  assert.ok(env.CLOUDFLARE_API_TOKEN, "Dedicated Production D1 baseline token is required.");
  assert.equal(manifest.database.id, DATABASE_ID);
  assert.equal(manifest.database.name, DATABASE_NAME);
  assert.equal(manifest.d1MigrationsTablePresent, false);
}

export function createCommentOnlyMigrations(directory) {
  fs.mkdirSync(directory, { recursive: true });
  for (const name of MIGRATION_NAMES) {
    fs.writeFileSync(path.join(directory, name), COMMENT_ONLY_SQL, { flag: "wx" });
  }
  validateCommentOnlyMigrations(directory);
}

export function validateCommentOnlyMigrations(directory) {
  const names = fs.readdirSync(directory).filter(name => name.endsWith(".sql")).sort();
  assert.deepEqual(names, [...MIGRATION_NAMES].sort(), "Temporary migration directory must contain exactly the five approved filenames.");
  for (const name of MIGRATION_NAMES) {
    const contents = fs.readFileSync(path.join(directory, name), "utf8");
    assert.equal(contents, COMMENT_ONLY_SQL, `${name} must contain only the fixed comment and newline.`);
  }
}

export function comparePreflightSchema(actual) {
  const comparison = compareSchemaObjects(manifest.schemaObjects, actual);
  const ledgerPresent = actual.some(item => item.type === "table" && item.name === "d1_migrations");
  return { ...comparison, ledgerPresent };
}

export function comparePostflightSchema(actual) {
  // Wrangler adds the ledger table itself. Do not exempt indexes or triggers
  // merely because they reference d1_migrations; unexpected objects must fail closed.
  const withoutLedgerTable = actual.filter(item =>
    !(item.type === "table" && item.name === "d1_migrations")
  );
  return compareSchemaObjects(manifest.schemaObjects, withoutLedgerTable);
}

export function validateLedgerNames(rows) {
  assert.deepEqual(rows.map(row => row.name), [...MIGRATION_NAMES], "Migration ledger must contain exactly the five approved names in order.");
}

async function cloudflareJson(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers ?? {})
    }
  });
  assert.equal(response.status, 200, `Cloudflare API request failed: HTTP ${response.status}`);
  const payload = await response.json();
  assert.equal(payload.success, true, "Cloudflare API reported failure.");
  return payload;
}

function databaseUrl(env, suffix = "") {
  return `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}${suffix}`;
}

async function verifyIdentity(env) {
  const payload = await cloudflareJson(databaseUrl(env), env.CLOUDFLARE_D1_READ_TOKEN);
  assert.equal(payload.result?.name, DATABASE_NAME, "Production database name mismatch.");
  assert.equal(payload.result?.uuid, DATABASE_ID, "Production database UUID mismatch.");
}

async function query(env, sql) {
  const payload = await cloudflareJson(databaseUrl(env, "/query"), env.CLOUDFLARE_D1_READ_TOKEN, {
    method: "POST",
    body: JSON.stringify({ sql })
  });
  const result = payload.result?.[0];
  assert.equal(result?.success, true, "D1 query failed.");
  assert.ok(Array.isArray(result.results), "D1 query results are missing.");
  assert.equal(result.meta?.rows_written, 0, "Read-only verification unexpectedly wrote rows.");
  return result.results;
}

async function verifyPreflight(env) {
  await verifyIdentity(env);
  const objects = await query(env,
    "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name"
  );
  const comparison = comparePreflightSchema(objects);
  assert.equal(comparison.ledgerPresent, false, "d1_migrations already exists; refusing to baseline again.");
  assert.equal(comparison.matches, true,
    `Production schema drift detected. Missing=${comparison.missing.length}, unexpected=${comparison.unexpected.length}, changed=${comparison.changed.length}`);
  console.log("PASS: exact Production identity and reviewed schema fingerprint verified; d1_migrations is absent.");
}

function runWrangler(args, cwd) {
  return execFileSync("npx", ["wrangler", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"]
  });
}

async function verifyPostflight(env, configPath, cwd) {
  await verifyIdentity(env);
  const ledger = await query(env, "SELECT name FROM d1_migrations ORDER BY id ASC");
  validateLedgerNames(ledger);

  const listOutput = runWrangler([
    "d1", "migrations", "list", "DB", "--remote", "--config", configPath
  ], process.cwd());
  assert.match(listOutput, /No migrations to apply/i, "Wrangler reports pending migrations.");

  const objects = await query(env,
    "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name"
  );
  const comparison = comparePostflightSchema(objects);
  assert.equal(comparison.matches, true,
    `Postflight schema changed outside the migration ledger. Missing=${comparison.missing.length}, unexpected=${comparison.unexpected.length}, changed=${comparison.changed.length}`);
  assert.ok(objects.some(item => item.type === "table" && item.name === "d1_migrations"),
    "Wrangler migration ledger table is missing after baseline.");
  console.log("PASS: exact five-entry migration ledger verified; no pending migrations; all pre-existing schema objects match the baseline fingerprint.");
}

export async function runProductionLedgerBaseline(env = process.env) {
  validateTarget(env);
  await verifyPreflight(env);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-production-ledger-baseline-"));
  try {
    const migrationsDir = path.join(root, "baseline-migrations");
    createCommentOnlyMigrations(migrationsDir);
    const configPath = path.join(root, "wrangler.jsonc");
    fs.writeFileSync(configPath, JSON.stringify({
      name: "vcs-production-ledger-baseline",
      main: "worker.js",
      compatibility_date: "2026-11-24",
      account_id: ACCOUNT_ID,
      d1_databases: [{
        binding: "DB",
        database_name: DATABASE_NAME,
        database_id: DATABASE_ID,
        migrations_dir: "baseline-migrations"
      }]
    }, null, 2));
    fs.writeFileSync(path.join(root, "worker.js"),
      'export default { fetch() { return new Response("baseline-only"); } };\n');
    validateCommentOnlyMigrations(migrationsDir);

    console.log("Starting the one-time Wrangler comment-only ledger operation.");
    const output = runWrangler([
      "d1", "migrations", "apply", "DB", "--remote", "--config", configPath, "--force"
    ], process.cwd());
    console.log(output);

    await verifyPostflight(env, configPath, root);
    console.log("PASS_PRODUCTION_LEDGER_BASELINE");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await runProductionLedgerBaseline();
}
