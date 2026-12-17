import test from "node:test";
import assert from "node:assert/strict";

import {
  classifyOwnerQuestion,
  handleOwnerCompanionChatRoute
} from "../src/companion/owner-companion-chat-route.js";

const OWNER_EMAIL = "owner@example.com";
const PATH = "/api/companion/owner/chat";

function makeRequest(path = PATH, method = "GET", body) {
  return new Request("https://vcs.example.workers.dev" + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function makeAccess(email = OWNER_EMAIL) {
  return { async getIdentity() { return { email }; } };
}

test("chat route ignores unrelated paths", async () => {
  assert.equal(
    await handleOwnerCompanionChatRoute(
      makeRequest("/health"), {}, makeAccess()
    ),
    null
  );
});

test("chat page requires authenticated owner identity", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(), {}, undefined
  );
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Unauthorized." });
});

test("chat page rejects a non-owner identity", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, makeAccess("other@example.com")
  );
  assert.equal(response.status, 403);
});

test("GET returns a protected Persian read-only chat interface without database access", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, makeAccess()
  );
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.match(html, /VCS Owner Companion/);
  assert.match(html, /حالت امن فعال/);
  assert.match(html, /مدل مولد AI و عملیات اجرایی هنوز فعال نیستند/);
});

test("unsupported methods are rejected", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "PUT"), { OWNER_ACCESS_EMAIL: OWNER_EMAIL }, makeAccess()
  );
  assert.equal(response.status, 405);
});

test("POST rejects malformed and oversized messages before reading platform data", async () => {
  const env = { OWNER_ACCESS_EMAIL: OWNER_EMAIL };
  const malformed = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "   " }), env, makeAccess()
  );
  assert.equal(malformed.status, 400);

  const oversized = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "x".repeat(2001) }), env, makeAccess()
  );
  assert.equal(oversized.status, 400);
});

test("POST fails closed when the operational database is unavailable", async () => {
  const response = await handleOwnerCompanionChatRoute(
    makeRequest(PATH, "POST", { message: "وضعیت سیستم چطوره؟" }),
    { OWNER_ACCESS_EMAIL: OWNER_EMAIL },
    makeAccess()
  );
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "Operations database is unavailable."
  });
});

test("question classifier recognizes supported read-only report topics", () => {
  assert.equal(classifyOwnerQuestion("وضعیت سلامت پلتفرم"), "health");
  assert.equal(classifyOwnerQuestion("فهرست ایجنت‌ها"), "agents");
  assert.equal(classifyOwnerQuestion("صف وظایف و تسک‌ها"), "queue");
  assert.equal(classifyOwnerQuestion("گزارش بودجه و هزینه"), "budget");
  assert.equal(classifyOwnerQuestion("یک سوال خارج از محدوده"), "guidance");
  assert.equal(classifyOwnerQuestion("مجوزهای نوشتن چه وضعیتی دارند؟"), "guidance");
});

console.log("Owner Companion text chat tests passed.");
