
import test from "node:test";
import assert from "node:assert/strict";

import {
  createVisualProductionPack
} from "../src/agents/visual-production-pack-generator.js";

import {
  createVisualExecutionPlan
} from "../src/agents/visual-execution-plan-generator.js";

function createShotPlan({
  targetDurationSeconds = 60,
  sceneDurations = [20, 40]
} = {}) {
  const totalSceneDurationSeconds = sceneDurations.reduce(
    (total, duration) => total + duration,
    0
  );

  return {
    documentType: "episode_shot_plan",
    schemaVersion: "1.0.0",
    language: "English",

    sourceScreenplay: {
      title: "The Last Signal",
      topic: "A mysterious signal reaches a research station.",
      language: "English"
    },

    characterContinuity: [
      {
        id: "character-1",
        name: "Alex",
        role: "Researcher",
        description: "A scientist wearing a dark blue jacket."
      }
    ],

    productionSummary: {
      targetDurationSeconds,
      totalSceneDurationSeconds,
      actualEstimatedDurationMinutes:
        totalSceneDurationSeconds / 60,
      durationDifferenceSeconds:
        totalSceneDurationSeconds - targetDurationSeconds
    },

    scenes: sceneDurations.map((duration, index) => ({
      sceneNumber: index + 1,
      heading: `INT. RESEARCH STATION - SCENE ${index + 1}`,
      location: "Research station",
      timeOfDay: "Night",
      estimatedDurationSeconds: duration,

      shots: [
        {
          shotNumber: 1,
          shotType: "Wide shot",
          movement: "Slow dolly-in",
          visualPrompt: "A cinematic view of a research station.",
          characterReferences: ["character-1"]
        }
      ]
    }))
  };
}

function createExecutionPlan(options = {}) {
  const shotPlan = createShotPlan(options);

  const visualPack = createVisualProductionPack({
    shotPlan
  });

  const executionPlan = createVisualExecutionPlan({
    visualPack
  });

  return {
    shotPlan,
    visualPack,
    executionPlan
  };
}

test("duration report is preserved across the complete visual planning handoff", () => {
  const {
    shotPlan,
    visualPack,
    executionPlan
  } = createExecutionPlan();

  const expectedReport = {
    targetDurationSeconds: 60,
    totalSceneDurationSeconds: 60,
    actualEstimatedDurationMinutes: 1,
    durationDifferenceSeconds: 0,
    durationStatus: "on_target"
  };

  assert.deepEqual(
    visualPack.sourceShotPlan.durationReport,
    expectedReport
  );

  assert.deepEqual(
    executionPlan.sourceVisualPack.durationReport,
    expectedReport
  );

  assert.equal(
    shotPlan.productionSummary.totalSceneDurationSeconds,
    executionPlan.sourceVisualPack.durationReport.totalSceneDurationSeconds
  );
});

test("over-target duration remains accurate through visual planning", () => {
  const {
    visualPack,
    executionPlan
  } = createExecutionPlan({
    targetDurationSeconds: 60,
    sceneDurations: [30, 39]
  });

  const expectedReport = {
    targetDurationSeconds: 60,
    totalSceneDurationSeconds: 69,
    actualEstimatedDurationMinutes: 69 / 60,
    durationDifferenceSeconds: 9,
    durationStatus: "over_target"
  };

  assert.deepEqual(
    visualPack.sourceShotPlan.durationReport,
    expectedReport
  );

  assert.deepEqual(
    executionPlan.sourceVisualPack.durationReport,
    expectedReport
  );
});

test("under-target duration remains accurate through visual planning", () => {
  const {
    visualPack,
    executionPlan
  } = createExecutionPlan({
    targetDurationSeconds: 60,
    sceneDurations: [20, 31]
  });

  const expectedReport = {
    targetDurationSeconds: 60,
    totalSceneDurationSeconds: 51,
    actualEstimatedDurationMinutes: 51 / 60,
    durationDifferenceSeconds: -9,
    durationStatus: "under_target"
  };

  assert.deepEqual(
    visualPack.sourceShotPlan.durationReport,
    expectedReport
  );

  assert.deepEqual(
    executionPlan.sourceVisualPack.durationReport,
    expectedReport
  );
});

test("visual execution plan keeps generation and paid services disabled", () => {
  const { executionPlan } = createExecutionPlan();

  assert.equal(
    executionPlan.executionPolicy.executionEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.generationEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.externalAiCallsEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.paidGenerationEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.publishingEnabled,
    false
  );

  assert.equal(
    executionPlan.executionPolicy.requiresHumanReview,
    true
  );
});

console.log("Visual duration handoff tests passed.");
console.log("On-target, over-target and under-target duration reports verified.");
console.log("Paid generation and external AI calls remain disabled.");
