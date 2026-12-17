import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/entry.js";
import { handleOwnerCompanionContentDraftRoute } from "../src/companion/owner-companion-content-draft-route.js";

const OWNER_EMAIL = "owner@example.com";
const BASE = "/api/companion/owner/content";

function req(path = BASE, method = "POST", body = { character_id: 9, content_type: "short_video", title: "First draft" }) {
  return new Request("https://vcs.example.workers.dev" + path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
}
function access(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}
function makeDb({ grant = 1, character = { id: 9 }, existing = { id: 21, status: "draft" }, batchFail = false } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          calls.push({ sql, values });
          return {
            async first() {
              if (sql.includes("owner_companion_permission_grants")) return grant === null ? null : { enabled: grant };
              if (sql.includes("SELECT id FROM characters")) return character;
              if (sql.includes("SELECT id, status FROM content")) return existing;
              return null;
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.length });
      if (batchFail) throw new Error("batch failed");
      return [
        { meta: { changes: 1, last_row_id: 31 } },
        { meta: { changes: 1 } },
        { meta: { changes: 0 } }
      ];
    }
  };
}
function env(DB, enabled = "true") {
  return {
    OWNER_ACCESS_EMAIL: OWNER_EMAIL,
    OWNER_COMPANION_PERMISSION_WRITES_ENABLED: enabled,
    DB
  };
}

test("content draft route ignores unrelated paths", async () => {
  assert.equal(await handleOwnerCompanionContentDraftRoute(req("/health"), env(makeDb()), access()), null);
});


test("content draft list is owner-authenticated and read-only even when write feature flag is disabled", async () => {
  let queried = false;
  const DB = {
    prepare(sql) {
      assert.match(sql, /^\\s*SELECT\\s/i);
      assert.match(sql, /WHERE content.status = 'draft'/);
      assert.match(sql, /LIMIT 100/);
      queried = true;
      return {
        async all() {
          return { results: [{
            id: 21, character_id: 9, character_name: "Ragnar",
            content_type: "short_video", title: "Draft title",
            script: "Draft script", platform: "YouTube",
            status: "draft", created_at: "2026-12-17T10:00:00.000Z"
          }] };
        }
      };
    }
  };
  const response = await handleOwnerCompanionContentDraftRoute(
    new Request("https://vcs.example.workers.dev" + BASE, { method: "GET" }),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL, OWNER_COMPANION_PERMISSION_WRITES_ENABLED: "false", DB },
    access()
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(queried, true);
  assert.equal(body.success, true);
  assert.equal(body.drafts.length, 1);
  assert.equal(body.drafts[0].status, "draft");
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.publishing, false);
});

test("content draft list rejects unauthenticated owners before querying D1", async () => {
  let queried = false;
  const DB = { prepare() { queried = true; throw new Error("must not query"); } };
  const response = await handleOwnerCompanionContentDraftRoute(
    new Request("https://vcs.example.workers.dev" + BASE, { method: "GET" }),
    env(DB), access("other@example.com")
  );
  assert.equal(response.status, 403);
  assert.equal(queried, false);
});

test("content draft route authenticates owner before database access", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionContentDraftRoute(req(), env(DB), access("other@example.com"));
  assert.equal(response.status, 403);
  assert.equal(DB.calls.length, 0);
});

test("content draft route remains disabled unless the server feature flag is true", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionContentDraftRoute(req(), env(DB, "false"), access());
  assert.equal(response.status, 503);
  assert.equal(DB.calls.length, 0);
});

test("content draft route denies missing or disabled grants", async () => {
  for (const grant of [null, 0]) {
    const DB = makeDb({ grant });
    const response = await handleOwnerCompanionContentDraftRoute(req(), env(DB), access());
    assert.equal(response.status, 403);
  }
});

test("content draft creation validates character and required content type", async () => {
  for (const body of [
    { character_id: 0, content_type: "video" },
    { character_id: 9, content_type: null },
    { character_id: 9, content_type: " " },
    { character_id: 9, content_type: "video", status: "published" },
    { character_id: 9, content_type: "video", media_url: "https://example.com" }
  ]) {
    const response = await handleOwnerCompanionContentDraftRoute(req(BASE, "POST", body), env(makeDb()), access());
    assert.equal(response.status, 400);
  }
});

test("content draft creation returns a draft and records a sanitized audit in the same batch", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionContentDraftRoute(
    req(BASE, "POST", { character_id: 9, content_type: "short_video", title: "Secret title", script: "Secret script" }),
    env(DB), access()
  );
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.content.id, 31);
  assert.equal(body.content.status, "draft");
  assert.equal(body.safety.auditRecordedAtomically, true);
  const audit = DB.calls.find(call => call.sql?.includes("INSERT INTO owner_companion_audit_log"));
  assert.equal(audit.values[2], JSON.stringify({ fields: ["content_type", "title", "script"] }));
  assert.doesNotMatch(audit.values[2], /Secret title|Secret script/);
});

test("content draft update rejects non-draft content", async () => {
  const DB = makeDb({ existing: { id: 21, status: "published" } });
  const response = await handleOwnerCompanionContentDraftRoute(
    req(BASE + "/21", "PATCH", { title: "Changed" }), env(DB), access()
  );
  assert.equal(response.status, 409);
});

test("content draft update permits only allowlisted fields and records audit atomically", async () => {
  const DB = makeDb();
  const response = await handleOwnerCompanionContentDraftRoute(
    req(BASE + "/21", "PATCH", { title: "New title", script: "New script" }), env(DB), access()
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.content.id, 21);
  assert.equal(body.content.status, "draft");
  assert.equal(body.safety.publishing, false);
  const audit = DB.calls.find(call => call.sql?.includes("INSERT INTO owner_companion_audit_log"));
  assert.equal(audit.values[3], JSON.stringify({ fields: ["title", "script"] }));
});

test("content draft route fails closed when atomic batch fails", async () => {
  const response = await handleOwnerCompanionContentDraftRoute(
    req(), env(makeDb({ batchFail: true })), access()
  );
  assert.equal(response.status, 503);
});

test("main Worker routes content draft creation", async () => {
  const response = await worker.fetch(
    req(BASE, "POST", { character_id: 9, content_type: "post" }),
    env(makeDb()), { access: access() }
  );
  assert.equal(response.status, 201);
});

console.log("Owner Companion content draft permission route tests passed.");
