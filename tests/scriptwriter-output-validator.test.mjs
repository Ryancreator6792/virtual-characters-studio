
import test from "node:test";
import assert from "node:assert/strict";

import {
  validateEpisodeOutline
} from "../src/agents/scriptwriter-output-validator.js";

function createValidOutline() {
  return {
    documentType: "episode_outline",
    schemaVersion: "1.1.0",
    generationMode: "deterministic_template",
    requiresCreativeExpansion: true,
    requiresHumanReview: true,
    title: "The Lost City",
    topic: "A mysterious city beneath the ocean",
    genre: "science fiction",
    targetAudience: "young adults",
    language: "English",
    durationMinutes: 15,
    projectContext: null,
    characterContext: null,
    logline: "An episode about a mysterious city.",
    creativeBrief: {},
    storyStructure: [
      {
        id: "hook",
        name: "Opening Hook",
        percentage: 5,
        targetMinutes: 0.75,
        purpose: "Capture attention."
      },
      {
        id: "setup",
        name: "Story Setup",
        percentage: 20,
        targetMinutes: 3,
        purpose: "Introduce the setting."
      },
      {
        id: "inciting_incident",
        name: "Inciting Incident",
        percentage: 15,
        targetMinutes: 2.25,
        purpose: "Start the conflict."
      },
      {
        id: "development",
        name: "Story Development",
        percentage: 35,
        targetMinutes: 5.25,
        purpose: "Develop the story."
      },
      {
        id: "climax",
        name: "Climax",
        percentage: 15,
        targetMinutes: 2.25,
        purpose: "Present the decisive moment."
      },
      {
        id: "resolution",
        name: "Resolution",
        percentage: 10,
        targetMinutes: 1.5,
        purpose: "Resolve the story."
      }
    ],
    productionNotes: [],
    createdBy: "scriptwriter",
    createdAt: "2026-12-04T00:00:00.000Z"
  };
}

function hasError(result, code) {
  return result.errors.some(error => error.code === code);
}

test("accepts a valid episode outline", () => {
  const result = validateEpisodeOutline(createValidOutline());

  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
});

test("rejects non-object output", () => {
  const result = validateEpisodeOutline(null);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_output"), true);
});

test("rejects an unsupported document schema", () => {
  const output = createValidOutline();
  output.schemaVersion = "9.9.9";

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_schema_version"), true);
});

test("rejects missing story sections", () => {
  const output = createValidOutline();
  output.storyStructure = output.storyStructure.slice(0, 5);

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_story_structure"), true);
});

test("rejects duplicate story section identifiers", () => {
  const output = createValidOutline();
  output.storyStructure[1].id = "hook";

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "duplicate_story_section"), true);
});

test("rejects percentages that do not total 100", () => {
  const output = createValidOutline();
  output.storyStructure[0].percentage = 10;

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_percentage_total"), true);
});

test("rejects section durations that do not match episode duration", () => {
  const output = createValidOutline();
  output.storyStructure[0].targetMinutes = 5;

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_duration_total"), true);
});

test("rejects unauthorized project context fields", () => {
  const output = createValidOutline();
  output.projectContext = {
    id: 1,
    name: "Test Project",
    private_secret: "must-not-be-accepted"
  };

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_project_context"), true);
});

test("rejects unauthorized character context fields", () => {
  const output = createValidOutline();
  output.projectContext = { id: 1, name: "Test Project" };
  output.characterContext = {
    id: 10,
    project_id: 1,
    name: "Astra",
    private_data: "must-not-be-accepted"
  };

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_character_context"), true);
});

test("rejects a character linked to another project", () => {
  const output = createValidOutline();
  output.projectContext = {
    id: 1,
    name: "Project One"
  };
  output.characterContext = {
    id: 10,
    project_id: 2,
    name: "Astra"
  };

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "context_project_mismatch"), true);
});

test("rejects an invalid creator", () => {
  const output = createValidOutline();
  output.createdBy = "unauthorized_agent";

  const result = validateEpisodeOutline(output);

  assert.equal(result.valid, false);
  assert.equal(hasError(result, "invalid_creator"), true);
});

console.log("Scriptwriter Output Validator tests passed.");
console.log("Schema, story structure and duration checks passed.");
console.log("Project and character context security checks passed.");
