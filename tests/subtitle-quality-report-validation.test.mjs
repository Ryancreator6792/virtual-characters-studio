
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleSubtitleQualityReportRoute
} from "../src/agents/subtitle-quality-report-route.js";

const ADMIN_TOKEN = "test-admin-token";

function createQualityReport(overrides = {}) {
  return {
    documentType: "episode_subtitle_quality_report",
    schemaVersion: "1.0.0",
    status: "passed",
    source: {
      documentType: "episode_subtitles",
      language: "en",
      cueCount: 2
    },
    metrics: {
      totalCharacters: 24,
      totalCueDurationMilliseconds: 5000,
      maximumLineLength: 14,
      maximumReadingSpeed: 4.8,
      averageCharactersPerCue: 12
    },
    thresholds: {
      maximumCharactersPerLine: 42,
      maximumCharactersPerSecond: 20,
      minimumCueDurationMilliseconds: 1000,
      maximumCueDurationMilliseconds: 7000
    },
    warningCount: 0,
    warningCounts: {},
    warnings: [],
    review: {
      requiresHumanReview: true,
      audioSynchronizationVerified: false,
      translationVerified: false,
      publishingApproved: false
    },
    createdBy: "subtitle_quality_validator",
    createdAt: "2026-12-11T10:00:00.000Z",
    ...overrides
  };
}

function createTaskRow(report) {
  return {
    id: 42,
    project_id: 10,
    character_id: 20,
    content_id: 30,
    agent_role: "localization_manager",
    task_type: "episode_subtitles_create",
    input_data: "{}",
    output_data: JSON.stringify({
      documentType: "episode_subtitles",
      qualityReport: report
    }),
    status: "completed",
    priority: 5,
    attempts: 1,
    error_message: null,
    created_at: "2026-12-11 10:00:00",
    started_at: "2026-12-11 10:00:01",
    completed_at: "2026-12-11 10:00:02"
  };
}

function createDatabase(report) {
  const row = createTaskRow(report);

  return {
    prepare(sql) {
      assert.match(sql, /FROM agent_tasks/);

      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async first() {
          return Number(values[0]) === row.id
            ? row
            : null;
        }
      };
    }
  };
}

async function requestReport(report) {
  const request = new Request(
    "https://example.com/api/agent-tasks/42/subtitles/quality",
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${ADMIN_TOKEN}`
      }
    }
  );

  return handleSubtitleQualityReportRoute(
    request,
    {
      DB: createDatabase(report),
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );
}

test("accepts a valid report containing a review warning", async () => {
  const report = createQualityReport({
    status: "review_required",
    warningCount: 1,
    warningCounts: {
      long_line: 1
    },
    warnings: [
      {
        severity: "warning",
        cueNumber: 1,
        code: "long_line",
        message: "A subtitle line exceeds the recommended character limit."
      }
    ]
  });

  const response = await requestReport(report);
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.qualityReport.warningCount, 1);
  assert.equal(body.qualityReport.status, "review_required");
});

test("rejects a negative metric", async () => {
  const report = createQualityReport({
    metrics: {
      totalCharacters: -1,
      totalCueDurationMilliseconds: 5000,
      maximumLineLength: 14,
      maximumReadingSpeed: 4.8,
      averageCharactersPerCue: 12
    }
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects a missing required metric", async () => {
  const report = createQualityReport({
    metrics: {
      totalCharacters: 24,
      totalCueDurationMilliseconds: 5000,
      maximumLineLength: 14,
      maximumReadingSpeed: 4.8
    }
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects a non-finite metric", async () => {
  const report = createQualityReport({
    metrics: {
      totalCharacters: 24,
      totalCueDurationMilliseconds: 5000,
      maximumLineLength: 14,
      maximumReadingSpeed: Infinity,
      averageCharactersPerCue: 12
    }
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects inconsistent cue duration thresholds", async () => {
  const report = createQualityReport({
    thresholds: {
      maximumCharactersPerLine: 42,
      maximumCharactersPerSecond: 20,
      minimumCueDurationMilliseconds: 8000,
      maximumCueDurationMilliseconds: 7000
    }
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects a warning that references a nonexistent cue", async () => {
  const report = createQualityReport({
    status: "review_required",
    warningCount: 1,
    warningCounts: {
      long_line: 1
    },
    warnings: [
      {
        severity: "warning",
        cueNumber: 3,
        code: "long_line",
        message: "A subtitle line exceeds the recommended character limit."
      }
    ]
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects a warning with an unsupported severity", async () => {
  const report = createQualityReport({
    status: "review_required",
    warningCount: 1,
    warningCounts: {
      long_line: 1
    },
    warnings: [
      {
        severity: "error",
        cueNumber: 1,
        code: "long_line",
        message: "A subtitle line exceeds the recommended character limit."
      }
    ]
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects warning counts that do not match warning categories", async () => {
  const report = createQualityReport({
    status: "review_required",
    warningCount: 1,
    warningCounts: {
      short_duration: 2
    },
    warnings: [
      {
        severity: "warning",
        cueNumber: 1,
        code: "long_line",
        message: "A subtitle line exceeds the recommended character limit."
      }
    ]
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects a passed status when warnings exist", async () => {
  const report = createQualityReport({
    status: "passed",
    warningCount: 1,
    warningCounts: {
      long_line: 1
    },
    warnings: [
      {
        severity: "warning",
        cueNumber: 1,
        code: "long_line",
        message: "A subtitle line exceeds the recommended character limit."
      }
    ]
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects a review-required status when no warnings exist", async () => {
  const report = createQualityReport({
    status: "review_required"
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects an unknown report creator", async () => {
  const report = createQualityReport({
    createdBy: "unknown_source"
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects an invalid report creation date", async () => {
  const report = createQualityReport({
    createdAt: "not-a-date"
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

test("rejects a report that claims translation was verified", async () => {
  const report = createQualityReport({
    review: {
      requiresHumanReview: true,
      audioSynchronizationVerified: false,
      translationVerified: true,
      publishingApproved: false
    }
  });

  const response = await requestReport(report);

  assert.equal(response.status, 422);
});

console.log("Subtitle Quality Report Validation tests completed.");
console.log("Metrics, thresholds and warning data checks covered.");
console.log("Report status and review safety checks covered.");
console.log("No AI calls, paid generation or publishing performed.");
