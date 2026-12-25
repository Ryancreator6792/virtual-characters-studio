import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "vcs-wrangler-ledger-"));
const migrationsDir = path.join(root, "baseline-migrations");
const persistDir = path.join(root, "wrangler-state");
fs.mkdirSync(migrationsDir, { recursive: true });

const migrationNames = [
  "0001_create_image_jobs.sql",
  "0002_create_ai_budget_tables.sql",
  "0003_fix_budget_reservation_keys.sql",
  "0004_create_visual_execution_plan_reviews.sql",
  "0005_owner_companion_permission_storage.sql"
];

for (const name of migrationNames) {
  fs.writeFileSync(path.join(migrationsDir, name), "-- Local ledger mechanics test only. No schema SQL.\n");
}

fs.writeFileSync(path.join(root, "worker.js"), 'export default { fetch() { return new Response("ok"); } };\n');
const configPath = path.join(root, "wrangler.jsonc");
fs.writeFileSync(configPath, JSON.stringify({
  name: "vcs-wrangler-ledger-local-test",
  main: "worker.js",
  compatibility_date: "2026-11-24",
  d1_databases: [{
    binding: "DB",
    database_name: "vcs-ledger-local-test",
    database_id: "11111111-1111-4111-8111-111111111111",
    migrations_dir: "baseline-migrations"
  }]
}, null, 2));

function wrangler(args) {
  return execFileSync("npx", ["wrangler", ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"]
  });
}

try {
  const applyOutput = wrangler([
    "d1", "migrations", "apply", "DB",
    "--local", "--persist-to", persistDir,
    "--config", configPath, "--force"
  ]);
  assert.match(applyOutput, /0001_create_image_jobs\.sql/);
  assert.match(applyOutput, /0005_owner_companion_permission_storage\.sql/);

  const ledgerOutput = wrangler([
    "d1", "execute", "DB",
    "--local", "--persist-to", persistDir,
    "--config", configPath,
    "--command", "SELECT name FROM d1_migrations ORDER BY id",
    "--json"
  ]);
  for (const name of migrationNames) assert.ok(ledgerOutput.includes(name), `Missing ledger entry: ${name}`);

  const schemaOutput = wrangler([
    "d1", "execute", "DB",
    "--local", "--persist-to", persistDir,
    "--config", configPath,
    "--command", "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    "--json"
  ]);
  assert.ok(schemaOutput.includes("d1_migrations"), "Wrangler bookkeeping table was not created.");
  for (const forbidden of ["image_jobs", "ai_budgets", "ai_budget_reservations", "owner_companion_audit_log"]) {
    assert.ok(!schemaOutput.includes(forbidden), `No-op baseline unexpectedly created schema object: ${forbidden}`);
  }

  const listOutput = wrangler([
    "d1", "migrations", "list", "DB",
    "--local", "--persist-to", persistDir,
    "--config", configPath
  ]);
  assert.match(listOutput, /No migrations to apply/i);

  console.log("PASS: Wrangler recorded all 5 relative migration filenames.");
  console.log("PASS: The only application-visible table created was d1_migrations.");
  console.log("PASS: Wrangler reports no pending migrations.");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
