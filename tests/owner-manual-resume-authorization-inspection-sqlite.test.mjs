import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import { handleOwnerManualResumeAuthorizationInspectionRoute } from "../src/companion/owner-manual-resume-authorization-inspection-route.js";

const OWNER_EMAIL = "owner@example.com";
const PREFIX = "/api/companion/owner/manual-resume-authorization-inspections/";
const migration0016 = fs.readFileSync(new URL("../migrations/0016_manual_resume_authorization.sql", import.meta.url), "utf8");
const migration0017 = fs.readFileSync(new URL("../migrations/0017_manual_resume_audit_invariants.sql", import.meta.url), "utf8");

function access() {
  return { async getIdentity() { return { email: OWNER_EMAIL }; } };
}
function d1Adapter(sqlite) {
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async all() {
              return { results: sqlite.prepare(sql).all(...values) };
            }
          };
        }
      };
    }
  };
}
function fixture() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON; CREATE TABLE agent_tasks(id INTEGER PRIMARY KEY); INSERT INTO agent_tasks(id) VALUES (73);");
  sqlite.exec(migration0016);
  sqlite.exec(migration0017);
  return { sqlite, DB: d1Adapter(sqlite) };
}
function insertAuthorization(sqlite, index, state = "issued") {
  const suffix = String(index).padStart(4, "0");
  const authorizationId = "manual-resume-auth-" + suffix;
  const digest = String(index % 10).repeat(64);
  const issuedAt = "2099-01-01T00:00:00.000Z";
  const expiresAt = "2099-01-01T00:15:00.000Z";
  const revokedAt = state === "revoked" ? "2099-01-01T00:03:00.000Z" : null;
  const consumedAt = state === "consumed" ? "2099-01-01T00:04:00.000Z" : null;
  sqlite.prepare(`
    INSERT INTO owner_manual_resume_authorizations
      (authorization_id, owner_id, task_id, scope, inspection_digest, issued_at, expires_at, revoked_at, consumed_at, consumed_by)
    VALUES (?, 'owner', 73, 'manual_resume', ?, ?, ?, NULL, NULL, NULL)
  `).run(authorizationId, digest, issuedAt, expiresAt);
  sqlite.prepare(`
    INSERT INTO owner_manual_resume_authorization_audit
      (event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at)
    VALUES (?, ?, 'owner', 73, ?, 'issued', ?)
  `).run("manual-resume-issued-event-" + suffix, authorizationId, digest, issuedAt);
  if (revokedAt) {
    sqlite.prepare("UPDATE owner_manual_resume_authorizations SET revoked_at=? WHERE authorization_id=?")
      .run(revokedAt, authorizationId);
  }
  if (consumedAt) {
    sqlite.prepare("UPDATE owner_manual_resume_authorizations SET consumed_at=?, consumed_by='owner' WHERE authorization_id=?")
      .run(consumedAt, authorizationId);
  }
  if (revokedAt || consumedAt) {
    sqlite.prepare(`
      INSERT INTO owner_manual_resume_authorization_audit
        (event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at)
      VALUES (?, ?, 'owner', 73, ?, ?, ?)
    `).run(
      "manual-resume-final-event-" + suffix,
      authorizationId,
      digest,
      state,
      revokedAt || consumedAt
    );
  }
}

test("SQLite lifecycle inspection returns a complete record-bounded page with stable look-ahead", async () => {
  const { sqlite, DB } = fixture();
  try {
    for (let index = 1; index <= 23; index += 1) {
      insertAuthorization(sqlite, index, "issued");
    }
    const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
      new Request("https://vcs.example.workers.dev" + PREFIX + "73"),
      { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB },
      access()
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "available");
    assert.equal(body.authorizations.length, 20);
    assert.equal(body.hasMore, true);
    assert.equal(body.authorizations[0].issuedAt, "2099-01-01T00:00:00.000Z");
    assert.ok(body.authorizations.every(item => item.events.length === 1));
    assert.ok(body.authorizations.every(item => item.lifecycle === "active"));
  } finally {
    sqlite.close();
  }
});

test("SQLite lifecycle inspection preserves both immutable receipts for a terminal authorization", async () => {
  const { sqlite, DB } = fixture();
  try {
    insertAuthorization(sqlite, 1, "consumed");
    const response = await handleOwnerManualResumeAuthorizationInspectionRoute(
      new Request("https://vcs.example.workers.dev" + PREFIX + "73"),
      { OWNER_ACCESS_EMAIL: OWNER_EMAIL, DB },
      access()
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.authorizations.length, 1);
    assert.equal(body.authorizations[0].lifecycle, "consumed");
    assert.deepEqual(body.authorizations[0].events.map(event => event.type), ["issued", "consumed"]);
    assert.equal(body.authorizations[0].events[1].at, "2099-01-01T00:04:00.000Z");
  } finally {
    sqlite.close();
  }
});

test("Migration 0017 keeps authorization audit receipts append-only and unique by event type", () => {
  const { sqlite } = fixture();
  try {
    insertAuthorization(sqlite, 3, "issued");
    const eventId = "manual-resume-issued-event-0003";
    assert.throws(
      () => sqlite.prepare("UPDATE owner_manual_resume_authorization_audit SET event_at=? WHERE event_id=?")
        .run("2099-01-01T00:01:00.000Z", eventId),
      /append-only/
    );
    assert.throws(
      () => sqlite.prepare("DELETE FROM owner_manual_resume_authorization_audit WHERE event_id=?").run(eventId),
      /append-only/
    );
    assert.throws(
      () => sqlite.prepare(`
        INSERT INTO owner_manual_resume_authorization_audit
          (event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at)
        VALUES (?, ?, 'owner', 73, ?, 'issued', ?)
      `).run("manual-resume-duplicate-event-0003", "manual-resume-auth-0003", "3".repeat(64), "2099-01-01T00:00:00.000Z"),
      /UNIQUE/
    );
  } finally {
    sqlite.close();
  }
});

test("Migration 0017 rejects out-of-window transitions and receipts that contradict persisted state", () => {
  const { sqlite } = fixture();
  try {
    insertAuthorization(sqlite, 4, "issued");
    assert.throws(
      () => sqlite.prepare("UPDATE owner_manual_resume_authorizations SET revoked_at=? WHERE authorization_id=?")
        .run("2099-01-01T00:00:00.000Z", "manual-resume-auth-0004"),
      /Invalid or out-of-window/
    );
    assert.throws(
      () => sqlite.prepare("UPDATE owner_manual_resume_authorizations SET consumed_at=?, consumed_by='owner' WHERE authorization_id=?")
        .run("2099-01-01T00:15:00.000Z", "manual-resume-auth-0004"),
      /Invalid or out-of-window/
    );
    assert.throws(
      () => sqlite.prepare(`
        INSERT INTO owner_manual_resume_authorization_audit
          (event_id, authorization_id, owner_id, task_id, inspection_digest, event_type, event_at)
        VALUES (?, ?, 'owner', 73, ?, 'consumed', ?)
      `).run("manual-resume-wrong-state-event-0004", "manual-resume-auth-0004", "4".repeat(64), "2099-01-01T00:04:00.000Z"),
      /does not match authorization lifecycle state/
    );
  } finally {
    sqlite.close();
  }
});

console.log("Owner manual-resume authorization inspection SQLite tests passed.");
