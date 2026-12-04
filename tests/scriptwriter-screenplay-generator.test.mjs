
import test from "node:test";
import assert from "node:assert/strict";

import {
  generateEpisodeScreenplay
} from "../src/agents/scriptwriter-screenplay-generator.js";

function createDatabase() {
  return {
    prepare() {
      throw new Error(
        "Database queries are not expected in these safety tests."
      );
    }
  };
}

function createValidOutline() {
  return {
    documentType: "episode_outline",
    schemaVersion: "1.1.0",
    title: "The Lost City",
    topic: "A mysterious city beneath the ocean",
    genre: "Science Fiction",
    targetAudience: "Young adults",
    language: "English",
    durationMinutes: 15,
    logline: "An explorer discovers a hidden underwater city.",
    creativeBrief: {
      centralTopic: "A hidden underwater city"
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

function createInput() {
  return {
    env: {
      DB: createDatabase(),
      AI: {
        run() {
          throw new Error(
            "AI execution must not happen in safety tests."
          );
        }
      }
    },
    task: {
      id: 100,
      projectId: 1,
      characterId: 10,
      inputData: {
        outline: createValidOutline()
      }
    },
    context: {
      character: createValidCharacter()
    }
  };
}

test("rejects generation when D1 binding is missing", async () => {
  const input = createInput();
  input.env.DB = null;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /D1 database binding/
  );
});

test("rejects an invalid screenplay task", async () => {
  const input = createInput();
  input.task.inputData = null;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /valid screenplay task/
  );
});

test("rejects an invalid or unsupported outline schema", async () => {
  const input = createInput();
  input.task.inputData.outline.schemaVersion = "9.9.9";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /valid episode outline/
  );
});

test("blocks generation when explicit cost approval is missing", async () => {
  const input = createInput();

  delete input.env.SCREENPLAY_MAX_COST_USD;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /explicit SCREENPLAY_MAX_COST_USD approval is required/
  );
});

test("rejects a zero cost ceiling", async () => {
  const input = createInput();
  input.env.SCREENPLAY_MAX_COST_USD = "0";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /Invalid screenplay generation cost ceiling/
  );
});

test("rejects a negative cost ceiling", async () => {
  const input = createInput();
  input.env.SCREENPLAY_MAX_COST_USD = "-0.01";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /Invalid screenplay generation cost ceiling/
  );
});

test("rejects a cost ceiling above the safety limit", async () => {
  const input = createInput();
  input.env.SCREENPLAY_MAX_COST_USD = "10.01";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /Invalid screenplay generation cost ceiling/
  );
});

test("rejects generation without a character profile", async () => {
  const input = createInput();

  input.env.SCREENPLAY_MAX_COST_USD = "0.01";
  input.context.character = null;
  input.task.inputData.outline.characterContext = null;

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /validated character profile/
  );
});

test("rejects a character profile without a name", async () => {
  const input = createInput();

  input.env.SCREENPLAY_MAX_COST_USD = "0.01";
  input.context.character.name = "";

  await assert.rejects(
    () => generateEpisodeScreenplay(input),
    /must contain a name and descriptive information/
  );
});

console.log("All Scriptwriter Screenplay Generator safety tests passed.");
console.log("Missing budget approval blocks generation.");
console.log("Invalid task, outline and character inputs are rejected.");
console.log("No AI calls or paid services were used.");
