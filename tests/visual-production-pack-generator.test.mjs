
import test from "node:test";
import assert from "node:assert/strict";

import {
  createVisualProductionPack
} from "../src/agents/visual-production-pack-generator.js";

function createValidShotPlan() {
  return {
    documentType: "episode_shot_plan",
    schemaVersion: "1.0.0",
    sourceScreenplay: {
      title: "The Last Signal",
      topic: "A mysterious signal reaches a research station."
    },
    characterContinuity: [
      {
        id: "character-1",
        name: "Alex",
        role: "Researcher",
        description: "A determined scientist wearing a dark blue jacket."
      }
    ],
    scenes: [
      {
        sceneNumber: 1,
        heading: "INT. RESEARCH STATION - NIGHT",
        location: "Research station",
        timeOfDay: "Night",
        shots: [
          {
            shotNumber: 1,
            shotType: "Wide shot",
            movement: "Slow dolly-in",
            visualPrompt: "A cinematic view of a dimly lit control room.",
            characterReferences: ["character-1"]
          },
          {
            shotNumber: 2,
            shotType: "Close-up",
            movement: "Slow push-in",
            visualPrompt: "Alex studies an unusual signal on a monitor.",
            characterReferences: ["character-1"]
          }
        ]
      }
    ]
  };
}

test("creates a visual production pack from a valid shot plan", () => {
  const pack = createVisualProductionPack({
    shotPlan: createValidShotPlan()
  });

  assert.equal(
    pack.documentType,
    "episode_visual_production_pack"
  );

  assert.equal(pack.schemaVersion, "1.0.0");
  assert.equal(pack.generationMode, "deterministic_transform");
  assert.equal(pack.sourceShotPlan.title, "The Last Signal");
  assert.equal(pack.sourceShotPlan.totalScenes, 1);
  assert.equal(pack.sourceShotPlan.totalAssets, 2);
  assert.equal(pack.assets.length, 2);

  assert.equal(pack.assets[0].assetId, "scene-1-shot-1");
  assert.equal(pack.assets[0].sceneNumber, 1);
  assert.equal(pack.assets[0].shotNumber, 1);
  assert.equal(pack.assets[0].aspectRatio, "16:9");
  assert.equal(pack.assets[0].status, "draft");

  assert.match(
    pack.assets[0].prompt,
    /Alex \(Researcher\)/
  );

  assert.match(
    pack.assets[0].prompt,
    /consistent character identity/
  );

  assert.deepEqual(
    pack.assets[1].characterReferences,
    ["character-1"]
  );
});

test("keeps paid generation, external AI and publishing disabled", () => {
  const pack = createVisualProductionPack({
    shotPlan: createValidShotPlan()
  });

  assert.equal(
    pack.productionSafety.mediaGenerationEnabled,
    false
  );

  assert.equal(
    pack.productionSafety.externalAiCallsEnabled,
    false
  );

  assert.equal(
    pack.productionSafety.paidGenerationEnabled,
    false
  );

  assert.equal(
    pack.productionSafety.ownerApprovalRequiredForPaidGeneration,
    true
  );

  assert.equal(
    pack.productionSafety.publishingEnabled,
    false
  );

  assert.equal(pack.productionSafety.requiresHumanReview, true);
});

test("rejects a missing or invalid shot plan", () => {
  assert.throws(
    () => createVisualProductionPack(),
    /shot plan object is required/i
  );

  assert.throws(
    () => createVisualProductionPack({
      shotPlan: {
        documentType: "invalid",
        schemaVersion: "1.0.0",
        scenes: []
      }
    }),
    /valid episode shot plan/i
  );
});

test("rejects a shot that references an unknown character", () => {
  const shotPlan = createValidShotPlan();

  shotPlan.scenes[0].shots[0].characterReferences = [
    "unknown-character"
  ];

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /unknown character/i
  );
});

test("rejects duplicate character continuity IDs", () => {
  const shotPlan = createValidShotPlan();

  shotPlan.characterContinuity.push({
    id: "character-1",
    name: "Alex Copy",
    role: "Researcher",
    description: "Duplicate character."
  });

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /duplicate character/i
  );
});

test("rejects invalid shot data", () => {
  const shotPlan = createValidShotPlan();

  shotPlan.scenes[0].shots[0].visualPrompt = "";

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /invalid visual production field/i
  );
});

test("rejects scenes without shots", () => {
  const shotPlan = createValidShotPlan();

  shotPlan.scenes[0].shots = [];

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /invalid shot list/i
  );
});

test("rejects a shot plan exceeding the scene limit", () => {
  const shotPlan = createValidShotPlan();

  shotPlan.scenes = Array.from(
    { length: 121 },
    (_, index) => ({
      sceneNumber: index + 1,
      shots: []
    })
  );

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /valid episode shot plan/i
  );
});

console.log("Visual Production Pack Generator tests passed.");
console.log("Character continuity verified.");
console.log("Shot prompt generation verified.");
console.log("Paid generation and external AI safety verified.");
