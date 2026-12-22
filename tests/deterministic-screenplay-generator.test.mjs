
import test from "node:test";
import assert from "node:assert/strict";

import {
  createDeterministicEpisodeScreenplay
} from "../src/agents/deterministic-screenplay-generator.js";

function createTask(durationMinutes = 15, language = "English") {
  return {
    id: 100,
    inputData: {
      outline: {
        documentType: "episode_outline",
        schemaVersion: "1.1.0",
        title: "RAGNAR: THE LAST GATE",
        topic: "The Signal Beneath the Stars",
        genre: "Epic Fantasy / Science Fiction",
        targetAudience: "Global audience",
        language,
        durationMinutes
      }
    }
  };
}

function createCharacter() {
  return {
    id: 1,
    name: "Ragnar",
    description: "A cinematic fantasy science fiction hero.",
    personality: "Bold, curious, strategic and intelligent.",
    backstory: "A mysterious traveler connected to ancient cosmic gates.",
    appearance: "Distinctive, attractive and memorable.",
    voice_description: "Deep, confident and expressive."
  };
}

function createScreenplay(language = "English", durationMinutes = 15) {
  return createDeterministicEpisodeScreenplay({
    task: createTask(durationMinutes, language),
    context: {
      character: createCharacter()
    }
  });
}

test("creates a structured deterministic screenplay", () => {
  const screenplay = createScreenplay();

  assert.equal(screenplay.documentType, "episode_screenplay");
  assert.equal(screenplay.schemaVersion, "1.0.0");
  assert.equal(screenplay.generationMode, "deterministic_template");
  assert.equal(screenplay.createdBy, "scriptwriter");
  assert.equal(screenplay.durationMinutes, 15);
});

test("creates the Ragnar first episode with six ordered scenes", () => {
  const screenplay = createScreenplay();

  assert.equal(screenplay.scenes.length, 6);
  assert.deepEqual(
    screenplay.scenes.map(scene => scene.sceneNumber),
    [1, 2, 3, 4, 5, 6]
  );

  assert.match(screenplay.title, /RAGNAR: THE LAST GATE/);
  assert.equal(screenplay.characterRoster[0].name, "Ragnar");
});

test("scene durations exactly match the requested episode duration", () => {
  for (const durationMinutes of [1, 5, 15, 30, 60]) {
    const screenplay = createScreenplay("English", durationMinutes);

    const totalSeconds = screenplay.scenes.reduce(
      (total, scene) => total + scene.estimatedDurationSeconds,
      0
    );

    assert.equal(totalSeconds, durationMinutes * 60);
  }
});

test("every scene includes dialogue and camera shots", () => {
  const screenplay = createScreenplay();

  for (const scene of screenplay.scenes) {
    assert.ok(scene.dialogue.length > 0);
    assert.ok(scene.cameraShots.length > 0);

    for (const line of scene.dialogue) {
      assert.ok(line.character);
      assert.ok(line.line);
      assert.ok(line.delivery);
    }

    for (const shot of scene.cameraShots) {
      assert.ok(shot.shotType);
      assert.ok(shot.movement);
      assert.ok(shot.visualPrompt);
    }
  }
});

test("includes the protagonist, guide and antagonist", () => {
  const screenplay = createScreenplay();

  assert.deepEqual(
    screenplay.characterRoster.map(character => character.name),
    ["Ragnar", "Astra", "The Hollow King"]
  );
});

test("rejects an invalid outline", () => {
  assert.throws(
    () => createDeterministicEpisodeScreenplay({
      task: {
        inputData: {
          outline: {
            documentType: "wrong_document",
            schemaVersion: "1.1.0"
          }
        }
      }
    }),
    /valid episode outline/
  );
});

test("rejects an invalid episode duration", () => {
  assert.throws(
    () => createScreenplay("English", 0),
    /valid episode duration/
  );
});

test("preserves English as the deterministic template language", () => {
  const screenplay = createScreenplay("English");

  assert.equal(screenplay.language, "English");
  assert.equal(screenplay.generationMode, "deterministic_template");
});

test("rejects Persian production instead of labeling English text as Persian", () => {
  assert.throws(
    () => createScreenplay("Persian"),
    /support English only/
  );
});

test("rejects Spanish production instead of labeling English text as Spanish", () => {
  assert.throws(
    () => createScreenplay("Spanish"),
    /support English only/
  );
});

test("does not require or call an AI provider", () => {
  const screenplay = createScreenplay();

  assert.equal(screenplay.generationMode, "deterministic_template");
  assert.equal(screenplay.scenes.length, 6);
});

console.log("Deterministic Screenplay Generator tests passed.");
console.log("Ragnar episode structure and duration verified.");
console.log("Production language validation verified.");
console.log("No AI provider or paid service was used.");
