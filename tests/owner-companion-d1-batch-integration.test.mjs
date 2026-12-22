import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";

import {
  handleOwnerCompanionPermissionsRoute
} from "../src/companion/owner-companion-permissions-route.js";
import {
  handleOwnerCompanionCharacterProfileRoute
} from "../src/companion/owner-companion-character-profile-route.js";
import {
  handleOwnerCompanionContentDraftRoute
} from "../src/companion/owner-companion-content-draft-route.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/permissions";

function makeRequest({ capability = "project_metadata_write", enabled, expectedRevision }) {
  return new Request("https://vcs.example.workers.dev" + PATH, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ capability, enabled, expectedRevision })
  });
}

function makeAccess() {
  return {
    async getIdentity() {
      return { email: OWNER_EMAIL };
    }
  };
}

function splitMigrationStatements(sql) {
  const statements = [];
  let lines = [];
  let inTrigger = false;

  for (const line of sql.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("--")) continue;

    if (trimmed.startsWith("CREATE TRIGGER")) inTrigger = true;
    lines.push(line);

    if (inTrigger ? trimmed === "END;" : trimmed.endsWith(";")) {
      statements.push(lines.join("\n").trim().replace(/;$/, ""));
      lines = [];
      inTrigger = false;
    }
  }

  assert.equal(lines.length, 0, "Migration parser found an incomplete SQL statement.");
  return statements;
}

async function submitPermissionChange(DB, { enabled, expectedRevision }) {
  return handleOwnerCompanionPermissionsRoute(
    makeRequest({ enabled, expectedRevision }),
    {
      OWNER_ACCESS_EMAIL: OWNER_EMAIL,
      OWNER_COMPANION_PERMISSION_WRITES_ENABLED: "true",
      DB
    },
    makeAccess()
  );
}

async function getGrant(DB) {
  return DB.prepare(
    "SELECT enabled, revision, updated_at FROM owner_companion_permission_grants WHERE owner_id = 'owner' AND capability = ?"
  ).bind("project_metadata_write").first();
}

async function getAuditCount(DB) {
  const row = await DB.prepare(
    "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = ?"
  ).bind("project_metadata_write").first();
  return row.count;
}

test("real local D1 batch commits grant and audit together and rolls both back on audit failures", async () => {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "",
    compatibilityDate: "2026-12-15",
    d1Databases: { DB: "owner-companion-permission-integration" }
  }));

  try {
    const DB = await miniflare.getD1Database("DB");
    const migration = await readFile(
      new URL("../migrations/0005_owner_companion_permission_storage.sql", import.meta.url),
      "utf8"
    );
    const migrationStatements = splitMigrationStatements(migration);
    assert.ok(migrationStatements.length >= 8, "Expected the full permission storage migration.");
    await DB.batch(migrationStatements.map(statement => DB.prepare(statement)));

    // Case 1: the audit insert itself fails. The preceding grant insert must roll back.
    await DB.prepare(`
      CREATE TRIGGER fail_owner_companion_audit_insert
      BEFORE INSERT ON owner_companion_audit_log
      WHEN NEW.event_type IN ('permission_changed', 'permission_revoked')
      BEGIN
        SELECT RAISE(ABORT, 'forced audit insert failure');
      END;
    `).run();

    let response = await submitPermissionChange(DB, {
      enabled: true,
      expectedRevision: 0
    });
    assert.equal(response.status, 503);
    assert.equal(await getGrant(DB), null);
    assert.equal(await getAuditCount(DB), 0);

    await DB.exec("DROP TRIGGER fail_owner_companion_audit_insert");

    // Case 2: the conditional audit SELECT returns no row. The NOT NULL guard
    // must fail and force the entire D1 batch to roll back.
    await DB.prepare(`
      CREATE TRIGGER mismatch_grant_timestamp_after_insert
      AFTER INSERT ON owner_companion_permission_grants
      BEGIN
        UPDATE owner_companion_permission_grants
        SET updated_at = 'deliberately-mismatched'
        WHERE owner_id = NEW.owner_id AND capability = NEW.capability;
      END;
    `).run();

    response = await submitPermissionChange(DB, {
      enabled: true,
      expectedRevision: 0
    });
    assert.equal(response.status, 503);
    assert.equal(await getGrant(DB), null);
    assert.equal(await getAuditCount(DB), 0);

    await DB.exec("DROP TRIGGER mismatch_grant_timestamp_after_insert");

    // Case 3: normal grant and audit insertion commit together.
    response = await submitPermissionChange(DB, {
      enabled: true,
      expectedRevision: 0
    });
    const successBody = await response.json();
    assert.equal(response.status, 200);
    assert.equal(successBody.audit.recorded, true);
    assert.deepEqual(
      { enabled: (await getGrant(DB)).enabled, revision: (await getGrant(DB)).revision },
      { enabled: 1, revision: 1 }
    );
    assert.equal(await getAuditCount(DB), 1);

    // A stale revision must not create another audit event or change the grant.
    response = await submitPermissionChange(DB, {
      enabled: false,
      expectedRevision: 0
    });
    assert.equal(response.status, 409);
    assert.equal((await getGrant(DB)).enabled, 1);
    assert.equal((await getGrant(DB)).revision, 1);
    assert.equal(await getAuditCount(DB), 1);

    // Case 4: an audit failure while updating an existing grant must preserve
    // the previous enabled state and revision.
    await DB.prepare(`
      CREATE TRIGGER fail_owner_companion_audit_update
      BEFORE INSERT ON owner_companion_audit_log
      WHEN NEW.event_type = 'permission_revoked'
      BEGIN
        SELECT RAISE(ABORT, 'forced audit update failure');
      END;
    `).run();

    response = await submitPermissionChange(DB, {
      enabled: false,
      expectedRevision: 1
    });
    assert.equal(response.status, 503);
    assert.equal((await getGrant(DB)).enabled, 1);
    assert.equal((await getGrant(DB)).revision, 1);
    assert.equal(await getAuditCount(DB), 1);

    await DB.exec("DROP TRIGGER fail_owner_companion_audit_update");

    // Case 5: revocation succeeds and its audit event is committed.
    response = await submitPermissionChange(DB, {
      enabled: false,
      expectedRevision: 1
    });
    const revokeBody = await response.json();
    assert.equal(response.status, 200);
    assert.equal(revokeBody.audit.recorded, true);
    assert.equal((await getGrant(DB)).enabled, 0);
    assert.equal((await getGrant(DB)).revision, 2);
    assert.equal(await getAuditCount(DB), 2);
  } finally {
    await miniflare.dispose();
  }
});

console.log("Owner Companion local D1 batch rollback integration tests passed.");


test("real local D1 character profile updates commit with audit and roll back if the grant is revoked mid-batch", async () => {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "",
    compatibilityDate: "2026-12-15",
    d1Databases: { DB: "owner-companion-character-profile-integration" }
  }));

  try {
    const DB = await miniflare.getD1Database("DB");
    const migration = await readFile(
      new URL("../migrations/0005_owner_companion_permission_storage.sql", import.meta.url),
      "utf8"
    );
    await DB.batch(splitMigrationStatements(migration).map(statement => DB.prepare(statement)));

    await DB.batch([
      DB.prepare(`
        CREATE TABLE characters (
          id INTEGER PRIMARY KEY,
          project_id INTEGER NOT NULL,
          name TEXT NOT NULL,
          character_type TEXT,
          description TEXT,
          status TEXT NOT NULL DEFAULT 'draft',
          created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
      `),
      DB.prepare(`
        CREATE TABLE character_profiles (
          character_id INTEGER PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
          personality TEXT,
          backstory TEXT,
          appearance TEXT,
          voice_description TEXT,
          language TEXT,
          target_audience TEXT
        )
      `),
      DB.prepare(`
        INSERT INTO characters (id, project_id, name, status)
        VALUES (9, 1, 'Ragnar', 'draft')
      `),
      DB.prepare(`
        INSERT INTO character_profiles (
          character_id, personality, backstory, appearance,
          voice_description, language, target_audience
        ) VALUES (
          9, 'Old personality', 'Old story', 'Old appearance',
          'Old voice', 'English', 'Fantasy readers'
        )
      `),
      DB.prepare(`
        INSERT INTO owner_companion_permission_grants (
          owner_id, capability, enabled, revision, updated_by, updated_at
        ) VALUES (
          'owner', 'character_profile_write', 1, 1, 'owner', '2026-12-17T00:00:00.000Z'
        )
      `)
    ]);

    const submit = async body => handleOwnerCompanionCharacterProfileRoute(
      new Request("https://vcs.example.workers.dev/api/companion/owner/characters/9/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }),
      {
        OWNER_ACCESS_EMAIL: OWNER_EMAIL,
        OWNER_COMPANION_PERMISSION_WRITES_ENABLED: "true",
        DB
      },
      makeAccess()
    );

    // If a concurrent permission revocation occurs during the profile upsert,
    // the audit statement must refuse to insert and the guard must roll back
    // both the profile change and the trigger's grant update.
    await DB.prepare(`
      CREATE TRIGGER revoke_character_profile_grant_mid_update
      AFTER UPDATE ON character_profiles
      BEGIN
        UPDATE owner_companion_permission_grants
        SET enabled = 0
        WHERE owner_id = 'owner' AND capability = 'character_profile_write';
      END;
    `).run();

    let response = await submit({ personality: "Must not commit" });
    assert.equal(response.status, 503);
    let profile = await DB.prepare(
      "SELECT personality FROM character_profiles WHERE character_id = 9"
    ).first();
    let grant = await DB.prepare(
      "SELECT enabled FROM owner_companion_permission_grants WHERE owner_id = 'owner' AND capability = 'character_profile_write'"
    ).first();
    let audit = await DB.prepare(
      "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = 'character_profile_write'"
    ).first();
    assert.equal(profile.personality, "Old personality");
    assert.equal(grant.enabled, 1);
    assert.equal(audit.count, 0);

    await DB.exec("DROP TRIGGER revoke_character_profile_grant_mid_update");

    response = await submit({ personality: "Calm and strategic", language: null });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.audit.recorded, true);
    assert.equal(body.safety.auditRecordedAtomically, true);

    profile = await DB.prepare(
      "SELECT personality, language FROM character_profiles WHERE character_id = 9"
    ).first();
    grant = await DB.prepare(
      "SELECT enabled FROM owner_companion_permission_grants WHERE owner_id = 'owner' AND capability = 'character_profile_write'"
    ).first();
    audit = await DB.prepare(
      "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = 'character_profile_write'"
    ).first();
    assert.deepEqual(profile, { personality: "Calm and strategic", language: null });
    assert.equal(grant.enabled, 1);
    assert.equal(audit.count, 1);

    const auditEvent = await DB.prepare(
      "SELECT parameter_summary_json, target_type, target_id FROM owner_companion_audit_log WHERE capability = 'character_profile_write'"
    ).first();
    assert.deepEqual(JSON.parse(auditEvent.parameter_summary_json), {
      fields: ["personality", "language"]
    });
    assert.equal(auditEvent.target_type, "character");
    assert.equal(auditEvent.target_id, "9");
  } finally {
    await miniflare.dispose();
  }
});


test("real local D1 content drafts commit with sanitized audit and roll back if permission is revoked mid-update", async () => {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    modules: true,
    script: "",
    compatibilityDate: "2026-12-15",
    d1Databases: { DB: "owner-companion-content-draft-integration" }
  }));

  try {
    const DB = await miniflare.getD1Database("DB");
    const migration = await readFile(
      new URL("../migrations/0005_owner_companion_permission_storage.sql", import.meta.url),
      "utf8"
    );
    await DB.batch(splitMigrationStatements(migration).map(statement => DB.prepare(statement)));

    await DB.batch([
      DB.prepare(`
        CREATE TABLE characters (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          project_id INTEGER,
          name TEXT NOT NULL,
          character_type TEXT,
          description TEXT,
          status TEXT DEFAULT 'draft',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
      `),
      DB.prepare(`
        CREATE TABLE content (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          character_id INTEGER NOT NULL,
          content_type TEXT NOT NULL,
          title TEXT,
          script TEXT,
          media_url TEXT,
          platform TEXT,
          status TEXT DEFAULT 'draft',
          created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
          FOREIGN KEY (character_id) REFERENCES characters(id)
        )
      `),
      DB.prepare(`
        INSERT INTO characters (id, project_id, name, character_type, status)
        VALUES (9, 1, 'Ragnar', 'AI storyteller', 'draft')
      `),
      DB.prepare(`
        INSERT INTO owner_companion_permission_grants (
          owner_id, capability, enabled, revision, updated_by, updated_at
        ) VALUES (
          'owner', 'content_draft_write', 1, 1, 'owner', '2026-12-17T00:00:00.000Z'
        )
      `)
    ]);

    const submit = async (path, method, body) => handleOwnerCompanionContentDraftRoute(
      new Request("https://vcs.example.workers.dev" + path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      }),
      {
        OWNER_ACCESS_EMAIL: OWNER_EMAIL,
        OWNER_COMPANION_PERMISSION_WRITES_ENABLED: "true",
        DB
      },
      makeAccess()
    );

    // Create a real draft. The content row and sanitized audit event must commit together.
    let response = await submit(
      "/api/companion/owner/content",
      "POST",
      {
        character_id: 9,
        content_type: "short_video",
        title: "Private draft title",
        script: "Private draft script",
        platform: "YouTube"
      }
    );
    let body = await response.json();
    assert.equal(response.status, 201);
    assert.equal(body.content.status, "draft");
    assert.ok(Number.isSafeInteger(body.content.id) && body.content.id > 0);
    assert.equal(body.audit.recorded, true);

    let content = await DB.prepare(
      "SELECT id, character_id, content_type, title, script, platform, status FROM content WHERE id = ?"
    ).bind(body.content.id).first();
    assert.deepEqual(content, {
      id: body.content.id,
      character_id: 9,
      content_type: "short_video",
      title: "Private draft title",
      script: "Private draft script",
      platform: "YouTube",
      status: "draft"
    });

    let audit = await DB.prepare(
      "SELECT capability, target_type, target_id, parameter_summary_json, outcome FROM owner_companion_audit_log WHERE event_id = ?"
    ).bind(body.audit.eventId).first();
    assert.equal(audit.capability, "content_draft_write");
    assert.equal(audit.target_type, "content");
    assert.equal(audit.target_id, String(body.content.id));
    assert.deepEqual(JSON.parse(audit.parameter_summary_json), {
      fields: ["content_type", "title", "script", "platform"]
    });
    assert.doesNotMatch(audit.parameter_summary_json, /Private draft title|Private draft script|YouTube/);
    assert.equal(audit.outcome, "executed");

    // Published records cannot be edited through this draft-only route.
    await DB.prepare(`
      INSERT INTO content (character_id, content_type, title, status)
      VALUES (9, 'post', 'Published record', 'published')
    `).run();
    const publishedId = (await DB.prepare(
      "SELECT id FROM content WHERE title = 'Published record'"
    ).first()).id;
    const auditCountBeforePublishedAttempt = (await DB.prepare(
      "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = 'content_draft_write'"
    ).first()).count;
    response = await submit(
      "/api/companion/owner/content/" + publishedId,
      "PATCH",
      { title: "Must not update" }
    );
    assert.equal(response.status, 409);
    assert.equal((await DB.prepare(
      "SELECT title, status FROM content WHERE id = ?"
    ).bind(publishedId).first()).title, "Published record");
    assert.equal((await DB.prepare(
      "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = 'content_draft_write'"
    ).first()).count, auditCountBeforePublishedAttempt);

    // Simulate a concurrent grant revocation during the content update.
    // The audit INSERT ... SELECT must refuse to record the action; the guard
    // then aborts the D1 batch, rolling back both the content update and trigger.
    await DB.prepare(`
      CREATE TRIGGER revoke_content_draft_grant_mid_update
      AFTER UPDATE ON content
      BEGIN
        UPDATE owner_companion_permission_grants
        SET enabled = 0
        WHERE owner_id = 'owner' AND capability = 'content_draft_write';
      END;
    `).run();

    response = await submit(
      "/api/companion/owner/content/" + body.content.id,
      "PATCH",
      { title: "Must roll back" }
    );
    assert.equal(response.status, 503);
    content = await DB.prepare(
      "SELECT title, status FROM content WHERE id = ?"
    ).bind(body.content.id).first();
    const grant = await DB.prepare(
      "SELECT enabled FROM owner_companion_permission_grants WHERE owner_id = 'owner' AND capability = 'content_draft_write'"
    ).first();
    const auditCountAfterRollback = (await DB.prepare(
      "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = 'content_draft_write'"
    ).first()).count;
    assert.equal(content.title, "Private draft title");
    assert.equal(content.status, "draft");
    assert.equal(grant.enabled, 1);
    assert.equal(auditCountAfterRollback, auditCountBeforePublishedAttempt);

    await DB.exec("DROP TRIGGER revoke_content_draft_grant_mid_update");

    // Normal draft update commits and appends a second sanitized audit event.
    response = await submit(
      "/api/companion/owner/content/" + body.content.id,
      "PATCH",
      { title: "Revised draft title", script: "Revised draft script" }
    );
    const updateBody = await response.json();
    assert.equal(response.status, 200);
    assert.equal(updateBody.content.id, body.content.id);
    assert.equal(updateBody.safety.auditRecordedAtomically, true);

    content = await DB.prepare(
      "SELECT title, script, status FROM content WHERE id = ?"
    ).bind(body.content.id).first();
    assert.deepEqual(content, {
      title: "Revised draft title",
      script: "Revised draft script",
      status: "draft"
    });

    audit = await DB.prepare(
      "SELECT parameter_summary_json, target_id FROM owner_companion_audit_log WHERE event_id = ?"
    ).bind(updateBody.audit.eventId).first();
    assert.deepEqual(JSON.parse(audit.parameter_summary_json), {
      fields: ["title", "script"]
    });
    assert.equal(audit.target_id, String(body.content.id));
    assert.doesNotMatch(audit.parameter_summary_json, /Revised draft title|Revised draft script/);

    const finalAuditCount = (await DB.prepare(
      "SELECT COUNT(*) AS count FROM owner_companion_audit_log WHERE capability = 'content_draft_write'"
    ).first()).count;
    assert.equal(finalAuditCount, auditCountBeforePublishedAttempt + 1);
  } finally {
    await miniflare.dispose();
  }
});
