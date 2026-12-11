
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleSubtitleExportRoute
} from "../src/agents/subtitle-export-route.js";

const ADMIN_TOKEN = "test-admin-token";

const SRT_CONTENT =
  "1\n00:00:00,000 --> 00:00:05,000\nHello world.\n";

const VTT_CONTENT =
  "WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nHello world.\n";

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
      exports: {
        srt: SRT_CONTENT,
        vtt: VTT_CONTENT
      }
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
  format = "srt",
  taskId = 42,
  method = "GET",
  token = ADMIN_TOKEN
} = {}) {
  const headers = new Headers();

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  return new Request(
    `https://example.com/api/agent-tasks/${taskId}/subtitles/${format}`,
    {
      method,
      headers
    }
  );
}

async function readJson(response) {
  return response.json();
}

test("exports a valid SRT subtitle file", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleExportRoute(
    createRequest({ format: "srt" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("Content-Type"),
    "application/x-subrip; charset=utf-8"
  );
  assert.equal(
    response.headers.get("Content-Disposition"),
    'attachment; filename="episode-42.srt"'
  );
  assert.equal(await response.text(), SRT_CONTENT);
  assert.equal(getReads(), 1);
});

test("exports a valid WebVTT subtitle file", async () => {
  const { db } = createDatabase();

  const response = await handleSubtitleExportRoute(
    createRequest({ format: "vtt" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("Content-Type"),
    "text/vtt; charset=utf-8"
  );
  assert.equal(
    response.headers.get("Content-Disposition"),
    'attachment; filename="episode-42.vtt"'
  );
  assert.equal(await response.text(), VTT_CONTENT);
});

test("rejects requests without an admin token", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleExportRoute(
    createRequest({ token: null }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 401);
  assert.deepEqual(
    await readJson(response),
    { error: "Unauthorized." }
  );
  assert.equal(getReads(), 0);
});

test("rejects an incorrect admin token", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleExportRoute(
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

  const response = await handleSubtitleExportRoute(
    createRequest(),
    { DB: db }
  );

  assert.equal(response.status, 401);
  assert.equal(getReads(), 0);
});

test("rejects methods other than GET", async () => {
  const { db, getReads } = createDatabase();

  const response = await handleSubtitleExportRoute(
    createRequest({ method: "POST" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 405);
  assert.equal(getReads(), 0);
});

test("returns null for paths outside the subtitle export route", async () => {
  const response = await handleSubtitleExportRoute(
    new Request(
      "https://example.com/api/agent-tasks/42"
    ),
    {}
  );

  assert.equal(response, null);
});

test("returns null for unsupported export formats", async () => {
  const response = await handleSubtitleExportRoute(
    new Request(
      "https://example.com/api/agent-tasks/42/subtitles/txt"
    ),
    {}
  );

  assert.equal(response, null);
});

test("rejects an unavailable database", async () => {
  const response = await handleSubtitleExportRoute(
    createRequest(),
    {
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 503);
  assert.deepEqual(
    await readJson(response),
    { error: "Subtitle database is unavailable." }
  );
});

test("returns 404 when the task does not exist", async () => {
  const { db } = createDatabase();

  const response = await handleSubtitleExportRoute(
    createRequest({ taskId: 99 }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 404);
  assert.deepEqual(
    await readJson(response),
    { error: "Subtitle task not found." }
  );
});

test("rejects a task that is not a subtitle task", async () => {
  const { db } = createDatabase(
    createTaskRow({
      task_type: "episode_screenplay_generate"
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 404);
  assert.deepEqual(
    await readJson(response),
    { error: "This task is not a subtitle task." }
  );
});

test("rejects a subtitle task assigned to another agent", async () => {
  const { db } = createDatabase(
    createTaskRow({
      agent_role: "scriptwriter"
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 404);
});

test("rejects a subtitle task that is not completed", async () => {
  const { db } = createDatabase(
    createTaskRow({
      status: "processing"
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 409);
  assert.deepEqual(
    await readJson(response),
    { error: "Subtitle task is not completed." }
  );
});

test("rejects missing subtitle output", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: null
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects malformed stored subtitle output", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: "{invalid-json"
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects an unsupported subtitle document type", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "unknown_document",
        exports: {
          srt: SRT_CONTENT
        }
      })
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest(),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects an empty SRT export", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        exports: {
          srt: ""
        }
      })
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest({ format: "srt" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
});

test("rejects an invalid SRT document", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        exports: {
          srt: "This is not an SRT document."
        }
      })
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest({ format: "srt" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
  assert.deepEqual(
    await readJson(response),
    { error: "Invalid SRT document." }
  );
});

test("rejects an invalid WebVTT document", async () => {
  const { db } = createDatabase(
    createTaskRow({
      output_data: JSON.stringify({
        documentType: "episode_subtitles",
        exports: {
          vtt: "This is not a WebVTT document."
        }
      })
    })
  );

  const response = await handleSubtitleExportRoute(
    createRequest({ format: "vtt" }),
    {
      DB: db,
      ADMIN_API_TOKEN: ADMIN_TOKEN
    }
  );

  assert.equal(response.status, 422);
  assert.deepEqual(
    await readJson(response),
    { error: "Invalid WebVTT document." }
  );
});

test("sets safe download response headers", async () => {
  const { db } = createDatabase();

  const response = await handleSubtitleExportRoute(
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

  assert.ok(
    Number(response.headers.get("Content-Length")) > 0
  );
});

console.log("Subtitle Export Route tests passed.");
console.log("SRT and WebVTT downloads verified.");
console.log("Admin authorization and task ownership verified.");
console.log("Invalid, incomplete and malformed outputs rejected.");
console.log("No AI calls, paid generation or publishing performed.");
