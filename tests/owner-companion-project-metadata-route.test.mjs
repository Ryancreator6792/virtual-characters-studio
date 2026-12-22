import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerCompanionProjectMetadataRoute } from "../src/companion/owner-companion-project-metadata-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/projects/7";

function request(path = PATH, method = "PATCH", body = { name: "Updated project" }) {
  return new Request("https://vcs.example.workers.dev" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body)
  });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function makeDb({ grant = 1, project = { id: 7, name: "Old project", description: "Old description" }, batchFail = false, auditChanges = 1 } = {}) {
  const calls = [];
  const DB = {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async first() {
              if (sql.includes("owner_companion_permission_grants")) return grant === null ? null : { enabled: grant };
              if (sql.includes("FROM projects")) return project;
              return null;
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.length });
      if (batchFail) throw new Error("atomic batch failed");
      return [
        { meta: { changes: 1 } },
        { meta: { changes: auditChanges } },
        { meta: { changes: 0 } }
      ];
    }
  };
  return DB;
}
function env(DB, enabled = "true") {
  return {
    OWNER_ACCESS_EMAIL: OWNER_EMAIL,
    OWNER_COMPANION_PERMISSION_WRITES_ENABLED: enabled,
    DB
  };
}

test("project metadata route ignores unrelated paths", async () => {
  assert.equal(await handleOwnerCompanionProjectMetadataRoute(request("/health"), env(makeDb()), access()), null);
});

test("project metadata route is owner-authenticated before database access", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionProjectMetadataRoute(request(), env(DB), access("other@example.com"));
  assert.equal(response.status, 403);
  assert.equal(DB.calls.length, 0);
});

test("project metadata route rejects non-PATCH methods", async () => {
  const response = await handleOwnerCompanionProjectMetadataRoute(request(PATH, "GET"), env(makeDb()), access());
  assert.equal(response.status, 405);
});

test("project metadata route remains disabled unless the server feature flag is explicitly true", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionProjectMetadataRoute(request(), env(DB, "false"), access());
  assert.equal(response.status, 503);
  assert.equal(DB.calls.length, 0);
});

test("project metadata route denies writes when the owner grant is absent or disabled", async () => {
  for (const grant of [null, 0]) {
    const DB = makeDb({ grant });
    const response = await handleOwnerCompanionProjectMetadataRoute(request(), env(DB), access());
    assert.equal(response.status, 403);
    assert.equal(DB.calls.length, 1);
  }
});

test("project metadata route validates IDs and rejects unknown or invalid fields", async () => {
  for (const [path, body] of [
    ["/api/companion/owner/projects/0", { name: "X" }],
    ["/api/companion/owner/projects/7/extra", { name: "X" }],
    [PATH, { status: "archived" }],
    [PATH, { name: "   " }],
    [PATH, { name: "x".repeat(121) }],
    [PATH, {}]
  ]) {
    const DB = makeDb();
    const response = await handleOwnerCompanionProjectMetadataRoute(request(path, "PATCH", body), env(DB), access());
    assert.equal(response.status, 400);
    assert.equal(DB.calls.length, 0);
  }
});

test("project metadata route returns not found without attempting writes", async () => {
  const DB = makeDb({ project: null });
  const response = await handleOwnerCompanionProjectMetadataRoute(request(), env(DB), access());
  assert.equal(response.status, 404);
  assert.equal(DB.calls.length, 2);
});

test("project metadata route atomically updates project metadata and appends a sanitized audit event", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionProjectMetadataRoute(
    request(PATH, "PATCH", { name: "New name", description: null }),
    env(DB),
    access()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.deepEqual(body.project, { id: 7, name: "New name", description: null });
  assert.equal(body.audit.recorded, true);
  assert.equal(body.safety.auditRecordedAtomically, true);
  assert.equal(body.safety.permissionKey, "project_metadata_write");

  const update = DB.calls.find(call => call.sql?.startsWith("UPDATE projects"));
  const audit = DB.calls.find(call => call.sql?.includes("INSERT INTO owner_companion_audit_log"));
  assert.deepEqual(update.values, ["New name", null, 7]);
  assert.match(audit.sql, /target_type, target_id/);
  assert.equal(audit.values[2], "7");
  assert.equal(audit.values[3], JSON.stringify({ fields: ["name", "description"] }));
  assert.doesNotMatch(audit.values[3], /New name|description content/i);
});

test("project metadata route fails closed when the atomic audit batch fails", async () => {
  const DB = makeDb({ batchFail: true });
  const response = await handleOwnerCompanionProjectMetadataRoute(request(), env(DB), access());
  assert.equal(response.status, 503);
});

test("project metadata route fails closed when the audit insert does not occur", async () => {
  const DB = makeDb({ auditChanges: 0 });
  const response = await handleOwnerCompanionProjectMetadataRoute(request(), env(DB), access());
  assert.equal(response.status, 409);
});

test("main Worker routes the owner project metadata endpoint", async () => {
  const DB = makeDb();
  const response = await worker.fetch(request(), env(DB), { access: access() });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.project.name, "Updated project");
});

console.log("Owner Companion project metadata permission route tests passed.");
