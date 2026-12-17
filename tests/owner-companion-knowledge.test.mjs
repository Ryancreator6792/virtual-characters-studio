import test from "node:test";
import assert from "node:assert/strict";

import {
  searchOwnerCompanionKnowledge
} from "../src/companion/owner-companion-knowledge.js";

import {
  handleOwnerCompanionChatRoute
} from "../src/companion/owner-companion-chat-route.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/chat";

function makeAccess(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

function makePost(message, locale = "fa") {
  return new Request("https://vcs.example.workers.dev" + PATH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, locale })
  });
}

test("knowledge search returns permission defaults with canonical source provenance", () => {
  const results = searchOwnerCompanionKnowledge("مجوزهای نوشتن پیش فرض", {
    locale: "fa"
  });
  assert.ok(results.length > 0);
  assert.ok(results.some(item => item.id === "permission-defaults"));
  const permission = results.find(item => item.id === "permission-defaults");
  assert.equal(permission.source, "docs/owner-companion-permission-model.md");
  assert.match(permission.section, /Security defaults/);
  assert.match(permission.answer, /پیش‌فرض خاموش/);
});

test("knowledge search supports English responses and bounded result counts", () => {
  const results = searchOwnerCompanionKnowledge("default write permissions", {
    locale: "en",
    limit: 2
  });
  assert.ok(results.length > 0);
  assert.ok(results.length <= 2);
  assert.match(results[0].answer, /default to off/i);
  assert.equal(results[0].title.length > 0, true);
});

test("knowledge search returns no unsupported matches for unrelated questions", () => {
  assert.deepEqual(
    searchOwnerCompanionKnowledge("نتایج مسابقات فوتبال امروز"),
    []
  );
});

test("Owner Companion answers documentation questions without operational database access", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makePost("مجوزهای نوشتن پیش فرض چه وضعیتی دارند؟"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.intent, "knowledge");
  assert.match(body.answer, /پیش‌فرض خاموش/);
  assert.ok(body.evidence.some(item =>
    item.label.includes("docs/owner-companion-permission-model.md")
  ));
  assert.equal(body.safety.readOnly, true);
  assert.equal(body.safety.databaseWrites, false);
  assert.equal(body.safety.aiModelCalls, false);
});

test("Owner Companion refuses to guess when approved documentation has no match", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makePost("نتایج مسابقات فوتبال امروز چیست؟"),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.intent, "guidance");
  assert.match(body.answer, /پاسخ قطعی نمی‌دهم/);
  assert.deepEqual(body.evidence, []);
  assert.equal(body.safety.databaseWrites, false);
});
