import test from "node:test";
import assert from "node:assert/strict";
import { handleOwnerCompanionCharacterProfileRoute } from "../src/companion/owner-companion-character-profile-route.js";
import worker from "../src/entry.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/characters/9/profile";

function request(path = PATH, method = "PATCH", body = { personality: "Brave and thoughtful" }) {
  return new Request("https://vcs.example.workers.dev" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body)
  });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function makeDb({
  grant = 1,
  character = {
    id: 9,
    personality: "Old personality",
    backstory: "Old story",
    appearance: "Old appearance",
    voice_description: "Old voice",
    language: "English",
    target_audience: "Fantasy readers"
  },
  batchFail = false,
  auditChanges = 1
} = {}) {
  const calls = [];
  const DB = {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async first() {
              if (sql.includes("owner_companion_permission_grants")) {
                return grant === null ? null : { enabled: grant };
              }
              if (sql.includes("FROM characters c")) return character;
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

test("character profile route ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionCharacterProfileRoute(request("/health"), env(makeDb()), access()),
    null
  );
});

test("character profile route authenticates owner before database access", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionCharacterProfileRoute(
    request(), env(DB), access("other@example.com")
  );
  assert.equal(response.status, 403);
  assert.equal(DB.calls.length, 0);
});

test("character profile route rejects non-PATCH methods", async () => {
  const response = await handleOwnerCompanionCharacterProfileRoute(
    request(PATH, "GET"), env(makeDb()), access()
  );
  assert.equal(response.status, 405);
});

test("character profile route remains disabled unless the server feature flag is explicitly true", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionCharacterProfileRoute(
    request(), env(DB, "false"), access()
  );
  assert.equal(response.status, 503);
  assert.equal(DB.calls.length, 0);
});

test("character profile route denies writes when the owner grant is absent or disabled", async () => {
  for (const grant of [null, 0]) {
    const DB = makeDb({ grant });
    const response = await handleOwnerCompanionCharacterProfileRoute(
      request(), env(DB), access()
    );
    assert.equal(response.status, 403);
    assert.equal(DB.calls.length, 1);
  }
});

test("character profile route validates path, allowlisted fields, types, and field limits", async () => {
  for (const [path, body] of [
    ["/api/companion/owner/characters/0/profile", { personality: "X" }],
    ["/api/companion/owner/characters/9/other", { personality: "X" }],
    [PATH, { name: "Not a profile field" }],
    [PATH, {}],
    [PATH, { personality: 42 }],
    [PATH, { backstory: "x".repeat(8001) }]
  ]) {
    const DB = makeDb();
    const response = await handleOwnerCompanionCharacterProfileRoute(
      request(path, "PATCH", body), env(DB), access()
    );
    assert.equal(response.status, 400);
    assert.equal(DB.calls.length, 0);
  }
});

test("character profile route returns not found without attempting writes", async () => {
  const DB = makeDb({ character: null });
  const response = await handleOwnerCompanionCharacterProfileRoute(
    request(), env(DB), access()
  );
  assert.equal(response.status, 404);
  assert.equal(DB.calls.length, 2);
});

test("character profile route atomically upserts only supplied profile fields and appends sanitized audit", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionCharacterProfileRoute(
    request(PATH, "PATCH", { personality: "Calm and strategic", language: null }),
    env(DB),
    access()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.character.id, 9);
  assert.equal(body.character.profile.personality, "Calm and strategic");
  assert.equal(body.character.profile.language, null);
  assert.equal(body.character.profile.backstory, "Old story");
  assert.equal(body.audit.recorded, true);
  assert.equal(body.safety.auditRecordedAtomically, true);
  assert.equal(body.safety.permissionKey, "character_profile_write");
  assert.equal(body.safety.characterStatusChanged, false);

  const upsert = DB.calls.find(call => call.sql?.includes("INSERT INTO character_profiles"));
  const audit = DB.calls.find(call => call.sql?.includes("INSERT INTO owner_companion_audit_log"));
  assert.deepEqual(upsert.values, [9, "Calm and strategic", null]);
  assert.equal(audit.values[2], "9");
  assert.equal(audit.values[3], JSON.stringify({ fields: ["personality", "language"] }));
  assert.doesNotMatch(audit.values[3], /Calm and strategic|Old story/i);
});

test("character profile route fails closed when the atomic audit batch fails", async () => {
  const DB = makeDb({ batchFail: true });
  const response = await handleOwnerCompanionCharacterProfileRoute(
    request(), env(DB), access()
  );
  assert.equal(response.status, 503);
});

test("character profile route fails closed when the audit insert does not occur", async () => {
  const DB = makeDb({ auditChanges: 0 });
  const response = await handleOwnerCompanionCharacterProfileRoute(
    request(), env(DB), access()
  );
  assert.equal(response.status, 409);
});

test("main Worker routes the owner character profile endpoint", async () => {
  const DB = makeDb();
  const response = await worker.fetch(request(), env(DB), { access: access() });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.character.id, 9);
});

console.log("Owner Companion character profile permission route tests passed.");
