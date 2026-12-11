
import {
  getAgentTask
} from "./agent-task-engine.js";

const MAX_REPORT_LENGTH = 250_000;

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function isAuthorized(request, env) {
  const token = env?.ADMIN_API_TOKEN;

  return Boolean(
    token &&
    request.headers.get("Authorization") === `Bearer ${token}`
  );
}

function validDatabase(db) {
  return Boolean(
    db &&
    typeof db.prepare === "function"
  );
}

function isValidQualityReport(report) {
  if (
    !report ||
    typeof report !== "object" ||
    Array.isArray(report)
  ) {
    return false;
  }

  if (
    report.documentType !== "episode_subtitle_quality_report" ||
    report.schemaVersion !== "1.0.0" ||
    !["passed", "review_required"].includes(report.status)
  ) {
    return false;
  }

  if (
    !report.source ||
    typeof report.source !== "object" ||
    Array.isArray(report.source) ||
    !report.metrics ||
    typeof report.metrics !== "object" ||
    Array.isArray(report.metrics) ||
    !report.review ||
    typeof report.review !== "object" ||
    Array.isArray(report.review)
  ) {
    return false;
  }

  if (
    typeof report.source.language !== "string" ||
    !report.source.language.trim() ||
    !Number.isSafeInteger(report.source.cueCount) ||
    report.source.cueCount < 1 ||
    !Number.isSafeInteger(report.warningCount) ||
    report.warningCount < 0 ||
    !Array.isArray(report.warnings)
  ) {
    return false;
  }

  if (
    report.warnings.length !== report.warningCount
  ) {
    return false;
  }

  if (
    report.review.requiresHumanReview !== true ||
    report.review.audioSynchronizationVerified !== false ||
    report.review.translationVerified !== false ||
    report.review.publishingApproved !== false
  ) {
    return false;
  }

  return true;
}

export async function handleSubtitleQualityReportRoute(
  request,
  env
) {
  const url = new URL(request.url);

  const match = url.pathname.match(
    /^\/api\/agent-tasks\/([1-9][0-9]*)\/subtitles\/quality$/
  );

  if (!match) {
    return null;
  }

  if (request.method !== "GET") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  if (!validDatabase(env?.DB)) {
    return jsonResponse({
      error: "Subtitle database is unavailable."
    }, 503);
  }

  const taskId = Number(match[1]);

  if (
    !Number.isSafeInteger(taskId) ||
    taskId < 1
  ) {
    return jsonResponse({
      error: "Invalid task ID."
    }, 400);
  }

  let task;

  try {
    task = await getAgentTask({
      db: env.DB,
      taskId
    });
  } catch {
    return jsonResponse({
      error: "Subtitle task could not be loaded."
    }, 500);
  }

  if (!task) {
    return jsonResponse({
      error: "Subtitle task not found."
    }, 404);
  }

  if (
    task.taskType !== "episode_subtitles_create" ||
    task.agentId !== "localization_manager"
  ) {
    return jsonResponse({
      error: "This task is not a subtitle task."
    }, 404);
  }

  if (task.status !== "completed") {
    return jsonResponse({
      error: "Subtitle task is not completed."
    }, 409);
  }

  const qualityReport = task.outputData?.qualityReport;

  if (!isValidQualityReport(qualityReport)) {
    return jsonResponse({
      error: "Subtitle quality report is unavailable or invalid."
    }, 422);
  }

  let serializedReport;

  try {
    serializedReport = JSON.stringify(qualityReport);
  } catch {
    return jsonResponse({
      error: "Subtitle quality report is invalid."
    }, 422);
  }

  if (
    typeof serializedReport !== "string" ||
    serializedReport.length > MAX_REPORT_LENGTH
  ) {
    return jsonResponse({
      error: "Subtitle quality report is too large."
    }, 422);
  }

  return jsonResponse({
    success: true,
    taskId,
    qualityReport
  });
}
