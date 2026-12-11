
import test from "node:test";
import assert from "node:assert/strict";

import {
  createEpisodeShotPlan
} from "../src/agents/production-shot-plan-generator.js";

function createValidScreenplay(language = "English") {
  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "ai_gateway",
    title: "The Last Signal",
    topic: "A mysterious signal changes a remote research station.",
    genre: "Science Fiction",
    targetAudience: "General audience",
    language,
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
      },
      {
        id: "character-2",
        name: "Mira",
        role: "AI Assistant",
        description: "A calm station intelligence displayed on a screen."
      }
    ],
    scenes: [
      {
        sceneNumber: 1,
        heading: "INT. RESEARCH STATION - NIGHT",
        location: "Remote research station",
        timeOfDay: "Night",
        estimatedDurationSeconds: 30,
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
            shotType: "Wide shot",
            movement: "Slow dolly-in",
            visualPrompt: "Establishing view of the research station."
          },
          {
            shotType: "Close-up",
            movement: "Static",
            visualPrompt: "Alex studies the glowing monitor."
          }
        ]
      },
      {
        sceneNumber: 2,
        heading: "INT. RESEARCH STATION - CONTROL ROOM",
        location: "Control room",
        timeOfDay: "Night",
        estimatedDurationSeconds: 30,
        visualDescription: "The monitor displays an unknown signal.",
        action: "Mira identifies a repeating pattern in the signal.",
        dialogue: [
          {
            character: "Mira",
            line: "The signal is responding to us.",
            delivery: "Calmly."
          }
        ],
        cameraShots: [
          {
            shotType: "Over-the-shoulder",
            movement: "Slow pan",
            visualPrompt: "The signal pattern appears on the monitor."
          }
        ]
      }
    ],
    createdBy: "scriptwriter",
    createdAt: "2026-12-04T00:00:00.000Z"
  };
}

test("creates a shot plan from a valid screenplay", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  assert.equal(plan.documentType, "episode_shot_plan");
  assert.equal(plan.schemaVersion, "1.0.0");
  assert.equal(plan.generationMode, "deterministic_transform");
  assert.equal(plan.sourceScreenplay.title, "The Last Signal");
});

test("preserves scene order and calculates scene and shot totals", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  assert.equal(plan.productionSummary.totalScenes, 2);
  assert.equal(plan.productionSummary.totalShots, 3);
  assert.equal(plan.productionSummary.estimatedDurationMinutes, 1);

  assert.equal(plan.scenes[0].sceneNumber, 1);
  assert.equal(plan.scenes[1].sceneNumber, 2);
  assert.equal(plan.scenes[0].shots.length, 2);
  assert.equal(plan.scenes[1].shots.length, 1);
});

test("reports target and actual scene duration accurately", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  assert.equal(
    plan.productionSummary.targetDurationSeconds,
    60
  );

  assert.equal(
    plan.productionSummary.totalSceneDurationSeconds,
    60
  );

  assert.equal(
    plan.productionSummary.actualEstimatedDurationMinutes,
    1
  );

  assert.equal(
    plan.productionSummary.durationDifferenceSeconds,
    0
  );
});

test("reports a positive duration difference accurately", () => {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 39;
  screenplay.scenes[1].estimatedDurationSeconds = 30;

  const plan = createEpisodeShotPlan({ screenplay });

  assert.equal(
    plan.productionSummary.totalSceneDurationSeconds,
    69
  );

  assert.equal(
    plan.productionSummary.actualEstimatedDurationMinutes,
    69 / 60
  );

  assert.equal(
    plan.productionSummary.durationDifferenceSeconds,
    9
  );
});

test("reports a negative duration difference accurately", () => {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 21;
  screenplay.scenes[1].estimatedDurationSeconds = 30;

  const plan = createEpisodeShotPlan({ screenplay });

  assert.equal(
    plan.productionSummary.totalSceneDurationSeconds,
    51
  );

  assert.equal(
    plan.productionSummary.actualEstimatedDurationMinutes,
    51 / 60
  );

  assert.equal(
    plan.productionSummary.durationDifferenceSeconds,
    -9
  );
});

test("preserves individual scene durations in the shot plan", () => {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 24;
  screenplay.scenes[1].estimatedDurationSeconds = 36;

  const plan = createEpisodeShotPlan({ screenplay });

  assert.deepEqual(
    plan.scenes.map(scene => scene.estimatedDurationSeconds),
    [24, 36]
  );

  assert.equal(
    plan.productionSummary.totalSceneDurationSeconds,
    60
  );
});

test("accepts the lower allowed duration boundary", () => {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 21;
  screenplay.scenes[1].estimatedDurationSeconds = 30;

  const plan = createEpisodeShotPlan({ screenplay });

  assert.equal(
    plan.productionSummary.totalSceneDurationSeconds,
    51
  );

  assert.equal(
    plan.productionSummary.durationDifferenceSeconds,
    -9
  );
});

test("accepts the upper allowed duration boundary", () => {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 39;
  screenplay.scenes[1].estimatedDurationSeconds = 30;

  const plan = createEpisodeShotPlan({ screenplay });

  assert.equal(
    plan.productionSummary.totalSceneDurationSeconds,
    69
  );

  assert.equal(
    plan.productionSummary.durationDifferenceSeconds,
    9
  );
});

test("rejects a scene duration total outside the allowed boundary", () => {
  const screenplay = createValidScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 40;
  screenplay.scenes[1].estimatedDurationSeconds = 30;

  assert.throws(
    () => createEpisodeShotPlan({ screenplay }),
    /valid episode screenplay/
  );
});

test("assigns sequential shot numbers within each scene", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  assert.deepEqual(
    plan.scenes[0].shots.map(shot => shot.shotNumber),
    [1, 2]
  );

  assert.deepEqual(
    plan.scenes[1].shots.map(shot => shot.shotNumber),
    [1]
  );
});

test("preserves character continuity references in every shot", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  const expectedIds = ["character-1", "character-2"];

  for (const scene of plan.scenes) {
    for (const shot of scene.shots) {
      assert.deepEqual(shot.characterReferences, expectedIds);
    }
  }

  assert.equal(plan.characterContinuity.length, 2);
  assert.equal(plan.characterContinuity[0].name, "Alex");
  assert.equal(plan.characterContinuity[1].name, "Mira");
});

test("preserves camera instructions and scene descriptions", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  assert.equal(plan.scenes[0].heading, "INT. RESEARCH STATION - NIGHT");
  assert.equal(plan.scenes[0].location, "Remote research station");
  assert.equal(plan.scenes[0].shots[0].shotType, "Wide shot");
  assert.equal(plan.scenes[0].shots[0].movement, "Slow dolly-in");
  assert.equal(
    plan.scenes[0].shots[0].visualPrompt,
    "Establishing view of the research station."
  );
});

test("preserves English production language", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay("English")
  });

  assert.equal(plan.language, "English");
  assert.equal(plan.sourceScreenplay.language, "English");
});

test("preserves Spanish production language", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay("Spanish")
  });

  assert.equal(plan.language, "Spanish");
  assert.equal(plan.sourceScreenplay.language, "Spanish");
});

test("preserves Turkish production language", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay("Turkish")
  });

  assert.equal(plan.language, "Turkish");
  assert.equal(plan.sourceScreenplay.language, "Turkish");
});

test("preserves production language without changing the source screenplay", () => {
  for (const language of ["English", "Spanish", "Turkish"]) {
    const screenplay = createValidScreenplay(language);
    const original = JSON.stringify(screenplay);

    const plan = createEpisodeShotPlan({ screenplay });

    assert.equal(plan.language, language);
    assert.equal(plan.sourceScreenplay.language, language);
    assert.equal(JSON.stringify(screenplay), original);
  }
});

test("keeps media generation, external AI and publishing disabled", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  assert.equal(plan.productionSafety.mediaGenerationEnabled, false);
  assert.equal(plan.productionSafety.externalAiCallsEnabled, false);
  assert.equal(plan.productionSafety.requiresHumanReview, true);
  assert.equal(plan.productionSafety.publishingEnabled, false);
});

test("records the production manager and a valid creation timestamp", () => {
  const plan = createEpisodeShotPlan({
    screenplay: createValidScreenplay()
  });

  assert.equal(plan.createdBy, "production_manager");
  assert.ok(Number.isFinite(Date.parse(plan.createdAt)));
});

test("rejects a missing screenplay", () => {
  assert.throws(
    () => createEpisodeShotPlan(),
    /screenplay object is required/
  );
});

test("rejects an invalid screenplay", () => {
  const screenplay = createValidScreenplay();
  screenplay.scenes[0].sceneNumber = 9;

  assert.throws(
    () => createEpisodeShotPlan({ screenplay }),
    /valid episode screenplay/
  );
});

test("rejects a character without a valid ID", () => {
  const screenplay = createValidScreenplay();
  screenplay.characterRoster[0].id = "";

  assert.throws(
    () => createEpisodeShotPlan({ screenplay }),
    /character\.id/
  );
});

test("does not modify the original screenplay", () => {
  const screenplay = createValidScreenplay();
  const original = JSON.stringify(screenplay);

  createEpisodeShotPlan({ screenplay });

  assert.equal(JSON.stringify(screenplay), original);
});

console.log("All Production Shot Plan Generator tests passed.");
console.log("Duration reporting and boundary checks verified.");
console.log("Language propagation, scene order and character continuity verified.");
console.log("Media generation, external AI and publishing remain disabled.");
