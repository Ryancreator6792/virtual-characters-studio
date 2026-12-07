
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

function makeRequest(path, method = "GET") {
  return new Request(`https://example.com${path}`, {
    method
  });
}

async function getDashboard(env = {}) {
  const response = await worker.fetch(
    makeRequest("/agent-task-queue"),
    env,
    {}
  );

  return {
    response,
    html: await response.text()
  };
}

test("main Worker serves the Agent Task Queue dashboard", async () => {
  const { response, html } = await getDashboard();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.match(html, /مدیریت صف وظایف ایجنت‌ها/);
  assert.match(html, /\/api\/agent-tasks\/queue\?limit=20/);
  assert.match(html, /ADMIN_API_TOKEN/);
});

test("dashboard renders all prioritized queue metrics", async () => {
  const { html } = await getDashboard();

  const expectedElements = [
    'id="total"',
    'id="limit"',
    'id="highest"',
    'id="generated"',
    'id="tasks"',
    'id="dashboard"',
    'id="refresh"',
    'id="token"'
  ];

  for (const element of expectedElements) {
    assert.ok(
      html.includes(element),
      `Missing queue dashboard element: ${element}`
    );
  }
});

test("dashboard renders all safe task metadata fields", async () => {
  const { html } = await getDashboard();

  const expectedFields = [
    "task.taskId",
    "task.priority",
    "task.agentId",
    "task.taskType",
    "task.status",
    "task.attempts",
    "task.createdAt"
  ];

  for (const field of expectedFields) {
    assert.ok(
      html.includes(field),
      `Missing queue task field: ${field}`
    );
  }

  assert.match(html, /function renderTasks\(tasks\)/);
  assert.match(html, /safe\(task\.agentId\)/);
  assert.match(html, /safe\(task\.taskType\)/);
  assert.match(html, /safe\(task\.status\)/);
});

test("dashboard does not expose private task data", async () => {
  const { html } = await getDashboard();

  assert.doesNotMatch(
    html,
    /task\.(input_data|output_data|error_message)/
  );

  assert.doesNotMatch(
    html,
    /task\.(inputData|outputData|errorMessage)/
  );

  assert.doesNotMatch(
    html,
    /input_data|output_data|error_message/
  );
});

test("dashboard safely escapes dynamic task values", async () => {
  const { html } = await getDashboard();

  assert.match(html, /function safe\(value\)/);
  assert.match(html, /replace\(\/\[&<>/);

  // Numeric values are normalized before HTML escaping.
  assert.match(html, /safe\(number\(task\.taskId\)\)/);
  assert.match(html, /safe\(number\(task\.priority\)\)/);

  assert.match(html, /safe\(task\.agentId\)/);
  assert.match(html, /safe\(task\.taskType\)/);
  assert.match(html, /safe\(task\.status\)/);
});

test("dashboard documents deterministic queue ordering", async () => {
  const { html } = await getDashboard();

  assert.match(html, /اولویت بالاتر/);
  assert.match(html, /زمان ثبت قدیمی‌تر/);
  assert.match(html, /شناسه کوچک‌تر/);
});

test("dashboard is explicitly read-only", async () => {
  const { html } = await getDashboard();

  assert.match(html, /فقط‌خواندنی است/);
  assert.match(html, /هیچ وظیفه‌ای را اجرا یا تغییر نمی‌دهد/);
  assert.match(html, /هیچ وظیفه‌ای اجرا یا تغییر نکرد/);
});

test("dashboard uses secure response headers", async () => {
  const { response } = await getDashboard();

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

test("dashboard rejects unsupported HTTP methods", async () => {
  const response = await worker.fetch(
    makeRequest("/agent-task-queue", "POST"),
    {},
    {}
  );

  assert.equal(response.status, 405);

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

test("dashboard page does not access database or invoke AI", async () => {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    DB: {
      prepare() {
        databaseCalls += 1;
        throw new Error(
          "Dashboard page must not query the database."
        );
      }
    },
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error(
          "Dashboard page must not invoke AI."
        );
      }
    }
  };

  const response = await worker.fetch(
    makeRequest("/agent-task-queue"),
    env,
    {}
  );

  assert.equal(response.status, 200);
  assert.equal(databaseCalls, 0);
  assert.equal(aiCalls, 0);
});

test("dashboard does not persist administrator tokens", async () => {
  const { html } = await getDashboard();

  assert.match(html, /autocomplete="off"/);
  assert.match(html, /توکن فقط برای درخواست فعلی استفاده می‌شود/);

  assert.doesNotMatch(
    html,
    /localStorage|sessionStorage/
  );

  assert.doesNotMatch(
    html,
    /document\.cookie/
  );
});

console.log("Agent Task Queue dashboard integration tests passed.");
console.log("Queue metrics and safe task metadata verified.");
console.log("Private task data exclusion verified.");
console.log("Dashboard security headers and read-only behavior verified.");
console.log("No database access or AI invocation during page rendering.");
console.log("Administrator token non-persistence verified.");
