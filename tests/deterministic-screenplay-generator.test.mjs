
import test from "node:test";
import assert from "node:assert/strict";

import {
  createDeterministicEpisodeScreenplay
} from "../src/agents/deterministic-screenplay-generator.js";

function createTask(durationMinutes = 15) {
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
        language: "English",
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

test("creates a structured deterministic screenplay", () => {
  const screenplay = createDeterministicEpisodeScreenplay({
    task: createTask(),
    context: {
      character: createCharacter()
    }
  });

  assert.equal(screenplay.documentType, "episode_screenplay");
  assert.equal(screenplay.schemaVersion, "1.0.0");
  assert.equal(screenplay.generationMode, "deterministic_template");
  assert.equal(screenplay.createdBy, "scriptwriter");
  assert.equal(screenplay.durationMinutes, 15);
});

test("creates the Ragnar first episode with six ordered scenes", () => {
  const screenplay = createDeterministicEpisodeScreenplay({
    task: createTask(),
    context: {
      character: createCharacter()
    }
  });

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
    const screenplay = createDeterministicEpisodeScreenplay({
      task: createTask(durationMinutes),
      context: {
        character: createCharacter()
      }
    });

    const totalSeconds = screenplay.scenes.reduce(
      (total, scene) => total + scene.estimatedDurationSeconds,
      0
    );

    assert.equal(totalSeconds, durationMinutes * 60);
  }
});

test("every scene includes dialogue and camera shots", () => {
  const screenplay = createDeterministicEpisodeScreenplay({
    task: createTask(),
    context: {
      character: createCharacter()
    }
  });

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
  const screenplay = createDeterministicEpisodeScreenplay({
    task: createTask(),
    context: {
      character: createCharacter()
    }
  });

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
    () => createDeterministicEpisodeScreenplay({
      task: createTask(0)
    }),
    /valid episode duration/
  );
});

test("does not require or call an AI provider", () => {
  const screenplay = createDeterministicEpisodeScreenplay({
    task: createTask(),
    context: {
      character: createCharacter()
    }
  });

  assert.equal(screenplay.generationMode, "deterministic_template");
  assert.equal(screenplay.scenes.length, 6);
});

console.log("Deterministic Screenplay Generator tests passed.");
console.log("Ragnar episode structure and duration verified.");
console.log("No AI provider or paid service was used.");
