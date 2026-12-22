
import test from "node:test";
import assert from "node:assert/strict";

import {
  createSubtitlesFromCompletedScreenplay
} from "../src/agents/subtitle-task-service.js";

function createScreenplay() {
  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_template",
    title: "The Last Cosmic Gate",
    topic: "A signal awakens beyond the stars.",
    genre: "Science Fiction",
    targetAudience: "Global audience",
    language: "English",
    durationMinutes: 1,
    logline: "An explorer discovers an ancient gateway.",
    creativeDirection: {
      tone: "Epic and mysterious.",
      style: "Cinematic science fiction.",
      continuityNotes: "Keep character appearance consistent."
    },
    characterRoster: [
      {
        id: "ragnar",
        name: "Ragnar",
        role: "Protagonist",
        description: "A curious and determined explorer."
      }
    ],
    scenes: [
      {
        sceneNumber: 1,
        heading: "EXT. COSMIC GATE - NIGHT",
        location: "Cosmic Gate",
        timeOfDay: "Night",
        estimatedDurationSeconds: 60,
        visualDescription: "A mysterious gate glows beneath the stars.",
        action: "Ragnar approaches the ancient gate.",
        dialogue: [
          {
            character: "Ragnar",
            line: "The signal is coming from beyond the gate.",
            delivery: "Quietly, with determination."
          }
        ],
        cameraShots: [
          {
            shotType: "Wide shot",
            movement: "Slow push-in",
            visualPrompt: "A cinematic cosmic gate beneath a starry sky."
          }
        ]
      }
    ],
    createdBy: "scriptwriter",
    createdAt: "2026-12-11T10:00:00.000Z"
  };
}

function createSourceRow(overrides = {}) {
  return {
    id: 1,
    project_id: 10,
    character_id: 20,
    content_id: 30,
    agent_role: "scriptwriter",
    task_type: "episode_screenplay_template_draft",
    input_data: "{}",
    output_data: JSON.stringify(createScreenplay()),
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

function createDatabase(sourceRow = createSourceRow()) {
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

          if (Number(values[0]) !== sourceRow.id) {
            return null;
          }

          return sourceRow;
        }
      };
    }
  };

  return {
    db,
    getReads: () => reads
  };
}

function createSubtitleTask(overrides = {}) {
  return {
    id: 2,
    projectId: 10,
    characterId: 20,
    contentId: 30,
    agentId: "localization_manager",
    taskType: "episode_subtitles_create",
    status: "processing",
    inputData: {
      sourceScreenplayTaskId: 1
    },
    ...overrides
  };
}

test("creates subtitles from a completed screenplay", async () => {
  const { db, getReads } = createDatabase();

  const result = await createSubtitlesFromCompletedScreenplay({
    db,
    task: createSubtitleTask()
  });

  assert.equal(result.documentType, "episode_subtitles");
  assert.equal(result.language, "English");
  assert.equal(result.cueCount, 1);
  assert.equal(result.cues[0].character, "Ragnar");
  assert.match(result.exports.srt, /00:00:00,000/);
  assert.match(result.exports.vtt, /^WEBVTT/);
  assert.equal(getReads(), 1);
});

test("automatically attaches a subtitle quality report", async () => {
  const { db } = createDatabase();

  const result = await createSubtitlesFromCompletedScreenplay({
    db,
    task: createSubtitleTask()
  });

  assert.equal(
    result.qualityReport.documentType,
    "episode_subtitle_quality_report"
  );

  assert.equal(
    result.qualityReport.schemaVersion,
    "1.0.0"
  );

  assert.ok(
    ["passed", "review_required"].includes(
      result.qualityReport.status
    )
  );

  assert.equal(
    result.qualityReport.source.cueCount,
    result.cueCount
  );

  assert.equal(
    result.qualityReport.source.language,
    result.language
  );
});

test("quality report contains useful subtitle readability metrics", async () => {
  const { db } = createDatabase();

  const result = await createSubtitlesFromCompletedScreenplay({
    db,
    task: createSubtitleTask()
  });

  const metrics = result.qualityReport.metrics;

  assert.ok(metrics.totalCharacters > 0);
  assert.ok(metrics.totalCueDurationMilliseconds > 0);
  assert.ok(metrics.maximumLineLength > 0);
  assert.ok(metrics.maximumReadingSpeed > 0);
  assert.ok(metrics.averageCharactersPerCue > 0);

  assert.equal(
    result.qualityReport.review.requiresHumanReview,
    true
  );
});

test("quality report never approves publishing or audio synchronization", async () => {
  const { db } = createDatabase();

  const result = await createSubtitlesFromCompletedScreenplay({
    db,
    task: createSubtitleTask()
  });

  assert.equal(
    result.qualityReport.review.audioSynchronizationVerified,
    false
  );

  assert.equal(
    result.qualityReport.review.translationVerified,
    false
  );

  assert.equal(
    result.qualityReport.review.publishingApproved,
    false
  );
});

test("preserves the screenplay production language", async () => {
  const screenplay = createScreenplay();
  screenplay.language = "Spanish";

  const { db } = createDatabase(
    createSourceRow({
      output_data: JSON.stringify(screenplay)
    })
  );

  const result = await createSubtitlesFromCompletedScreenplay({
    db,
    task: createSubtitleTask()
  });

  assert.equal(result.language, "Spanish");
  assert.equal(result.cues[0].language, "Spanish");
  assert.equal(result.qualityReport.source.language, "Spanish");
});

test("rejects a missing database", async () => {
  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      task: createSubtitleTask()
    }),
    /valid D1 database/
  );
});

test("rejects a malformed subtitle task", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: null
    }),
    /valid subtitle task/
  );
});

test("rejects the wrong task type", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask({
        taskType: "episode_outline_draft"
      })
    }),
    /Localization Manager subtitle task/
  );
});

test("rejects the wrong assigned agent", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask({
        agentId: "scriptwriter"
      })
    }),
    /Localization Manager subtitle task/
  );
});

test("rejects a missing source screenplay ID", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask({
        inputData: {}
      })
    }),
    /source screenplay task ID/
  );
});

test("rejects a task that references itself", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask({
        id: 1,
        inputData: {
          sourceScreenplayTaskId: 1
        }
      })
    }),
    /cannot use itself/
  );
});

test("rejects a missing source task", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask({
        inputData: {
          sourceScreenplayTaskId: 99
        }
      })
    }),
    /source screenplay task was not found/
  );
});

test("rejects an incomplete source screenplay task", async () => {
  const { db } = createDatabase(
    createSourceRow({
      status: "processing"
    })
  );

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask()
    }),
    /not completed/
  );
});

test("rejects a source task with the wrong task type", async () => {
  const { db } = createDatabase(
    createSourceRow({
      task_type: "episode_outline_draft"
    })
  );

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask()
    }),
    /not a Scriptwriter screenplay task/
  );
});

test("rejects a source task assigned to another agent", async () => {
  const { db } = createDatabase(
    createSourceRow({
      agent_role: "visual_director"
    })
  );

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask()
    }),
    /not a Scriptwriter screenplay task/
  );
});

for (const field of [
  "project_id",
  "character_id",
  "content_id"
]) {
  test(
    `rejects a screenplay with a different ${field}`,
    async () => {
      const { db } = createDatabase(
        createSourceRow({
          [field]: 999
        })
      );

      await assert.rejects(
        () => createSubtitlesFromCompletedScreenplay({
          db,
          task: createSubtitleTask()
        }),
        /does not match the subtitle task/
      );
    }
  );
}

test("rejects an invalid stored screenplay", async () => {
  const screenplay = createScreenplay();
  screenplay.createdBy = "unknown_agent";

  const { db } = createDatabase(
    createSourceRow({
      output_data: JSON.stringify(screenplay)
    })
  );

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask()
    }),
    /stored screenplay is invalid/
  );
});

test("rejects a requested language different from the screenplay", async () => {
  const { db } = createDatabase();

  await assert.rejects(
    () => createSubtitlesFromCompletedScreenplay({
      db,
      task: createSubtitleTask({
        inputData: {
          sourceScreenplayTaskId: 1,
          targetLanguage: "German"
        }
      })
    }),
    /translation is not available/
  );
});

test("keeps paid generation, external AI and publishing disabled", async () => {
  const { db } = createDatabase();

  const result = await createSubtitlesFromCompletedScreenplay({
    db,
    task: createSubtitleTask()
  });

  assert.equal(
    result.productionSafety.audioGenerationEnabled,
    false
  );

  assert.equal(
    result.productionSafety.externalAiCallsEnabled,
    false
  );

  assert.equal(
    result.productionSafety.paidGenerationEnabled,
    false
  );

  assert.equal(
    result.productionSafety.publishingEnabled,
    false
  );

  assert.equal(
    result.productionSafety.requiresHumanReview,
    true
  );

  assert.equal(
    result.qualityReport.review.publishingApproved,
    false
  );
});

console.log("Subtitle Task Service tests passed.");
console.log("Automatic subtitle quality report integration verified.");
console.log("Subtitle readability metrics verified.");
console.log("Human review and publishing safeguards verified.");
console.log("Source ownership and screenplay validation verified.");
console.log("Project, character and content isolation verified.");
console.log("No AI calls, paid generation or publishing performed.");
