
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleVisualExecutionPlanReviewDashboardPageRoute
} from "../src/agents/visual-execution-plan-review-dashboard-page.js";

function createRequest(path, method = "GET") {
  return new Request(`https://example.com${path}`, {
    method
  });
}

test("review dashboard ignores unrelated paths", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/agent-task-allocation")
    );

  assert.equal(response, null);
});

test("review dashboard allows GET requests", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("Content-Type"),
    /text\/html/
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

test("review dashboard includes plan listing and selection", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(html, /دریافت فهرست طرح‌های آماده/);
  assert.match(html, /planSelect/);
  assert.match(html, /\/api\/visual-execution-plans\?limit=50/);
  assert.match(html, /\/api\/agent-tasks\//);
});

test("review dashboard includes owner approval and rejection", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(html, /تأیید طرح/);
  assert.match(html, /رد و درخواست اصلاح/);
  assert.match(html, /\/review/);
  assert.match(html, /\/reviews/);
  assert.match(html, /window\.confirm/);
});

test("review dashboard requires a rejection note", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(
    html,
    /decision === "rejected" && !note/
  );

  assert.match(html, /برای رد طرح، دلیل یا درخواست اصلاح را بنویس/);
});

test("review dashboard does not persist the admin token", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(html, /type="password"/);
  assert.match(html, /let currentToken = null/);
  assert.doesNotMatch(html, /localStorage/);
  assert.doesNotMatch(html, /sessionStorage/);
});

test("review dashboard clearly keeps generation and publishing disabled", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(html, /ساخت تصویر همچنان خاموش است/);
  assert.match(html, /هوش مصنوعی بیرونی: خاموش/);
  assert.match(html, /پرداخت: خاموش/);
  assert.match(html, /انتشار: خاموش/);
});

test("review dashboard rejects non-GET requests", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest(
        "/visual-execution-plan-review",
        "POST"
      )
    );

  assert.equal(response.status, 405);
  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );
});


test("review dashboard marks decisions without an explicit current-version match as stale", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(html, /review\.matchesCurrentPlan !== true/);
  assert.match(html, /Stale review version/);
  assert.match(html, /different plan version/);
  assert.match(html, /history\.stale/);
});

console.log("Visual Execution Plan Review Dashboard tests passed.");
console.log("Dashboard routing and security headers verified.");
console.log("Owner review controls and token handling verified.");
console.log("Generation, paid AI and publishing remain disabled.");


test("review dashboard displays read-only current-version preflight provenance", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(html, /id="preflightPanel"/);
  assert.match(html, /id="preflightStatus"/);
  assert.match(html, /id="preflightProvenance"/);
  assert.match(html, /\/api\/visual-execution-plans\/" \+ taskId \+ "\/preflight/);
  assert.match(html, /generationAuthorized !== false/);
  assert.match(html, /separateGenerationAuthorizationRequired !== true/);
  assert.match(html, /Separate generation authorization is still required/);
  assert.match(html, /Do not infer approval/);
});

test("review dashboard refreshes preflight after owner review history changes", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      createRequest("/visual-execution-plan-review")
    );

  const html = await response.text();

  assert.match(html, /await loadPreflight\(currentTaskId, currentToken\)/);
  assert.match(html, /await loadPreflight\(taskId, token\)/);
});
