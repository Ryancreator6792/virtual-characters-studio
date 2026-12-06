
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

function makeRequest(path, method = "GET") {
  return new Request(`https://example.com${path}`, {
    method
  });
}

test("main Worker serves the System Observer dashboard page", async () => {
  const response = await worker.fetch(
    makeRequest("/system-observer"),
    {},
    {}
  );

  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("Content-Type"),
    /text\/html/
  );
  assert.match(html, /مرکز پایش ایجنت‌ها/);
  assert.match(html, /\/api\/system\/observer/);
  assert.match(html, /ADMIN_API_TOKEN/);
});

test("dashboard renders stale task metrics and detail fields", async () => {
  const response = await worker.fetch(
    makeRequest("/system-observer"),
    {},
    {}
  );

  const html = await response.text();

  assert.equal(response.status, 200);

  assert.match(html, /staleTaskTotal/);
  assert.match(html, /جزئیات وظایف معطل‌مانده/);
  assert.match(html, /id="staleTasks"/);

  assert.match(html, /task\.taskId/);
  assert.match(html, /task\.agentId/);
  assert.match(html, /task\.taskType/);
  assert.match(html, /task\.status/);
  assert.match(html, /task\.createdAt/);
  assert.match(html, /task\.startedAt/);
  assert.match(html, /task\.staleSince/);

  assert.match(html, /renderStaleTasks/);
  assert.match(html, /safe\(task\.taskId\)/);
  assert.match(html, /safe\(task\.agentId/);
  assert.match(html, /safe\(task\.taskType/);
});

test("dashboard does not render private task input, output or error fields", async () => {
  const response = await worker.fetch(
    makeRequest("/system-observer"),
    {},
    {}
  );

  const html = await response.text();

  assert.doesNotMatch(
    html,
    /task\.(input_data|output_data|error_message)/
  );

  assert.doesNotMatch(
    html,
    /task\.(inputData|outputData|errorMessage)/
  );

  assert.match(
    html,
    /textContent\s*=\s*JSON\.stringify\(report/
  );
});

test("dashboard escapes dynamic stale task values before HTML rendering", async () => {
  const response = await worker.fetch(
    makeRequest("/system-observer"),
    {},
    {}
  );

  const html = await response.text();

  assert.match(html, /function safe\(value\)/);
  assert.match(html, /replace\(\/\[&<>/);
  assert.match(html, /safe\(task\.agentId/);
  assert.match(html, /safe\(task\.taskType/);
  assert.match(html, /safe\(task\.status/);
});

test("System Observer dashboard is served with security headers", async () => {
  const response = await worker.fetch(
    makeRequest("/system-observer"),
    {},
    {}
  );

  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );
  assert.equal(
    response.headers.get("X-Content-Type-Options"),
    "nosniff"
  );
  assert.equal(
    response.headers.get("Referrer-Policy"),
    "no-referrer"
  );
});

test("System Observer dashboard rejects unsupported methods", async () => {
  const response = await worker.fetch(
    makeRequest("/system-observer", "POST"),
    {},
    {}
  );

  assert.equal(response.status, 405);
  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );
});

test("dashboard page does not access database or invoke AI", async () => {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    DB: {
      prepare() {
        databaseCalls += 1;
        throw new Error("Dashboard page must not query the database.");
      }
    },
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("Dashboard page must not invoke AI.");
      }
    }
  };

  const response = await worker.fetch(
    makeRequest("/system-observer"),
    env,
    {}
  );

  assert.equal(response.status, 200);
  assert.equal(databaseCalls, 0);
  assert.equal(aiCalls, 0);
});

console.log("System Observer dashboard integration tests passed.");
console.log("Stale task metrics and safe detail rendering verified.");
console.log("Private task fields are excluded from dashboard rendering.");
console.log("Dashboard security and read-only behavior verified.");
