
import { getAgentTask } from "./agent-task-engine.js";
import {
  handleSubtitleQualityReportRoute
} from "./subtitle-quality-report-route.js";
import {
  validateSubtitleQuality
} from "./subtitle-quality-validator.js";

const MAX_EXPORT_LENGTH = 2_000_000;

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

function validateStoredQualityReport(subtitles, freshReport) {
  const storedReport = subtitles?.qualityReport;

  if (
    !isObject(storedReport) ||
    storedReport.documentType !== "episode_subtitle_quality_report" ||
    storedReport.schemaVersion !== "1.0.0" ||
    !["passed", "review_required"].includes(storedReport.status) ||
    !Number.isSafeInteger(storedReport.warningCount) ||
    !Array.isArray(storedReport.warnings) ||
    !isObject(storedReport.warningCounts) ||
    !isObject(storedReport.source)
  ) {
    return false;
  }

  if (
    storedReport.status !== freshReport.status ||
    storedReport.warningCount !== freshReport.warningCount ||
    storedReport.source.documentType !== freshReport.source.documentType ||
    storedReport.source.language !== freshReport.source.language ||
    storedReport.source.cueCount !== freshReport.source.cueCount ||
    JSON.stringify(storedReport.warningCounts) !==
      JSON.stringify(freshReport.warningCounts) ||
    JSON.stringify(storedReport.warnings) !==
      JSON.stringify(freshReport.warnings)
  ) {
    return false;
  }

  return true;
}

export async function handleSubtitleExportRoute(request, env) {
  const qualityReportResponse =
    await handleSubtitleQualityReportRoute(request, env);

  if (qualityReportResponse) {
    return qualityReportResponse;
  }

  const url = new URL(request.url);

  const match = url.pathname.match(
    /^\/api\/agent-tasks\/([1-9][0-9]*)\/subtitles\/(srt|vtt)$/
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
  const format = match[2];

  if (!Number.isSafeInteger(taskId) || taskId < 1) {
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

  const subtitles = task.outputData;

  if (
    !isObject(subtitles) ||
    subtitles.documentType !== "episode_subtitles" ||
    !isObject(subtitles.exports)
  ) {
    return jsonResponse({
      error: "Stored subtitle output is invalid."
    }, 422);
  }

  let freshQualityReport;

  try {
    freshQualityReport = validateSubtitleQuality({
      subtitles
    });
  } catch {
    return jsonResponse({
      error: "Stored subtitle output failed quality validation."
    }, 422);
  }

  if (
    !validateStoredQualityReport(
      subtitles,
      freshQualityReport
    )
  ) {
    return jsonResponse({
      error: "Stored subtitle quality report does not match the current output."
    }, 422);
  }

  if (freshQualityReport.status !== "passed") {
    return jsonResponse({
      error: "Subtitle quality review is required before export.",
      qualityStatus: freshQualityReport.status,
      warningCount: freshQualityReport.warningCount
    }, 409);
  }

  const content = subtitles.exports[format];

  if (
    typeof content !== "string" ||
    content.length < 1 ||
    content.length > MAX_EXPORT_LENGTH
  ) {
    return jsonResponse({
      error: "Subtitle export is unavailable or invalid."
    }, 422);
  }

  if (
    format === "vtt" &&
    !content.startsWith("WEBVTT")
  ) {
    return jsonResponse({
      error: "Invalid WebVTT document."
    }, 422);
  }

  if (
    format === "srt" &&
    !/^\d+\r?\n\d{2}:\d{2}:\d{2},\d{3} --> /.test(content)
  ) {
    return jsonResponse({
      error: "Invalid SRT document."
    }, 422);
  }

  const filename = `episode-${taskId}.${format}`;

  return new Response(content, {
    status: 200,
    headers: {
      "Content-Type": format === "vtt"
        ? "text/vtt; charset=utf-8"
        : "application/x-subrip; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Length": String(
        new TextEncoder().encode(content).length
      ),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
      "Referrer-Policy": "no-referrer"
    }
  });
}
