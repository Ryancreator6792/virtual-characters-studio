
import test from "node:test";
import assert from "node:assert/strict";

import {
  translateEpisodeSubtitles
} from "../src/agents/subtitle-translation-generator.js";

import {
  getSupportedSubtitleLanguages
} from "../src/agents/subtitle-localization.js";

function createSourceSubtitles() {
  return {
    documentType: "episode_subtitles",
    schemaVersion: "1.0.0",
    sourceScreenplay: {
      title: "The Last Cosmic Gate",
      language: "English",
      durationMinutes: 1
    },
    language: "English",
    cueCount: 2,
    totalEstimatedDurationSeconds: 60,
    cues: [
      {
        cueNumber: 1,
        sceneNumber: 1,
        character: "Ragnar",
        text: "The signal is coming.",
        delivery: "Quietly",
        language: "English",
        startMilliseconds: 0,
        endMilliseconds: 2000
      },
      {
        cueNumber: 2,
        sceneNumber: 1,
        character: "Ragnar",
        text: "We must follow it.",
        delivery: "With determination",
        language: "English",
        startMilliseconds: 3000,
        endMilliseconds: 5000
      }
    ],
    exports: {
      srt: "source srt",
      vtt: "source vtt"
    },
    productionSafety: {
      audioGenerationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true
    }
  };
}

function createTask(overrides = {}) {
  return {
    id: 20,
    projectId: 10,
    characterId: 30,
    ...overrides
  };
}

function createNoBudgetDatabase() {
  let queryCount = 0;

  const db = {
    prepare() {
      queryCount += 1;

      return {
        bind() {
          return this;
        },

        async all() {
          return {
            results: []
          };
        },

        async first() {
          return null;
        },

        async run() {
          return {
            meta: {
              changes: 0
            }
          };
        }
      };
    },

    async batch() {
      return [];
    }
  };

  return {
    db,
    getQueryCount: () => queryCount
  };
}

function createEnvironment(options = {}) {
  const database = options.db ?? createNoBudgetDatabase().db;

  const costCeiling = Object.prototype.hasOwnProperty.call(
    options,
    "costCeiling"
  )
    ? options.costCeiling
    : "0.25";

  return {
    DB: database,
    SUBTITLE_TRANSLATION_MAX_COST_USD: costCeiling
  };
}

test("rejects a missing D1 database binding", async () => {
  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: {},
      task: createTask(),
      subtitles: createSourceSubtitles(),
      targetLanguage: "German"
    }),
    /D1 database binding/
  );
});

test("rejects an invalid translation task", async () => {
  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment(),
      task: {
        id: 0
      },
      subtitles: createSourceSubtitles(),
      targetLanguage: "German"
    }),
    /valid subtitle translation task/
  );
});

test("rejects an invalid source subtitle document", async () => {
  const source = createSourceSubtitles();
  source.documentType = "invalid_document";

  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment(),
      task: createTask(),
      subtitles: source,
      targetLanguage: "German"
    }),
    /valid source subtitle document/
  );
});

test("blocks translation when the owner cost ceiling is missing", async () => {
  const database = createNoBudgetDatabase();

  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment({
        costCeiling: undefined,
        db: database.db
      }),
      task: createTask(),
      subtitles: createSourceSubtitles(),
      targetLanguage: "German"
    }),
    /explicit SUBTITLE_TRANSLATION_MAX_COST_USD approval is required/
  );

  assert.equal(database.getQueryCount(), 0);
});

test("blocks translation when the owner cost ceiling is null", async () => {
  const database = createNoBudgetDatabase();

  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment({
        costCeiling: null,
        db: database.db
      }),
      task: createTask(),
      subtitles: createSourceSubtitles(),
      targetLanguage: "German"
    }),
    /explicit SUBTITLE_TRANSLATION_MAX_COST_USD approval is required/
  );

  assert.equal(database.getQueryCount(), 0);
});

test("rejects a cost ceiling above the allowed maximum", async () => {
  const database = createNoBudgetDatabase();

  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment({
        costCeiling: "1.01",
        db: database.db
      }),
      task: createTask(),
      subtitles: createSourceSubtitles(),
      targetLanguage: "German"
    }),
    /Invalid subtitle translation cost ceiling/
  );

  assert.equal(database.getQueryCount(), 0);
});

test("rejects zero and non-numeric cost ceilings", async (t) => {
  for (const value of ["0", "not-a-number", "-0.1"]) {
    await t.test(`rejects ceiling ${value}`, async () => {
      const database = createNoBudgetDatabase();

      await assert.rejects(
        () => translateEpisodeSubtitles({
          env: createEnvironment({
            costCeiling: value,
            db: database.db
          }),
          task: createTask(),
          subtitles: createSourceSubtitles(),
          targetLanguage: "German"
        }),
        /Invalid subtitle translation cost ceiling/
      );

      assert.equal(database.getQueryCount(), 0);
    });
  }
});

test("rejects unsupported target languages before budget lookup", async () => {
  const database = createNoBudgetDatabase();

  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment({
        db: database.db
      }),
      task: createTask(),
      subtitles: createSourceSubtitles(),
      targetLanguage: "Japanese"
    }),
    /Unsupported subtitle target language/
  );

  assert.equal(database.getQueryCount(), 0);
});

test("rejects the source language as target before budget lookup", async () => {
  const database = createNoBudgetDatabase();

  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment({
        db: database.db
      }),
      task: createTask(),
      subtitles: createSourceSubtitles(),
      targetLanguage: "English"
    }),
    /Target language must differ from the source language/
  );

  assert.equal(database.getQueryCount(), 0);
});

test("blocks translation when no active applicable budget exists", async () => {
  const database = createNoBudgetDatabase();

  await assert.rejects(
    () => translateEpisodeSubtitles({
      env: createEnvironment({
        db: database.db
      }),
      task: createTask(),
      subtitles: createSourceSubtitles(),
      targetLanguage: "German"
    }),
    /no active applicable AI budget is configured/
  );

  assert.equal(database.getQueryCount(), 1);
});

test("keeps the supported language list consistent with localization", () => {
  const languages = getSupportedSubtitleLanguages();

  assert.equal(languages.length, 10);
  assert.ok(languages.includes("English"));
  assert.ok(languages.includes("German"));
  assert.ok(languages.includes("Simplified Chinese"));
});

console.log("Subtitle Translation Generator tests loaded.");
console.log("No real AI provider is called by these tests.");
console.log("No external generation or publishing is performed.");
