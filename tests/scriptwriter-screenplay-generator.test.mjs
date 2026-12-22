
import test from "node:test";
import assert from "node:assert/strict";

import {
  generateEpisodeScreenplay
} from "../src/agents/scriptwriter-screenplay-generator.js";

import {
  registerAdapter,
  hasAdapter
} from "../src/ai/adapter-registry.js";

import {
  cloudflareAdapter
} from "../src/ai/adapters/cloudflare-adapter.js";

if (!hasAdapter("cloudflare")) {
  registerAdapter("cloudflare", cloudflareAdapter);
}

function createDatabase() {
  const calls = [];
  const budgets = [{
    id: 1,
    scope_type: "global",
    scope_id: 0,
    daily_limit_usd: 1,
    monthly_limit_usd: 10,
    enabled: 1
  }];

  const db = {
    calls,

    prepare(sql) {
      let values = [];

      return {
        bind(...args) {
          values = args;
          return this;
        },

        async first() {
          calls.push({
            type: "first",
            sql,
            values
          });

          if (
            sql.includes("FROM ai_budget_reservations")
          ) {
            return null;
          }

          return null;
        },

        async all() {
          calls.push({
            type: "all",
            sql,
            values
          });

          if (sql.includes("FROM ai_budgets")) {
            return { results: budgets };
          }

          return { results: [] };
        },

        async run() {
          calls.push({
            type: "run",
            sql,
            values
          });

          return {
            meta: {
              changes: 1,
              last_row_id: 1
            }
          };
        }
      };
    },

    async batch(statements) {
      calls.push({
        type: "batch",
        count: statements.length
      });

      return statements.map(() => ({
        meta: { changes: 1 }
      }));
    }
  };

  return db;
}

function createValidOutline(language = "English") {
  return {
    documentType: "episode_outline",
    schemaVersion: "1.1.0",
    title: "The Lost City",
    topic: "A mysterious city beneath the ocean",
    genre: "Science Fiction",
    targetAudience: "Young adults",
    language,
    durationMinutes: 15,
    logline: "An explorer discovers a hidden underwater city.",
    creativeBrief: {
      centralTopic: "A hidden underwater city",
      productionLanguage: language
    },
    storyStructure: [
      {
        id: "hook",
        name: "Opening Hook",
        percentage: 5,
        targetMinutes: 0.75
      },
      {
        id: "setup",
        name: "Story Setup",
        percentage: 20,
        targetMinutes: 3
      },
      {
        id: "inciting_incident",
        name: "Inciting Incident",
        percentage: 15,
        targetMinutes: 2.25
      },
      {
        id: "development",
        name: "Story Development",
        percentage: 35,
        targetMinutes: 5.25
      },
      {
        id: "climax",
        name: "Climax",
        percentage: 15,
        targetMinutes: 2.25
      },
      {
        id: "resolution",
        name: "Resolution",
        percentage: 10,
        targetMinutes: 1.5
      }
    ],
    productionNotes: [
      "Maintain story continuity."
    ]
  };
}

function createValidCharacter() {
  return {
    id: 10,
    name: "Astra",
    character_type: "protagonist",
    description: "An experienced underwater explorer.",
    personality: "Curious and determined",
    backstory: "Raised near the ocean.",
    appearance: "Dark hair and a blue exploration suit.",
    voice_description: "Calm and confident"
  };
}

function createModelOutput(language) {
  const localized = {
    Spanish: {
      tone: "Misterioso y cinematográfico",
      style: "Ciencia ficción cinematográfica",
      continuity: "Mantener la continuidad del personaje.",
      heading: "La ciudad sumergida",
      location: "Océano profundo",
      time: "Noche",
      visual: "Una ciudad antigua aparece bajo el agua.",
      action: "Astra observa las luces de la ciudad.",
      dialogue: "Hemos encontrado algo extraordinario.",
      delivery: "Con asombro",
      shot: "Plano general",
      movement: "Avance lento de cámara",
      prompt: "Una ciudad submarina iluminada."
    },

    Turkish: {
      tone: "Gizemli ve sinematik",
      style: "Sinematik bilim kurgu",
      continuity: "Karakter sürekliliğini koru.",
      heading: "Batık Şehir",
      location: "Derin okyanus",
      time: "Gece",
      visual: "Antik bir şehir suyun altında belirir.",
      action: "Astra şehrin ışıklarını izler.",
      dialogue: "Olağanüstü bir şey bulduk.",
      delivery: "Hayranlıkla",
      shot: "Geniş çekim",
      movement: "Yavaş kamera hareketi",
      prompt: "Işıklarla dolu su altı şehri."
    }
  }[language];

  if (!localized) {
    throw new Error(
      `No test output configured for ${language}`
    );
  }

  return {
    creativeDirection: {
      tone: localized.tone,
      style: localized.style,
      continuityNotes: localized.continuity
    },

    scenes: [{
      sceneNumber: 1,
      heading: localized.heading,
      location: localized.location,
      timeOfDay: localized.time,
      estimatedDurationSeconds: 900,
      visualDescription: localized.visual,
      action: localized.action,

      dialogue: [{
        character: "Astra",
        line: localized.dialogue,
        delivery: localized.delivery
      }],

      cameraShots: [{
        shotType: localized.shot,
        movement: localized.movement,
        visualPrompt: localized.prompt
      }]
    }]
  };
}

function createInput(language) {
  const db = createDatabase();
  let aiCalls = 0;
  let capturedModel = null;
  let capturedOptions = null;

  const env = {
    DB: db,
    SCREENPLAY_MAX_COST_USD: "0.05",

    AI: {
      async run(model, options) {
        aiCalls += 1;
        capturedModel = model;
        capturedOptions = options;

        return {
          choices: [{
            message: {
              content: JSON.stringify(
                createModelOutput(language)
              )
            }
          }],

          usage: {
            neurons: 0,
            prompt_tokens: 0,
            completion_tokens: 0,
            total_tokens: 0
          }
        };
      }
    }
  };

  return {
    db,
    env,
    task: {
      id: 100,
      projectId: 1,
      characterId: 10,
      inputData: {
        outline: createValidOutline(language)
      }
    },
    context: {
      character: createValidCharacter()
    },

    get aiCalls() {
      return aiCalls;
    },

    get capturedModel() {
      return capturedModel;
    },

    get capturedOptions() {
      return capturedOptions;
    }
  };
}

test("rejects generation when D1 binding is missing", async () => {
  const input = createInput("English");
  input.env.DB = null;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /D1 database binding/
  );
});

test("rejects an invalid screenplay task", async () => {
  const input = createInput("English");
  input.task.inputData = null;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /valid screenplay task/
  );
});

test("rejects an invalid or unsupported outline schema", async () => {
  const input = createInput("English");
  input.task.inputData.outline.schemaVersion = "9.9.9";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /valid episode outline/
  );
});

test("blocks generation when explicit cost approval is missing", async () => {
  const input = createInput("English");

  delete input.env.SCREENPLAY_MAX_COST_USD;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /explicit SCREENPLAY_MAX_COST_USD approval is required/
  );

  assert.equal(input.aiCalls, 0);
});

test("rejects a zero cost ceiling", async () => {
  const input = createInput("English");
  input.env.SCREENPLAY_MAX_COST_USD = "0";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /Invalid screenplay generation cost ceiling/
  );

  assert.equal(input.aiCalls, 0);
});

test("rejects a negative cost ceiling", async () => {
  const input = createInput("English");
  input.env.SCREENPLAY_MAX_COST_USD = "-0.01";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /Invalid screenplay generation cost ceiling/
  );

  assert.equal(input.aiCalls, 0);
});

test("rejects a cost ceiling above the safety limit", async () => {
  const input = createInput("English");
  input.env.SCREENPLAY_MAX_COST_USD = "10.01";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /Invalid screenplay generation cost ceiling/
  );

  assert.equal(input.aiCalls, 0);
});

test("rejects generation without a character profile", async () => {
  const input = createInput("English");

  input.context.character = null;
  input.task.inputData.outline.characterContext = null;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /validated character profile/
  );

  assert.equal(input.aiCalls, 0);
});

test("rejects a character profile without a name", async () => {
  const input = createInput("English");
  input.context.character.name = "";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /must contain a name and descriptive information/
  );

  assert.equal(input.aiCalls, 0);
});

for (const language of ["Spanish", "Turkish"]) {
  test(
    `preserves ${language} through the AI prompt and screenplay output`,
    async () => {
      const input = createInput(language);

      const screenplay = await generateEpisodeScreenplay({
        env: input.env,
        task: input.task,
        context: input.context
      });

      assert.equal(input.aiCalls, 1);

      assert.equal(
        input.capturedModel,
        "@cf/zai-org/glm-4.7-flash"
      );

      assert.ok(
        Array.isArray(input.capturedOptions.messages)
      );

      const systemPrompt =
        input.capturedOptions.messages[0].content;

      const userPrompt =
        input.capturedOptions.messages[1].content;

      assert.ok(
        systemPrompt.includes(
          `Write the entire screenplay in ${language}.`
        )
      );

      assert.ok(
        systemPrompt.includes(
          `must be written in ${language}`
        )
      );

      assert.ok(
        userPrompt.includes(
          `Create the complete screenplay from this approved episode outline in ${language}.`
        )
      );

      assert.ok(
        userPrompt.includes(
          `"language":"${language}"`
        )
      );

      assert.equal(screenplay.language, language);
      assert.equal(screenplay.generationMode, "ai_gateway");

      assert.equal(
        screenplay.creativeDirection.tone,
        createModelOutput(language).creativeDirection.tone
      );

      assert.equal(
        screenplay.scenes[0].heading,
        createModelOutput(language).scenes[0].heading
      );

      assert.equal(
        screenplay.scenes[0].dialogue[0].line,
        createModelOutput(language).scenes[0].dialogue[0].line
      );

      assert.equal(
        screenplay.scenes[0].cameraShots[0].visualPrompt,
        createModelOutput(language).scenes[0].cameraShots[0].visualPrompt
      );

      assert.equal(
        input.db.calls.some(
          call => call.type === "batch"
        ),
        true
      );

      assert.equal(
        input.db.calls.some(
          call =>
            call.type === "run" &&
            call.sql.includes("INSERT INTO ai_usage")
        ),
        true
      );
    }
  );
}

console.log("All Scriptwriter Screenplay Generator tests passed.");
console.log("Multilingual prompt and output checks passed.");
console.log("AI execution used only a local mock binding.");
console.log("No real model or paid service was called.");
