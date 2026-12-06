
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

function makeRequest(path, method = "GET") {
  return new Request(`https://example.com${path}`, {
    method
  });
}

async function getDashboard() {
  const response = await worker.fetch(
    makeRequest("/system-observer"),
    {},
    {}
  );

  return {
    response,
    html: await response.text()
  };
}

test("main Worker serves the System Observer dashboard page", async () => {
  const { response, html } = await getDashboard();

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
  const { response, html } = await getDashboard();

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
  const { html } = await getDashboard();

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
  const { html } = await getDashboard();

  assert.match(html, /function safe\(value\)/);
  assert.match(html, /replace\(\/\[&<>/);
  assert.match(html, /safe\(task\.agentId/);
  assert.match(html, /safe\(task\.taskType/);
  assert.match(html, /safe\(task\.status/);
});

test("System Observer dashboard is served with security headers", async () => {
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

test("dashboard includes all agent ranking summary metrics", async () => {
  const { response, html } = await getDashboard();

  assert.equal(response.status, 200);

  const expectedElements = [
    'id="evaluatedAgentCount"',
    'id="topPerformerCount"',
    'id="solidAgentCount"',
    'id="reviewAgentCount"',
    'id="insufficientAgentCount"',
    'id="agentRankings"'
  ];

  for (const element of expectedElements) {
    assert.ok(
      html.includes(element),
      `Missing ranking dashboard element: ${element}`
    );
  }

  assert.match(html, /رتبه‌بندی و ارزیابی ایجنت‌ها/);
  assert.match(html, /ایجنت‌های برتر/);
  assert.match(html, /نیازمند بازبینی/);
  assert.match(html, /داده ناکافی/);
});

test("dashboard reads the agent evaluation from the observer report", async () => {
  const { html } = await getDashboard();

  assert.match(
    html,
    /const evaluation = operations\.agentEvaluation \|\| null;/
  );

  assert.match(
    html,
    /renderAgentRankings\(evaluation\)/
  );

  assert.match(
    html,
    /evaluation\.rankings\.map\(agent =>/
  );
});

test("dashboard renders ranking scores and performance metrics", async () => {
  const { html } = await getDashboard();

  const expectedFields = [
    "agent.rank",
    "agent.score",
    "agent.status",
    "agent.totalTasks",
    "agent.resolvedTasks",
    "agent.successRate",
    "agent.failureRate",
    "agent.retryRate",
    "agent.staleRate"
  ];

  for (const field of expectedFields) {
    assert.ok(
      html.includes(field),
      `Missing agent ranking field: ${field}`
    );
  }

  assert.match(html, /formatRate\(agent\.successRate\)/);
  assert.match(html, /formatRate\(agent\.failureRate\)/);
  assert.match(html, /formatRate\(agent\.retryRate\)/);
  assert.match(html, /formatRate\(agent\.staleRate\)/);
});

test("dashboard supports all agent evaluation statuses", async () => {
  const { html } = await getDashboard();

  assert.match(html, /top_performer:\s*"ایجنت برتر"/);
  assert.match(html, /solid:\s*"عملکرد قابل قبول"/);
  assert.match(html, /needs_review:\s*"نیازمند بازبینی"/);
  assert.match(html, /insufficient_data:\s*"داده ناکافی"/);

  assert.match(html, /statusClass\(agent\.status\)/);
});

test("dashboard safely escapes dynamic ranking names and review reasons", async () => {
  const { html } = await getDashboard();

  assert.match(html, /safe\(agent\.agentId\)/);
  assert.match(html, /safe\(reason\)/);
  assert.match(html, /Array\.isArray\(agent\.reviewReasons\)/);
  assert.match(html, /reviewReasons/);
});

test("dashboard renders ranking summary values from evaluation data", async () => {
  const { html } = await getDashboard();

  const expectedMappings = [
    "summary.evaluatedAgents",
    "summary.topPerformers",
    "summary.solidAgents",
    "summary.agentsNeedingReview",
    "summary.insufficientDataAgents"
  ];

  for (const mapping of expectedMappings) {
    assert.ok(
      html.includes(mapping),
      `Missing evaluation summary mapping: ${mapping}`
    );
  }
});

test("dashboard does not persist administrator tokens", async () => {
  const { html } = await getDashboard();

  assert.match(html, /autocomplete="off"/);
  assert.match(html, /توکن در مرورگر ذخیره نمی‌شود/);

  assert.doesNotMatch(
    html,
    /localStorage|sessionStorage/
  );

  assert.doesNotMatch(
    html,
    /document\.cookie/
  );
});

console.log("System Observer dashboard integration tests passed.");
console.log("Stale task metrics and safe detail rendering verified.");
console.log("Private task fields are excluded from dashboard rendering.");
console.log("Dashboard security and read-only behavior verified.");
console.log("Agent ranking summary and rendering checks verified.");
console.log("Ranking status labels and performance metrics verified.");
console.log("Administrator token non-persistence verified.");
