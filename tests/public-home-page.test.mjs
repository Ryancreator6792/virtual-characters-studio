import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

function makeRequest(path = "/", method = "GET") {
  return new Request(\`https://example.com\${path}\`, { method });
}

test("root route serves the public English fantasy homepage", async () => {
  const response = await worker.fetch(makeRequest(), {}, {});
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.match(html, /Create beyond/);
  assert.match(html, /A new era of storytelling/);
  assert.match(html, /moonlit fantasy castle/);
  assert.match(html, /Explore the worlds waiting to be imagined/);
  assert.match(html, /Worlds of wonder/);
  assert.match(html, /Icons in the making/);
  assert.match(html, /Stories beyond limits/);
  assert.match(html, /Characters with depth/);
  assert.match(html, /One connected studio/);
  assert.match(html, /lang="en"/);
  assert.match(html, /dir="ltr"/);
});

test("fantasy homepage artwork is self-contained and requests no external assets", async () => {
  const response = await worker.fetch(makeRequest(), {}, {});
  const html = await response.text();

  assert.match(html, /class="castle"/);
  assert.match(html, /class="moon"/);
  assert.match(html, /class="floating-island"/);
  assert.match(html, /class="world-art realm"/);
  assert.doesNotMatch(html, /<img\\b/i);
  assert.doesNotMatch(html, /<script\\b/i);
  assert.doesNotMatch(html, /https?:\\/\\//i);
});

test("public homepage applies browser security headers", async () => {
  const response = await worker.fetch(makeRequest(), {}, {});

  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("X-Frame-Options"), "DENY");
  assert.equal(response.headers.get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.match(response.headers.get("Content-Security-Policy"), /default-src 'none'/);
  assert.match(response.headers.get("Content-Security-Policy"), /frame-ancestors 'none'/);
  assert.match(response.headers.get("Permissions-Policy"), /camera=\\(\\)/);
});

test("public homepage does not call D1 or Workers AI", async () => {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    DB: { prepare() { databaseCalls += 1; throw new Error("Public homepage must not query D1."); } },
    AI: { async run() { aiCalls += 1; throw new Error("Public homepage must not invoke Workers AI."); } }
  };

  const response = await worker.fetch(makeRequest(), env, {});

  assert.equal(response.status, 200);
  assert.equal(databaseCalls, 0);
  assert.equal(aiCalls, 0);
});

test("root route supports HEAD without returning an HTML body", async () => {
  const response = await worker.fetch(makeRequest("/", "HEAD"), {}, {});
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.equal(body, "");
  assert.match(response.headers.get("Content-Type"), /text\\/html/);
});

test("root route rejects unsupported methods", async () => {
  const response = await worker.fetch(makeRequest("/", "POST"), {}, {});
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET, HEAD");
});

test("health endpoint remains JSON and is not replaced by the homepage", async () => {
  const response = await worker.fetch(makeRequest("/health"), {}, {});
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.status, "healthy");
});

test("internal Character Studio route remains separate", async () => {
  const response = await worker.fetch(makeRequest("/character-studio"), {}, {});
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /ADMIN_API_TOKEN/);
  assert.doesNotMatch(html, /Create beyond/);
});

console.log("Public fantasy homepage route and security tests passed.");
