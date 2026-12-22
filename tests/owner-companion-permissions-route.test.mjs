import test from "node:test";
import assert from "node:assert/strict";

import {
  OWNER_COMPANION_PERMISSION_DEFINITIONS
} from "../src/companion/owner-permission-contracts.js";
import {
  handleOwnerCompanionPermissionsRoute
} from "../src/companion/owner-companion-permissions-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/permissions";

function makeRequest(path = PATH, method = "GET") {
  return new Request("https://vcs.example.workers.dev" + path, { method });
}

function makeAccess(email = OWNER_EMAIL) {
  return {
    async getIdentity() {
      return { email };
    }
  };
}

function makeDb(rows = []) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      calls.push(sql);
      return {
        async all() {
          return { results: rows };
        }
      };
    }
  };
}

test("permissions route ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionPermissionsRoute(
      makeRequest("/health"),
      { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
      makeAccess()
    ),
    null
  );
});

test("permissions route requires GET", async () => {
  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(PATH, "POST"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );

  assert.equal(response.status, 405);
});

test("permissions route rejects requests without Cloudflare Access", async () => {
  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: makeDb() },
    undefined
  );

  assert.equal(response.status, 401);
});

test("permissions route rejects a non-owner Access identity", async () => {
  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: makeDb() },
    makeAccess("another-user@example.com")
  );

  assert.equal(response.status, 403);
});

test("permissions route does not query D1 before owner authentication", async () => {
  const db = makeDb();
  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: db },
    makeAccess("not-owner@example.com")
  );

  assert.equal(response.status, 403);
  assert.equal(db.calls.length, 0);
});

test("permissions route returns all grants disabled when no rows exist", async () => {
  const db = makeDb();
  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: db },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.schemaVersion, "1.0.0");
  assert.equal(body.permissions.length, 10);
  assert.deepEqual(
    body.permissions.map(item => item.capability),
    OWNER_COMPANION_PERMISSION_DEFINITIONS.map(item => item.key)
  );
  assert.ok(body.permissions.every(item =>
    item.enabled === false && item.revision === 0 && item.updatedAt === null
  ));
  assert.deepEqual(body.safety, {
    readOnly: true,
    databaseWrites: false,
    permissionChanges: false,
    permissionWritesEnabled: false,
    actionExecution: false
  });
  assert.match(db.calls[0], /^\s*SELECT\s/i);
  assert.doesNotMatch(db.calls[0], /\\b(INSERT|UPDATE|DELETE|REPLACE)\\b/i);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("permissions route reflects persisted enabled and disabled rows", async () => {
  const db = makeDb([
    {
      capability: "project_metadata_write",
      enabled: 1,
      revision: 2,
      updated_at: "2026-12-15T10:00:00.000Z"
    },
    {
      capability: "publishing_execute",
      enabled: 0,
      revision: 1,
      updated_at: "2026-12-15T10:01:00.000Z"
    }
  ]);

  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: db },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  const projectGrant = body.permissions.find(
    item => item.capability === "project_metadata_write"
  );
  const publishingGrant = body.permissions.find(
    item => item.capability === "publishing_execute"
  );

  assert.equal(projectGrant.enabled, true);
  assert.equal(projectGrant.revision, 2);
  assert.equal(publishingGrant.enabled, false);
  assert.equal(publishingGrant.revision, 1);
  assert.equal(body.permissions.length, 10);
});

test("permissions route fails closed when D1 is unavailable", async () => {
  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );

  assert.equal(response.status, 503);
});

test("permissions route fails closed on a D1 query error", async () => {
  const response = await handleOwnerCompanionPermissionsRoute(
    makeRequest(),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: {
        prepare() {
          return {
            async all() {
              throw new Error("database failure");
            }
          };
        }
      }
    },
    makeAccess()
  );

  assert.equal(response.status, 503);
});

test("permissions route fails closed on malformed or unknown stored grants", async () => {
  const malformedRows = [
    [{ capability: "project_metadata_write", enabled: 2, revision: 1, updated_at: "now" }],
    [{ capability: "unknown_capability", enabled: 1, revision: 1, updated_at: "now" }],
    [
      { capability: "project_metadata_write", enabled: 1, revision: 1, updated_at: "now" },
      { capability: "project_metadata_write", enabled: 0, revision: 2, updated_at: "later" }
    ]
  ];

  for (const rows of malformedRows) {
    const response = await handleOwnerCompanionPermissionsRoute(
      makeRequest(),
      { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB: makeDb(rows) },
      makeAccess()
    );

    assert.equal(response.status, 503);
  }
});

test("main Worker routes the authenticated owner permissions endpoint", async () => {
  const response = await worker.fetch(
    makeRequest(),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      DB: makeDb()
    },
    { access: makeAccess() }
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.permissions.length, 10);
});

console.log("Owner Companion read-only permission route tests passed.");
