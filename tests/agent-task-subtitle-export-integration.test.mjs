
import test from "node:test";
import assert from "node:assert/strict";

import {
  handleAgentTaskRoute
} from "../src/agents/agent-task-route.js";

import {
  validateSubtitleQuality
} from "../src/agents/subtitle-quality-validator.js";

const ADMIN_TOKEN = "test-admin-token";

const SRT_CONTENT =
  "1\n00:00:00,000 --> 00:00:05,000\nHello world.\n";

const VTT_CONTENT =
  "WEBVTT\n\n00:00:00.000 --> 00:00:05.000\nHello world.\n";

function createValidSubtitleOutput() {
  const subtitles = {
    documentType: "episode_subtitles",
    schemaVersion: "1.0.0",
    language: "English",
    cueCount: 1,
    totalEstimatedDurationSeconds: 5,
    cues: [
      {
        cueNumber: 1,
        sceneNumber: 1,
        language: "English",
        text: "Hello world.",
        startMilliseconds: 0,
        endMilliseconds: 5000
      }
    ],
    exports: {
      srt: SRT_CONTENT,
      vtt: VTT_CONTENT
    }
  };

  subtitles.qualityReport = validateSubtitleQuality({
    subtitles
  });

  return subtitles;
}

function createDatabase(overrides = {}) {
  const row = {
    id: 42,
    project_id: 10,
    character_id: 20,
    content_id: 30,
    agent_role: "localization_manager",
    task_type: "episode_subtitles_create",
    input_data: JSON.stringify({
      sourceScreenplayTaskId: 12,
      targetLanguage: "en"
    }),
    output_data: JSON.stringify(
      createValidSubtitleOutput()
    ),
    status: "completed",
    priority: 5,
    attempts: 1,
    error_message: null,
    created_at: "2026-12-11 10:00:00",
    started_at: "2026-12-11 10:00:01",
    completed_at: "2026-12-11 10:00:02",
    ...overrides
  };

  let reads = 0;

  const DB = {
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
    DB,
    getReads: () => reads
  };
}

function createRequest(format, options = {}) {
  const headers = new Headers();

  if (options.token !== null) {
    headers.set(
      "Authorization",
      `Bearer ${options.token ?? ADMIN_TOKEN}`
    );
  }

  return new Request(
    `https://example.com/api/agent-tasks/42/subtitles/${format}`,
    {
      method: options.method ?? "GET",
      headers
    }
  );
}

function createEnv(database) {
  return {
    ADMIN_API_TOKEN: ADMIN_TOKEN,
    DB: database.DB
  };
}

test("main agent task route returns an SRT download", async () => {
  const database = createDatabase();

  const response = await handleAgentTaskRoute(
    createRequest("srt"),
    createEnv(database)
  );

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("Content-Disposition"),
    'attachment; filename="episode-42.srt"'
  );
  assert.equal(
    response.headers.get("Content-Type"),
    "application/x-subrip; charset=utf-8"
  );
  assert.equal(await response.text(), SRT_CONTENT);
  assert.equal(database.getReads(), 1);
});

test("main agent task route returns a WebVTT download", async () => {
  const database = createDatabase();

  const response = await handleAgentTaskRoute(
    createRequest("vtt"),
    createEnv(database)
  );

  assert.equal(response.status, 200);
  assert.equal(
    response.headers.get("Content-Disposition"),
    'attachment; filename="episode-42.vtt"'
  );
  assert.equal(
    response.headers.get("Content-Type"),
    "text/vtt; charset=utf-8"
  );
  assert.equal(await response.text(), VTT_CONTENT);
});

test("main route enforces admin authorization for subtitle downloads", async () => {
  const database = createDatabase();

  const response = await handleAgentTaskRoute(
    createRequest("srt", { token: null }),
    createEnv(database)
  );

  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), {
    error: "Unauthorized."
  });
  assert.equal(database.getReads(), 0);
});

test("main route rejects non-GET subtitle export requests", async () => {
  const database = createDatabase();

  const response = await handleAgentTaskRoute(
    createRequest("srt", { method: "POST" }),
    createEnv(database)
  );

  assert.equal(response.status, 405);
  assert.equal(database.getReads(), 0);
});

test("main route continues handling unrelated paths", async () => {
  const database = createDatabase();

  const headers = new Headers({
    Authorization: `Bearer ${ADMIN_TOKEN}`
  });

  const response = await handleAgentTaskRoute(
    new Request("https://example.com/api/agent-tasks/42", {
      method: "GET",
      headers
    }),
    createEnv(database)
  );

  assert.equal(response.status, 200);

  const body = await response.json();

  assert.equal(body.success, true);
  assert.equal(body.task.id, 42);
  assert.equal(body.task.taskType, "episode_subtitles_create");
  assert.equal(database.getReads(), 1);
});

console.log("Agent Task Subtitle Export Integration tests passed.");
console.log("Valid quality reports verified through the main route.");
console.log("SRT and WebVTT downloads verified through the main route.");
console.log("Authorization and HTTP method checks verified.");
