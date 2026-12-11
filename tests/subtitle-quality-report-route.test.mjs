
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

function createTaskRow(overrides = {}) {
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
      qualityReport: createQualityReport()
    }),
    status: "completed",
    priority: 5,
    attempts: 1,
    error_message: null,
    created_at: "2026-12-11 10:00:00",
    started_at: "2026-12-11 10:00:01",
    completed_at: "2026-12-11 10:00:02",
    ...overrides
  };
}

function createDatabase(row = createTaskRow()) {
  let reads = 0;

  const db = {
    prepare(sql) {
      assert.match(sql, /FROM agent_tasks/);

      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async first() {
          reads += 1;

          if (Number(values[0]) !== row.id) {
            return null;
          }

          return row;
        }
      };
    }
  };

  return {
    db,
    getReads: () => reads
  };
}

function createRequest({
  taskId = 42,
  method = "GET",
  token = ADMIN_TOKEN
} = {}) {
  const headers = new Headers();

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return new Request(
    `https://example.com/api/agent-tasks/${taskId}/subtitles/quality`,
    {
      method,
      headers
    }
  );
}

async function readJson(response) {
  return response.json();
}

test("returns a valid subtitle quality report", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 200);

  const body = await readJson(response);

  assert.equal(body.success, true);
  assert.equal(body.taskId, 42);
  assert.equal(
    body.qualityReport.documentType,
    "episode_subtitle_quality_report"
  );
  assert.equal(body.qualityReport.source.language, "en");
  assert.equal(body.qualityReport.source.cueCount, 2);
  assert.equal(getReads(), 1);
});

test("returns the quality report without changing its data", async () => {
  const report = createQualityReport();
  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        qualityReport: report
      })
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  const body = await readJson(response);

  assert.deepEqual(body.qualityReport, report);
});

test("rejects requests without an admin token", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleQualityReportRoute(
    createRequest({ token: null }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 401);
  assert.deepEqual(await readJson(response), {
    error: "Unauthorized."
  });
  assert.equal(getReads(), 0);
});

test("rejects an incorrect admin token", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleQualityReportRoute(
    createRequest({ token: "wrong-token" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 401);
  assert.equal(getReads(), 0);
});

test("rejects a missing configured admin token", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    { DB: db }
  );

  assert.equal(response.status, 401);
  assert.equal(getReads(), 0);
});

test("rejects methods other than GET", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleQualityReportRoute(
    createRequest({ method: "POST" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 405);
  assert.equal(getReads(), 0);
});

test("returns null for unrelated paths", async () => {
  const response = await handleSubtitleQualityReportRoute(
    new Request("https://example.com/api/agent-tasks/42"),
    {}
  );

  assert.equal(response, null);
});

test("returns null for unsupported report paths", async () => {
  const response = await handleSubtitleQualityReportRoute(
    new Request(
      "https://example.com/api/agent-tasks/42/subtitles/srt"
    ),
    {}
  );

  assert.equal(response, null);
});

test("rejects an unavailable database", async () => {
  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 503);
});

test("returns 404 when the task does not exist", async () => {
  const { db } = createDatabase();

  const response = await handleSubtitleQualityReportRoute(
    createRequest({ taskId: 99 }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 404);
});

test("rejects a task that is not a subtitle task", async () => {
  const { db } = createDatabase(
    createTaskRow({
      task_type: "episode_screenplay_generate"
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 404);
});

test("rejects a subtitle task assigned to another agent", async () => {
  const { db } = createDatabase(
    createTaskRow({
      agent_role: "scriptwriter"
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 404);
});

test("rejects a task that is not completed", async () => {
  const { db } = createDatabase(
    createTaskRow({
      status: "processing"
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 409);
});

test("rejects missing quality report data", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles"
      })
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects malformed stored JSON", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: "{invalid-json"
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects an unsupported report status", async () => {
  const report = createQualityReport({
    status: "approved"
  });

  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        qualityReport: report
      })
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects a warning count that does not match the warning list", async () => {
  const report = createQualityReport({
    warningCount: 2,
    warnings: []
  });

  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        qualityReport: report
      })
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects a report that claims publishing is approved", async () => {
  const report = createQualityReport({
    review: {
      requiresHumanReview: true,
      audioSynchronizationVerified: false,
      translationVerified: false,
      publishingApproved: true
    }
  });

  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        qualityReport: report
      })
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects a report that claims audio synchronization is verified", async () => {
  const report = createQualityReport({
    review: {
      requiresHumanReview: true,
      audioSynchronizationVerified: true,
      translationVerified: false,
      publishingApproved: false
    }
  });

  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        qualityReport: report
      })
    })
  );

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("sets safe response headers", async () => {
  const { db } = createDatabase();

  const response = await handleSubtitleQualityReportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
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
    response.headers.get("Content-Security-Policy"),
    "default-src 'none'"
  );
  assert.equal(
    response.headers.get("Referrer-Policy"),
    "no-referrer"
  );
});

console.log("Subtitle Quality Report Route tests completed.");
console.log("Authorization and task access checks covered.");
console.log("Invalid report data and unsafe approval claims covered.");
console.log("No AI calls, paid generation or publishing performed.");
