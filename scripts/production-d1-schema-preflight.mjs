import assert from "node:assert/strict";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const manifestPath = new URL("../docs/production-d1-schema-baseline-manifest.json", import.meta.url);
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

export function compareSchemaObjects(expected, actual) {
  const sort = items => [...items].map(item => ({
    type: item.type,
    name: item.name,
    tbl_name: item.tbl_name,
    sql: item.sql
  })).sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  const left = sort(expected);
  const right = sort(actual);
  const expectedByKey = new Map(left.map(item => [item.type + ":" + item.name, item]));
  const actualByKey = new Map(right.map(item => [item.type + ":" + item.name, item]));
  const missing = left.filter(item => !actualByKey.has(item.type + ":" + item.name));
  const unexpected = right.filter(item => !expectedByKey.has(item.type + ":" + item.name));
  const changed = left.filter(item => {
    const found = actualByKey.get(item.type + ":" + item.name);
    return found && JSON.stringify(found) !== JSON.stringify(item);
  }).map(item => ({
    type: item.type,
    name: item.name,
    expected: item.sql,
    actual: actualByKey.get(item.type + ":" + item.name).sql
  }));
  return { matches: missing.length === 0 && unexpected.length === 0 && changed.length === 0, missing, unexpected, changed };
}

export async function runProductionSchemaPreflight(env = process.env) {
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, "b13bdf6258abca0765d2376a1414a9f6", "Cloudflare account ID mismatch.");
  assert.equal(env.D1_DATABASE_ID, manifest.database.id, "Production database ID must match the reviewed manifest.");
  assert.equal(env.EXPECTED_DATABASE_NAME, manifest.database.name, "Production database name must match the reviewed manifest.");
  assert.ok(env.CLOUDFLARE_D1_READ_TOKEN, "Read-only Cloudflare D1 token is required.");

  const base = `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/d1/database/${env.D1_DATABASE_ID}`;
  const headers = {
    Authorization: `Bearer ${env.CLOUDFLARE_D1_READ_TOKEN}`,
    "Content-Type": "application/json"
  };

  const identityResponse = await fetch(base, { method: "GET", headers });
  assert.equal(identityResponse.status, 200, "Cloudflare database identity request failed.");
  const identity = await identityResponse.json();
  assert.equal(identity.success, true, "Cloudflare did not confirm database identity.");
  assert.equal(identity.result?.name, manifest.database.name, "Production database name mismatch.");
  assert.equal(identity.result?.uuid, manifest.database.id, "Production database UUID mismatch.");

  const sql = "SELECT type, name, tbl_name, sql FROM sqlite_schema WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name";
  const queryResponse = await fetch(`${base}/query`, {
    method: "POST",
    headers,
    body: JSON.stringify({ sql })
  });
  assert.equal(queryResponse.status, 200, "Production schema query failed.");
  const queryPayload = await queryResponse.json();
  assert.equal(queryPayload.success, true, "Cloudflare D1 query did not report success.");
  const queryResult = queryPayload.result?.[0];
  assert.equal(queryResult?.success, true, "D1 schema query did not report success.");
  assert.ok(Array.isArray(queryResult?.results), "Schema catalog result is missing.");
  assert.equal(queryResult.meta?.rows_written, 0, "Read-only schema query unexpectedly reports written rows.");

  const actual = queryResult.results;
  const comparison = compareSchemaObjects(manifest.schemaObjects, actual);
  const actualCounts = Object.fromEntries(["table", "index", "trigger"].map(type => [
    type, actual.filter(item => item.type === type).length
  ]));
  const ledgerPresent = actual.some(item => item.type === "table" && item.name === "d1_migrations");

  console.log(JSON.stringify({
    result: comparison.matches && !ledgerPresent ? "PASS_SCHEMA_MATCH" : "FAIL_SCHEMA_DRIFT",
    database: manifest.database.name,
    databaseId: manifest.database.id,
    rowsWritten: queryResult.meta.rows_written,
    expectedCounts: manifest.schemaObjectCounts,
    actualCounts,
    d1MigrationsTablePresent: ledgerPresent,
    missingObjects: comparison.missing.map(x => x.type + ":" + x.name),
    unexpectedObjects: comparison.unexpected.map(x => x.type + ":" + x.name),
    changedDefinitions: comparison.changed.map(x => x.type + ":" + x.name),
    nextStep: "A passing fingerprint is evidence for owner review only; it does not authorize a Production ledger write."
  }, null, 2));

  assert.equal(comparison.matches, true, "Production schema differs from the reviewed baseline manifest; fail closed.");
  assert.equal(ledgerPresent, false, "A migration ledger already exists; do not baseline again.");
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  await runProductionSchemaPreflight();
}
