import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

export const ACCOUNT_ID = "b13bdf6258abca0765d2376a1414a9f6";
export const DATABASE_NAME = "vcs-ledger-baseline-validation";
export const PRODUCTION_DATABASE_ID = "5ca631c3-ce1e-4b7d-82d5-1d64b18c113a";
export const COMMENT_ONLY_SQL = "-- Isolated VCS ledger validation only; intentionally no application SQL.\\n";
export const MIGRATION_NAMES = Object.freeze([
  "0001_create_image_jobs.sql",
  "0002_create_ai_budget_tables.sql",
  "0003_fix_budget_reservation_keys.sql",
  "0004_create_visual_execution_plan_reviews.sql",
  "0005_owner_companion_permission_storage.sql"
]);

export function validateTarget(env) {
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, ACCOUNT_ID, "Cloudflare account ID mismatch.");
  assert.equal(env.EXPECTED_DATABASE_NAME, DATABASE_NAME, "Dedicated validation database name mismatch.");
  assert.match(env.D1_DATABASE_ID ?? "", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "D1_DATABASE_ID must be a UUID.");
  assert.notEqual(env.D1_DATABASE_ID, PRODUCTION_DATABASE_ID, "Production D1 is explicitly prohibited.");
  assert.ok(env.CLOUDFLARE_API_TOKEN, "Dedicated non-production D1 test token is required.");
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
    assert.equal(fs.readFileSync(path.join(directory, name), "utf8"), COMMENT_ONLY_SQL,
      `${name} must contain only the fixed comment and newline.`);
  }
}

export function validateEmptySchema(objects) {
  assert.deepEqual(objects, [], "Refusing to run: the dedicated validation D1 is not empty.");
}

export function validatePostflightSchema(objects) {
  assert.deepEqual(objects, [{
    type: "table",
    name: "d1_migrations",
    tbl_name: "d1_migrations",
    sql: objects.find(item => item.type === "table" && item.name === "d1_migrations")?.sql
  }], "Unexpected schema object detected after the no-op ledger operation.");
  assert.ok(typeof objects[0].sql === "string" && objects[0].sql.length > 0,
    "Wrangler migration ledger table definition is missing.");
}

export function validateLedgerNames(rows) {
  assert.deepEqual(rows.map(row => row.name), [...MIGRATION_NAMES],
    "Migration ledger must contain exactly the five approved names in order.");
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
  const payload = await cloudflareJson(databaseUrl(env), env.CLOUDFLARE_API_TOKEN);
  assert.equal(payload.result?.name, DATABASE_NAME, "Validation database name mismatch.");
  assert.equal(payload.result?.uuid, env.D1_DATABASE_ID, "Validation database UUID mismatch.");
}

async function query(env, sql) {
  const payload = await cloudflareJson(databaseUrl(env, "/query"), env.CLOUDFLARE_API_TOKEN, {
    method: "POST",
    body: JSON.stringify({ sql })
  });
  const result = payload.result?.[0];
  assert.equal(result?.success, true, "D1 query failed.");
  assert.ok(Array.isArray(result.results), "D1 query results are missing.");
  assert.equal(result.meta?.rows_written, 0, "Read-only verification unexpectedly wrote rows.");
  return result.results;
}

const schemaSql = "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' AND name != '_cf_KV' ORDER BY type, name";

function runWrangler(args, cwd) {
  return execFileSync("npx", ["wrangler", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"]
  });
}

export async function runIsolatedLedgerValidation(env = process.env) {
  validateTarget(env);
  await verifyIdentity(env);
  validateEmptySchema(await query(env, schemaSql));
  console.log("PASS: exact isolated validation database identity verified; preflight schema is empty.");

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-isolated-ledger-validation-"));
  try {
    const migrationsDir = path.join(root, "baseline-migrations");
    createCommentOnlyMigrations(migrationsDir);
    const configPath = path.join(root, "wrangler.jsonc");
    fs.writeFileSync(configPath, JSON.stringify({
      name: "vcs-isolated-ledger-baseline-validation",
      main: "worker.js",
      compatibility_date: "2026-11-24",
      account_id: ACCOUNT_ID,
      d1_databases: [{
        binding: "DB",
        database_name: DATABASE_NAME,
        database_id: env.D1_DATABASE_ID,
        migrations_dir: "baseline-migrations"
      }]
    }, null, 2));
    fs.writeFileSync(path.join(root, "worker.js"),
      'export default { fetch() { return new Response("isolated-ledger-validation-only"); } };\\n');
    validateCommentOnlyMigrations(migrationsDir);

    console.log("Starting isolated Wrangler comment-only ledger validation.");
    const applyOutput = runWrangler([
      "d1", "migrations", "apply", "DB", "--remote", "--config", configPath, "--force"
    ], process.cwd());
    console.log(applyOutput);

    await verifyIdentity(env);
    const ledger = await query(env, "SELECT name FROM d1_migrations ORDER BY id ASC");
    validateLedgerNames(ledger);

    const listOutput = runWrangler([
      "d1", "migrations", "list", "DB", "--remote", "--config", configPath
    ], process.cwd());
    assert.match(listOutput, /No migrations to apply/i, "Wrangler reports pending migrations.");

    const postflightObjects = await query(env, schemaSql);
    validatePostflightSchema(postflightObjects);
    console.log("PASS: exactly five expected ledger entries recorded.");
    console.log("PASS: postflight schema contains only the Wrangler migration ledger table.");
    console.log("PASS: Wrangler reports no pending migrations.");
    console.log("PASS_ISOLATED_LEDGER_VALIDATION");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  await runIsolatedLedgerValidation();
}
