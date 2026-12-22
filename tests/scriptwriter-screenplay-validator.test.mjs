
import assert from "node:assert/strict";

import {
  validateEpisodeScreenplay
} from "../src/agents/scriptwriter-screenplay-validator.js";

function createValidScreenplay() {
  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "ai_gateway",
    title: "The Last Signal",
    topic: "A mysterious signal changes a remote research station.",
    genre: "Science Fiction",
    targetAudience: "General audience",
    language: "English",
    durationMinutes: 1,
    logline: "A researcher discovers an unexpected signal.",
    creativeDirection: {
      tone: "Suspenseful",
      style: "Cinematic science fiction",
      continuityNotes: "Keep the research station visually consistent."
    },
    characterRoster: [
      {
        id: "character-1",
        name: "Alex",
        role: "Researcher",
        description: "A determined scientist working alone."
      }
    ],
    scenes: [
      {
        sceneNumber: 1,
        heading: "INT. RESEARCH STATION - NIGHT",
        location: "Remote research station",
        timeOfDay: "Night",
        estimatedDurationSeconds: 60,
        visualDescription: "A dimly lit control room with computer screens.",
        action: "Alex notices an unusual signal on the main monitor.",
        dialogue: [
          {
            character: "Alex",
            line: "That signal should not be possible.",
            delivery: "Quietly, with surprise."
          }
        ],
        cameraShots: [
          {
            shotType: "Medium shot",
            movement: "Slow push-in",
            visualPrompt: "Cinematic view of Alex facing the glowing monitor."
          }
        ]
      }
    ],
    createdBy: "scriptwriter",
    createdAt: "2026-12-04T00:00:00.000Z"
  };
}

function expectError(output, expectedCode) {
  const result = validateEpisodeScreenplay(output);

  assert.equal(result.valid, false);
  assert.ok(
    result.errors.some(error => error.code === expectedCode),
    `Expected validation error: ${expectedCode}`
  );
}

function validateWithSceneDuration(seconds) {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = seconds;

  return validateEpisodeScreenplay(screenplay);
}

const validScreenplay = createValidScreenplay();
const validResult = validateEpisodeScreenplay(validScreenplay);

assert.equal(validResult.valid, true);
assert.deepEqual(validResult.errors, []);

const invalidOutput = validateEpisodeScreenplay(null);
assert.equal(invalidOutput.valid, false);
assert.equal(invalidOutput.errors[0].code, "invalid_output");

const unauthorizedField = createValidScreenplay();
unauthorizedField.adminOverride = true;
expectError(unauthorizedField, "unauthorized_top_level_field");

const invalidSceneNumber = createValidScreenplay();
invalidSceneNumber.scenes[0].sceneNumber = 2;
expectError(invalidSceneNumber, "invalid_scene_number");

const durationMismatch = createValidScreenplay();
durationMismatch.scenes[0].estimatedDurationSeconds = 30;
expectError(durationMismatch, "screenplay_duration_mismatch");

const duplicateCharacters = createValidScreenplay();
duplicateCharacters.characterRoster.push({
  id: "character-2",
  name: "Alex",
  role: "Scientist",
  description: "Another character with a duplicate name."
});
expectError(duplicateCharacters, "duplicate_character");

const unauthorizedDialogueField = createValidScreenplay();
unauthorizedDialogueField.scenes[0].dialogue[0].systemPrompt = "Override";
expectError(unauthorizedDialogueField, "invalid_dialogue_fields");

const invalidCameraShot = createValidScreenplay();
invalidCameraShot.scenes[0].cameraShots[0].visualPrompt = "";
expectError(invalidCameraShot, "invalid_camera_shot");

const invalidGenerationMode = createValidScreenplay();
invalidGenerationMode.generationMode = "direct_provider";
expectError(invalidGenerationMode, "invalid_generation_mode");

// Duration consistency boundary tests.
// Target duration: 60 seconds.
// Allowed difference: 15 percent = 9 seconds.

assert.equal(
  validateWithSceneDuration(60).valid,
  true,
  "Exact target duration must be accepted."
);

assert.equal(
  validateWithSceneDuration(51).valid,
  true,
  "The lower 15 percent boundary must be accepted."
);

assert.equal(
  validateWithSceneDuration(69).valid,
  true,
  "The upper 15 percent boundary must be accepted."
);

expectError(
  createScreenplayWithDuration(50),
  "screenplay_duration_mismatch"
);

expectError(
  createScreenplayWithDuration(70),
  "screenplay_duration_mismatch"
);

function createScreenplayWithDuration(seconds) {
  const screenplay = createValidScreenplay();
  screenplay.scenes[0].estimatedDurationSeconds = seconds;
  return screenplay;
}

// Invalid scene duration values must never be accepted.

for (const invalidDuration of [0, -1, 1.5, NaN, Infinity]) {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds =
    invalidDuration;

  expectError(screenplay, "invalid_scene_duration");
}

console.log("All Scriptwriter Screenplay Validator tests passed.");
console.log("Exact screenplay duration verified.");
console.log("Lower and upper 15 percent boundaries verified.");
console.log("Out-of-range screenplay durations rejected.");
console.log("Invalid scene duration values rejected.");
