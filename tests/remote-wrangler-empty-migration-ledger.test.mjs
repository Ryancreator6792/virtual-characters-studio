import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const databaseId = process.env.D1_DATABASE_ID;
const databaseName = "vcs-ledger-baseline-nonprod";
assert.match(databaseId ?? "", /^[0-9a-fA-F-]{36}$/, "D1_DATABASE_ID must be a UUID.");
assert.equal(process.env.EXPECTED_DATABASE_NAME, databaseName);
assert.ok(process.env.CLOUDFLARE_API_TOKEN, "Cloudflare D1 token is required.");
assert.ok(process.env.CLOUDFLARE_ACCOUNT_ID, "Cloudflare account ID is required.");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-remote-ledger-"));
const migrationsDir = path.join(root, "baseline-migrations");
fs.mkdirSync(migrationsDir, { recursive: true });

const migrationNames = [
  "0001_create_image_jobs.sql",
  "0002_create_ai_budget_tables.sql",
  "0003_fix_budget_reservation_keys.sql",
  "0004_create_visual_execution_plan_reviews.sql",
  "0005_owner_companion_permission_storage.sql"
];

for (const name of migrationNames) {
  fs.writeFileSync(path.join(migrationsDir, name), "-- Remote no-op ledger test only. No application schema SQL.\\n");
}

const configPath = path.join(root, "wrangler.jsonc");
fs.writeFileSync(configPath, JSON.stringify({
  name: "vcs-remote-ledger-baseline-test",
  main: path.join(root, "worker.js"),
  compatibility_date: "2026-11-24",
  d1_databases: [{
    binding: "DB",
    database_name: databaseName,
    database_id: databaseId,
    migrations_dir: "baseline-migrations"
  }]
}, null, 2));
fs.writeFileSync(path.join(root, "worker.js"), 'export default { fetch() { return new Response("ok"); } };\\n');

function wrangler(args) {
  return execFileSync("npx", ["wrangler", ...args], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
      CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
      WRANGLER_SEND_METRICS: "false"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
}

function execute(sql) {
  return wrangler([
    "d1", "execute", "DB", "--remote",
    "--config", configPath,
    "--command", sql,
    "--json"
  ]);
}

try {
  // Fail closed unless this is a genuinely empty, dedicated database.
  const preflight = execute(
    "SELECT COUNT(*) AS table_count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name != '_cf_KV'"
  );
  assert.match(preflight, /"table_count"\\s*:\\s*0/, "Refusing to proceed: the dedicated D1 database is not empty.");

  const applyOutput = wrangler([
    "d1", "migrations", "apply", "DB",
    "--remote", "--config", configPath, "--force"
  ]);
  for (const name of migrationNames) {
    assert.ok(applyOutput.includes(name), `Wrangler did not report migration filename: ${name}`);
  }

  const ledgerOutput = execute("SELECT name FROM d1_migrations ORDER BY id");
  for (const name of migrationNames) {
    assert.ok(ledgerOutput.includes(name), `Missing remote ledger entry: ${name}`);
  }

  const postflight = execute(
    "SELECT COUNT(*) AS table_count FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('_cf_KV', 'd1_migrations')"
  );
  assert.match(postflight, /"table_count"\\s*:\\s*0/, "No-op baseline unexpectedly created an application table.");

  const listOutput = wrangler([
    "d1", "migrations", "list", "DB",
    "--remote", "--config", configPath
  ]);
  assert.match(listOutput, /No migrations to apply/i);

  console.log("PASS: Exact dedicated non-production database identity was verified before this job.");
  console.log("PASS: Fresh remote D1 database was empty before the test.");
  console.log("PASS: Wrangler recorded all 5 canonical migration filenames remotely.");
  console.log("PASS: No application schema tables were created by the no-op baseline.");
  console.log("PASS: Wrangler reports no pending migrations.");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
