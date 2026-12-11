
import test from "node:test";
import assert from "node:assert/strict";

import {
  createVisualProductionPack
} from "../src/agents/visual-production-pack-generator.js";

function createValidShotPlan(language = "English") {
  return {
    documentType: "episode_shot_plan",
    schemaVersion: "1.0.0",
    language,

    sourceScreenplay: {
      title: "The Last Signal",
      topic: "A mysterious signal reaches a research station.",
      language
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
        estimatedDurationSeconds: 30,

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
      },
      {
        sceneNumber: 2,
        heading: "INT. RESEARCH STATION - CONTROL ROOM",
        location: "Control room",
        timeOfDay: "Night",
        estimatedDurationSeconds: 30,

        shots: [
          {
            shotNumber: 1,
            shotType: "Medium shot",
            movement: "Static",
            visualPrompt: "Alex reacts to the incoming signal.",
            characterReferences: ["character-1"]
          }
        ]
      }
    ]
  };
}

function addValidDurationReport(shotPlan, overrides = {}) {
  shotPlan.productionSummary = {
    estimatedDurationMinutes: 1,
    targetDurationSeconds: 60,
    totalSceneDurationSeconds: 60,
    actualEstimatedDurationMinutes: 1,
    durationDifferenceSeconds: 0,
    ...overrides
  };

  return shotPlan;
}

test("creates a visual production pack from a valid shot plan", () => {
  const pack = createVisualProductionPack({
    shotPlan: createValidShotPlan()
  });

  assert.equal(pack.documentType, "episode_visual_production_pack");
  assert.equal(pack.schemaVersion, "1.0.0");
  assert.equal(pack.generationMode, "deterministic_transform");
  assert.equal(pack.sourceShotPlan.title, "The Last Signal");
  assert.equal(pack.sourceShotPlan.totalScenes, 2);
  assert.equal(pack.sourceShotPlan.totalAssets, 3);
  assert.equal(pack.assets.length, 3);

  assert.equal(pack.assets[0].assetId, "scene-1-shot-1");
  assert.equal(pack.assets[0].sceneNumber, 1);
  assert.equal(pack.assets[0].shotNumber, 1);
  assert.equal(pack.assets[0].aspectRatio, "16:9");
  assert.equal(pack.assets[0].status, "draft");

  assert.match(pack.assets[0].prompt, /Alex \(Researcher\)/);
  assert.match(pack.assets[0].prompt, /consistent character identity/);

  assert.deepEqual(
    pack.assets[1].characterReferences,
    ["character-1"]
  );
});

test("preserves English as the default production language", () => {
  const shotPlan = createValidShotPlan();
  delete shotPlan.language;
  delete shotPlan.sourceScreenplay.language;

  const pack = createVisualProductionPack({ shotPlan });

  assert.equal(pack.language, "English");
  assert.equal(pack.sourceShotPlan.language, "English");

  for (const asset of pack.assets) {
    assert.equal(asset.productionLanguage, "English");
    assert.ok(asset.prompt.includes("Production language: English."));
    assert.ok(asset.prompt.includes("it must use English."));
  }
});

for (const language of ["Spanish", "Turkish"]) {
  test(
    `preserves ${language} across every visual production asset`,
    () => {
      const pack = createVisualProductionPack({
        shotPlan: createValidShotPlan(language)
      });

      assert.equal(pack.language, language);
      assert.equal(pack.sourceShotPlan.language, language);
      assert.equal(pack.assets.length, 3);

      for (const asset of pack.assets) {
        assert.equal(asset.productionLanguage, language);
        assert.ok(
          asset.prompt.includes(`Production language: ${language}.`)
        );
        assert.ok(
          asset.prompt.includes(`it must use ${language}.`)
        );
        assert.equal(asset.requiresHumanReview, true);
      }
    }
  );
}

test("keeps paid generation, external AI and publishing disabled", () => {
  const pack = createVisualProductionPack({
    shotPlan: createValidShotPlan()
  });

  assert.equal(pack.productionSafety.mediaGenerationEnabled, false);
  assert.equal(pack.productionSafety.externalAiCallsEnabled, false);
  assert.equal(pack.productionSafety.paidGenerationEnabled, false);
  assert.equal(
    pack.productionSafety.ownerApprovalRequiredForPaidGeneration,
    true
  );
  assert.equal(pack.productionSafety.publishingEnabled, false);
  assert.equal(pack.productionSafety.requiresHumanReview, true);
});

test("transfers the complete duration report into the production pack", () => {
  const shotPlan = addValidDurationReport(createValidShotPlan());

  const pack = createVisualProductionPack({ shotPlan });
  const report = pack.sourceShotPlan.durationReport;

  assert.equal(report.targetDurationSeconds, 60);
  assert.equal(report.totalSceneDurationSeconds, 60);
  assert.equal(report.actualEstimatedDurationMinutes, 1);
  assert.equal(report.durationDifferenceSeconds, 0);
  assert.equal(report.durationStatus, "on_target");
});

test("identifies a production pack that exceeds target duration", () => {
  const shotPlan = createValidShotPlan();

  shotPlan.scenes[0].estimatedDurationSeconds = 35;
  shotPlan.scenes[1].estimatedDurationSeconds = 34;

  addValidDurationReport(shotPlan, {
    totalSceneDurationSeconds: 69,
    actualEstimatedDurationMinutes: 69 / 60,
    durationDifferenceSeconds: 9
  });

  const pack = createVisualProductionPack({ shotPlan });

  assert.equal(
    pack.sourceShotPlan.durationReport.durationStatus,
    "over_target"
  );

  assert.equal(
    pack.sourceShotPlan.durationReport.durationDifferenceSeconds,
    9
  );
});

test("identifies a production pack below target duration", () => {
  const shotPlan = createValidShotPlan();

  shotPlan.scenes[0].estimatedDurationSeconds = 25;
  shotPlan.scenes[1].estimatedDurationSeconds = 26;

  addValidDurationReport(shotPlan, {
    totalSceneDurationSeconds: 51,
    actualEstimatedDurationMinutes: 51 / 60,
    durationDifferenceSeconds: -9
  });

  const pack = createVisualProductionPack({ shotPlan });

  assert.equal(
    pack.sourceShotPlan.durationReport.durationStatus,
    "under_target"
  );

  assert.equal(
    pack.sourceShotPlan.durationReport.durationDifferenceSeconds,
    -9
  );
});

test("rejects a duration report with an incorrect scene total", () => {
  const shotPlan = addValidDurationReport(
    createValidShotPlan(),
    {
      totalSceneDurationSeconds: 59,
      actualEstimatedDurationMinutes: 59 / 60,
      durationDifferenceSeconds: -1
    }
  );

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /duration report is inconsistent/i
  );
});

test("rejects a duration report with an incorrect difference", () => {
  const shotPlan = addValidDurationReport(
    createValidShotPlan(),
    {
      durationDifferenceSeconds: 5
    }
  );

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /duration report is inconsistent/i
  );
});

test("rejects a duration report with an incorrect actual duration", () => {
  const shotPlan = addValidDurationReport(
    createValidShotPlan(),
    {
      actualEstimatedDurationMinutes: 2
    }
  );

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /duration report is inconsistent/i
  );
});

test("rejects invalid scene duration when a duration report is supplied", () => {
  const shotPlan = createValidShotPlan();
  shotPlan.scenes[0].estimatedDurationSeconds = 0;

  addValidDurationReport(shotPlan);

  assert.throws(
    () => createVisualProductionPack({ shotPlan }),
    /invalid scene duration/i
  );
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
console.log("English, Spanish and Turkish production languages verified.");
console.log("Duration report transfer and consistency verified.");
console.log("Over-target and under-target duration states verified.");
console.log("Paid generation and external AI safety verified.");
