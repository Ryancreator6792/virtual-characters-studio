
import {
  getAgentTask
} from "./agent-task-engine.js";

const MAX_REPORT_LENGTH = 250_000;
const REQUIRED_METRICS = [
  "totalCharacters",
  "totalCueDurationMilliseconds",
  "maximumLineLength",
  "maximumReadingSpeed",
  "averageCharactersPerCue"
];

const REQUIRED_THRESHOLDS = [
  "maximumCharactersPerLine",
  "maximumCharactersPerSecond",
  "minimumCueDurationMilliseconds",
  "maximumCueDurationMilliseconds"
];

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

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function hasValidNumberFields(value, fields, minimum = 0) {
  return fields.every(field => (
    typeof value[field] === "number" &&
    Number.isFinite(value[field]) &&
    value[field] >= minimum
  ));
}

function isValidWarning(warning, cueCount) {
  return Boolean(
    isObject(warning) &&
    warning.severity === "warning" &&
    Number.isSafeInteger(warning.cueNumber) &&
    warning.cueNumber >= 1 &&
    warning.cueNumber <= cueCount &&
    typeof warning.code === "string" &&
    warning.code.trim().length > 0 &&
    warning.code.length <= 100 &&
    typeof warning.message === "string" &&
    warning.message.trim().length > 0 &&
    warning.message.length <= 1000
  );
}

function isValidWarningCounts(counts, warningCount) {
  if (!isObject(counts)) {
    return false;
  }

  const values = Object.values(counts);

  if (!values.every(value => (
    Number.isSafeInteger(value) &&
    value >= 0
  ))) {
    return false;
  }

  return values.reduce(
    (sum, value) => sum + value,
    0
  ) === warningCount;
}

function isValidQualityReport(report) {
  if (
    !isObject(report) ||
    report.documentType !== "episode_subtitle_quality_report" ||
    report.schemaVersion !== "1.0.0" ||
    !["passed", "review_required"].includes(report.status)
  ) {
    return false;
  }

  if (
    !isObject(report.source) ||
    !isObject(report.metrics) ||
    !isObject(report.thresholds) ||
    !isObject(report.review)
  ) {
    return false;
  }

  if (
    report.source.documentType !== "episode_subtitles" ||
    typeof report.source.language !== "string" ||
    !report.source.language.trim() ||
    report.source.language.length > 50 ||
    !Number.isSafeInteger(report.source.cueCount) ||
    report.source.cueCount < 1 ||
    report.source.cueCount > 4800
  ) {
    return false;
  }

  if (
    !hasValidNumberFields(
      report.metrics,
      REQUIRED_METRICS
    ) ||
    !hasValidNumberFields(
      report.thresholds,
      REQUIRED_THRESHOLDS,
      1
    )
  ) {
    return false;
  }

  if (
    report.thresholds.minimumCueDurationMilliseconds >
    report.thresholds.maximumCueDurationMilliseconds
  ) {
    return false;
  }

  if (
    !Number.isSafeInteger(report.warningCount) ||
    report.warningCount < 0 ||
    !Array.isArray(report.warnings) ||
    report.warnings.length !== report.warningCount
  ) {
    return false;
  }

  if (
    !report.warnings.every(warning =>
      isValidWarning(warning, report.source.cueCount)
    )
  ) {
    return false;
  }

  if (
    !isValidWarningCounts(
      report.warningCounts,
      report.warningCount
    )
  ) {
    return false;
  }

  if (
    report.warningCount === 0 &&
    report.status !== "passed"
  ) {
    return false;
  }

  if (
    report.warningCount > 0 &&
    report.status !== "review_required"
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

  if (
    report.createdBy !== "subtitle_quality_validator" ||
    typeof report.createdAt !== "string" ||
    !Number.isFinite(Date.parse(report.createdAt))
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
