
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskHistoryDashboardPageRoute
} from "../src/agents/agent-task-history-dashboard-page.js";

function makeRequest(path = "/agent-task-history", method = "GET") {
  return new Request(`https://example.com${path}`, { method });
}

test("returns null for unrelated paths", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest("/health")
  );

  assert.equal(response, null);
});

test("serves the dashboard for GET requests", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("Content-Type"),
    /text\/html; charset=UTF-8/
  );

  const html = await response.text();

  assert.match(html, /تاریخچهٔ کارهای ایجنت‌ها/);
  assert.match(html, /دریافت تاریخچهٔ کارها/);
  assert.match(html, /فهرست کارها/);
});

test("rejects non-GET methods", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const response = await handleAgentTaskHistoryDashboardPageRoute(
      makeRequest("/agent-task-history", method)
    );

    assert.equal(response.status, 405, method);
  }
});

test("sets secure headers on successful responses", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
});

test("sets secure headers on rejected methods", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest("/agent-task-history", "POST")
  );

  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
});

test("uses password input for the admin token", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(html, /id="token" type="password"/);
  assert.match(html, /autocomplete="off"/);
  assert.match(html, /ADMIN_API_TOKEN/);
});

test("does not persist the admin token in browser storage", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.equal(html.includes("localStorage"), false);
  assert.equal(html.includes("sessionStorage"), false);
});

test("requests only the read-only task history endpoint", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(
    html,
    /\/api\/agent-tasks\/history\?limit=50/
  );

  assert.match(html, /method:\s*"GET"/);
  assert.match(html, /Authorization/);
});

test("includes task search and status filters", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(html, /id="search"/);
  assert.match(html, /id="statusFilter"/);
  assert.match(html, /renderTasks/);
  assert.match(html, /task\.taskId/);
  assert.match(html, /task\.agentId/);
  assert.match(html, /task\.taskType/);
});

test("renders safe task metadata fields", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  for (const field of [
    "taskId",
    "agentId",
    "taskType",
    "status",
    "projectId",
    "characterId",
    "contentId",
    "priority",
    "attempts",
    "createdAt",
    "startedAt",
    "completedAt"
  ]) {
    assert.ok(html.includes(`task.${field}`), `Missing ${field}`);
  }
});

test("escapes dynamic values before inserting them into HTML", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(html, /function safe\(value\)/);
  assert.match(html, /&amp;/);
  assert.match(html, /&lt;/);
  assert.match(html, /&gt;/);
  assert.match(html, /&#39;/);
  assert.match(html, /safe\(task\.agentId/);
  assert.match(html, /safe\(task\.taskType/);
});

test("checks all required read-only safety flags", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(html, /safety\.readOnly === true/);
  assert.match(html, /safety\.taskExecutionEnabled === false/);
  assert.match(html, /safety\.aiCallsEnabled === false/);
  assert.match(html, /safety\.paidServicesEnabled === false/);
});

test("does not expose task mutation or execution controls", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.equal(html.includes("/claim"), false);
  assert.equal(html.includes("/complete"), false);
  assert.equal(html.includes("/fail"), false);
  assert.equal(html.includes("method: \"POST\""), false);
});

console.log("Agent Task History Dashboard Page tests passed.");
console.log("Dashboard security, privacy and read-only checks completed.");
console.log("No AI calls or paid services were used.");
