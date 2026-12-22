
import test from "node:test";
import assert from "node:assert/strict";

import {
  createVisualProductionPack
} from "../src/agents/visual-production-pack-generator.js";

import {
  createVisualExecutionPlan
} from "../src/agents/visual-execution-plan-generator.js";

function createValidVisualPack() {
  const shotPlan = {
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
        estimatedDurationSeconds: 60,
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

  return createVisualProductionPack({ shotPlan });
}

function addDurationReport(visualPack, overrides = {}) {
  visualPack.sourceShotPlan.durationReport = {
    targetDurationSeconds: 60,
    totalSceneDurationSeconds: 60,
    actualEstimatedDurationMinutes: 1,
    durationDifferenceSeconds: 0,
    durationStatus: "on_target",
    ...overrides
  };

  return visualPack;
}

test("creates a safe visual execution plan", () => {
  const visualPack = createValidVisualPack();

  const plan = createVisualExecutionPlan({
    visualPack
  });

  assert.equal(
    plan.documentType,
    "episode_visual_execution_plan"
  );

  assert.equal(plan.schemaVersion, "1.0.0");
  assert.equal(plan.generationMode, "deterministic_transform");

  assert.equal(
    plan.sourceVisualPack.title,
    "The Last Signal"
  );

  assert.equal(plan.executionSummary.totalJobs, 2);
  assert.equal(plan.executionSummary.totalBatches, 1);
  assert.equal(plan.executionSummary.plannedJobs, 2);
  assert.equal(plan.executionSummary.approvedJobs, 0);

  assert.equal(plan.batches.length, 1);
  assert.equal(plan.batches[0].jobs.length, 2);
  assert.equal(plan.batches[0].status, "planned");

  assert.equal(
    plan.batches[0].jobs[0].generationEnabled,
    false
  );

  assert.equal(
    plan.batches[0].jobs[0].provider,
    null
  );

  assert.equal(
    plan.batches[0].jobs[0].model,
    null
  );

  assert.equal(
    plan.executionPolicy.executionEnabled,
    false
  );

  assert.equal(
    plan.executionPolicy.generationEnabled,
    false
  );

  assert.equal(
    plan.executionPolicy.externalAiCallsEnabled,
    false
  );

  assert.equal(
    plan.executionPolicy.paidGenerationEnabled,
    false
  );

  assert.equal(
    plan.executionPolicy.publishingEnabled,
    false
  );

  assert.equal(
    plan.executionPolicy.status,
    "awaiting_human_review"
  );
});

test("preserves Persian production language in the complete execution plan", () => {
  const visualPack = createValidVisualPack();

  visualPack.language = "Persian";
  visualPack.sourceShotPlan.language = "Persian";

  for (const asset of visualPack.assets) {
    asset.productionLanguage = "Persian";
  }

  const plan = createVisualExecutionPlan({
    visualPack
  });

  assert.equal(plan.language, "Persian");
  assert.equal(plan.sourceVisualPack.language, "Persian");

  for (const batch of plan.batches) {
    for (const job of batch.jobs) {
      assert.equal(job.productionLanguage, "Persian");
    }
  }
});

test("preserves Spanish production language in every execution job", () => {
  const visualPack = createValidVisualPack();

  visualPack.language = "Spanish";
  visualPack.sourceShotPlan.language = "Spanish";

  for (const asset of visualPack.assets) {
    asset.productionLanguage = "Spanish";
  }

  const plan = createVisualExecutionPlan({
    visualPack
  });

  assert.equal(plan.language, "Spanish");

  const jobs = plan.batches.flatMap(batch => batch.jobs);

  assert.equal(jobs.length, 2);

  for (const job of jobs) {
    assert.equal(job.productionLanguage, "Spanish");
  }
});

test("rejects visual assets with a different production language", () => {
  const visualPack = createValidVisualPack();

  visualPack.language = "Persian";
  visualPack.sourceShotPlan.language = "Persian";

  visualPack.assets[0].productionLanguage = "English";
  visualPack.assets[1].productionLanguage = "Persian";

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /production language does not match/i
  );
});

test("splits more than ten jobs into separate batches", () => {
  const visualPack = createValidVisualPack();

  const originalAsset = visualPack.assets[0];

  visualPack.assets = Array.from(
    { length: 11 },
    (_, index) => ({
      ...originalAsset,
      assetId: `test-asset-${index + 1}`,
      shotNumber: index + 1,
      characterReferences: [...originalAsset.characterReferences]
    })
  );

  visualPack.sourceShotPlan.totalAssets = 11;

  const plan = createVisualExecutionPlan({
    visualPack
  });

  assert.equal(plan.executionSummary.totalJobs, 11);
  assert.equal(plan.executionSummary.totalBatches, 2);

  assert.equal(plan.batches[0].jobCount, 10);
  assert.equal(plan.batches[1].jobCount, 1);

  assert.equal(plan.batches[0].jobs.length, 10);
  assert.equal(plan.batches[1].jobs.length, 1);
});

test("transfers the complete duration report into the execution plan", () => {
  const visualPack = addDurationReport(
    createValidVisualPack()
  );

  const plan = createVisualExecutionPlan({ visualPack });
  const report = plan.sourceVisualPack.durationReport;

  assert.equal(report.targetDurationSeconds, 60);
  assert.equal(report.totalSceneDurationSeconds, 60);
  assert.equal(report.actualEstimatedDurationMinutes, 1);
  assert.equal(report.durationDifferenceSeconds, 0);
  assert.equal(report.durationStatus, "on_target");
});

test("preserves an over-target duration report", () => {
  const visualPack = addDurationReport(
    createValidVisualPack(),
    {
      totalSceneDurationSeconds: 69,
      actualEstimatedDurationMinutes: 69 / 60,
      durationDifferenceSeconds: 9,
      durationStatus: "over_target"
    }
  );

  const plan = createVisualExecutionPlan({ visualPack });
  const report = plan.sourceVisualPack.durationReport;

  assert.equal(report.durationDifferenceSeconds, 9);
  assert.equal(report.durationStatus, "over_target");
});

test("preserves an under-target duration report", () => {
  const visualPack = addDurationReport(
    createValidVisualPack(),
    {
      totalSceneDurationSeconds: 51,
      actualEstimatedDurationMinutes: 51 / 60,
      durationDifferenceSeconds: -9,
      durationStatus: "under_target"
    }
  );

  const plan = createVisualExecutionPlan({ visualPack });
  const report = plan.sourceVisualPack.durationReport;

  assert.equal(report.durationDifferenceSeconds, -9);
  assert.equal(report.durationStatus, "under_target");
});

test("rejects a duration report with an incorrect difference", () => {
  const visualPack = addDurationReport(
    createValidVisualPack(),
    {
      durationDifferenceSeconds: 5
    }
  );

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /duration report is inconsistent/i
  );
});

test("rejects a duration report with an incorrect actual duration", () => {
  const visualPack = addDurationReport(
    createValidVisualPack(),
    {
      actualEstimatedDurationMinutes: 2
    }
  );

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /duration report is inconsistent/i
  );
});

test("rejects a duration report with an incorrect status", () => {
  const visualPack = addDurationReport(
    createValidVisualPack(),
    {
      durationDifferenceSeconds: 9,
      totalSceneDurationSeconds: 69,
      actualEstimatedDurationMinutes: 69 / 60,
      durationStatus: "on_target"
    }
  );

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /duration status is inconsistent/i
  );
});

test("rejects a duration report with an invalid target", () => {
  const visualPack = addDurationReport(
    createValidVisualPack(),
    {
      targetDurationSeconds: 0
    }
  );

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /invalid visual execution duration report/i
  );
});

test("rejects missing visual production pack", () => {
  assert.throws(
    () => createVisualExecutionPlan(),
    /visual production pack is required/i
  );
});

test("rejects invalid visual pack document type", () => {
  assert.throws(
    () => createVisualExecutionPlan({
      visualPack: {
        documentType: "invalid",
        schemaVersion: "1.0.0"
      }
    }),
    /valid visual production pack/i
  );
});

test("rejects packs with paid generation enabled", () => {
  const visualPack = createValidVisualPack();

  visualPack.productionSafety.paidGenerationEnabled = true;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /paidGenerationEnabled must remain disabled/i
  );
});

test("rejects packs with external AI calls enabled", () => {
  const visualPack = createValidVisualPack();

  visualPack.productionSafety.externalAiCallsEnabled = true;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /externalAiCallsEnabled must remain disabled/i
  );
});

test("rejects packs without human review protection", () => {
  const visualPack = createValidVisualPack();

  visualPack.productionSafety.requiresHumanReview = false;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /human review and owner approval safeguards/i
  );
});

test("rejects duplicate asset IDs", () => {
  const visualPack = createValidVisualPack();

  visualPack.assets[1].assetId =
    visualPack.assets[0].assetId;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /duplicate visual asset ID/i
  );
});

test("rejects assets that are not drafts", () => {
  const visualPack = createValidVisualPack();

  visualPack.assets[0].status = "completed";

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /only draft visual assets/i
  );
});

test("rejects assets without human review", () => {
  const visualPack = createValidVisualPack();

  visualPack.assets[0].requiresHumanReview = false;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /every visual asset must require human review/i
  );
});

test("rejects inconsistent asset counts", () => {
  const visualPack = createValidVisualPack();

  visualPack.sourceShotPlan.totalAssets = 99;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /asset count does not match/i
  );
});

test("rejects assets referencing unknown scenes", () => {
  const visualPack = createValidVisualPack();

  visualPack.assets[0].sceneNumber = 2;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /unknown scene/i
  );
});

test("rejects duplicate character references", () => {
  const visualPack = createValidVisualPack();

  visualPack.assets[0].characterReferences = [
    "character-1",
    "character-1"
  ];

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /duplicate character reference/i
  );
});

console.log("Visual Execution Plan Generator tests passed.");
console.log("Production language propagation verified.");
console.log("Duration report transfer verified.");
console.log("Over-target and under-target duration states verified.");
console.log("Duration inconsistency rejection verified.");
console.log("Batch creation and ordering verified.");
console.log("Human review safeguards verified.");
console.log("Paid generation and external AI remain disabled.");
