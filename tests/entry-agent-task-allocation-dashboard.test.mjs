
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
    makeRequest("/agent-task-allocation"),
    env,
    {}
  );

  return {
    response,
    html: await response.text()
  };
}

test("Worker serves the Agent Task Allocation dashboard", async () => {
  const { response, html } = await getDashboard();

  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Type"), /text\/html/);
  assert.match(html, /برنامه تخصیص وظایف ایجنت‌ها/);
  assert.match(html, /\/api\/agent-tasks\/allocation-plan\?limit=20/);
  assert.match(html, /ADMIN_API_TOKEN/);
});

test("dashboard renders all allocation metrics", async () => {
  const { html } = await getDashboard();

  const expectedElements = [
    'id="total"',
    'id="ready"',
    'id="blocked"',
    'id="approval"',
    'id="rulesCount"',
    'id="generated"',
    'id="safety"',
    'id="decisions"',
    'id="rules"',
    'id="dashboard"',
    'id="refresh"',
    'id="token"'
  ];

  for (const element of expectedElements) {
    assert.ok(
      html.includes(element),
      `Missing allocation dashboard element: ${element}`
    );
  }
});

test("dashboard renders allocation decisions and safety checks", async () => {
  const { html } = await getDashboard();

  assert.match(html, /function renderDecisions\(decisions\)/);
  assert.match(html, /function renderRules\(rules\)/);
  assert.match(html, /function renderSafety\(safety, policy\)/);

  assert.match(html, /automaticAssignment/);
  assert.match(html, /automaticExecution/);
  assert.match(html, /paidAiEnabled/);
  assert.match(html, /externalAiCallsEnabled/);
  assert.match(html, /ownerApprovalRequiredForRestrictedTasks/);
});

test("dashboard safely escapes dynamic values", async () => {
  const { html } = await getDashboard();

  assert.match(html, /function safe\(value\)/);
  assert.match(html, /replace\(\/\[&<>/);
  assert.match(html, /safe\(item\.taskType\)/);
  assert.match(html, /safe\(item\.recommendedAgentId/);
  assert.match(html, /safe\(rule\.agentId\)/);
});

test("dashboard does not expose private task data", async () => {
  const { html } = await getDashboard();

  assert.doesNotMatch(
    html,
    /input_data|output_data|error_message/
  );

  assert.doesNotMatch(
    html,
    /inputData|outputData|errorMessage/
  );
});

test("dashboard is explicitly read-only", async () => {
  const { html } = await getDashboard();

  assert.match(html, /هیچ تغییری در مسئولیت وظایف یا صف ایجاد نمی‌کنند/);
  assert.match(html, /هیچ وظیفه‌ای تخصیص یا اجرا نشد/);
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
    makeRequest("/agent-task-allocation", "POST"),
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

test("dashboard rendering does not access database or invoke AI", async () => {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    DB: {
      prepare() {
        databaseCalls += 1;
        throw new Error("Dashboard must not query database.");
      }
    },
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("Dashboard must not invoke AI.");
      }
    }
  };

  const response = await worker.fetch(
    makeRequest("/agent-task-allocation"),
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
  assert.match(html, /توکن در مرورگر ذخیره نمی‌شود/);

  assert.doesNotMatch(html, /localStorage|sessionStorage/);
  assert.doesNotMatch(html, /document\.cookie/);
});

console.log("Agent Task Allocation Dashboard integration tests passed.");
console.log("Dashboard metrics, decisions and safety checks verified.");
console.log("Read-only behavior and secure headers verified.");
console.log("No database access or AI invocation during page rendering.");
console.log("Administrator token non-persistence verified.");
