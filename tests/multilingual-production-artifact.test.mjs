
import test from "node:test";
import assert from "node:assert/strict";

import {
  createEpisodeShotPlan
} from "../src/agents/production-shot-plan-generator.js";

import {
  createVisualProductionPack
} from "../src/agents/visual-production-pack-generator.js";

import {
  createVisualExecutionPlan
} from "../src/agents/visual-execution-plan-generator.js";

const LANGUAGES = [
  "English",
  "Spanish",
  "Portuguese (Brazil)",
  "German",
  "French",
  "Russian",
  "Persian",
  "Arabic",
  "Turkish",
  "Chinese (Simplified)"
];

function createScreenplay(language) {
  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_template",
    title: "The Last Cosmic Gate",
    topic: "A mysterious signal beyond the stars",
    genre: "Fantasy Science Fiction",
    targetAudience: "Global audience",
    language,
    durationMinutes: 15,
    logline: "An explorer discovers an ancient cosmic gateway.",
    creativeDirection: {
      tone: "Cinematic and mysterious",
      style: "Epic science fiction",
      continuityNotes: "Preserve character identity and visual continuity."
    },
    characterRoster: [{
      id: "hero-1",
      name: "Ragnar",
      role: "protagonist",
      description: "A brave explorer with a distinctive cinematic appearance."
    }],
    scenes: [{
      sceneNumber: 1,
      heading: "EXT. ANCIENT COSMIC GATE - NIGHT",
      location: "A remote planet",
      timeOfDay: "Night",
      estimatedDurationSeconds: 900,
      visualDescription: "An enormous ancient gateway glows beneath the stars.",
      action: "Ragnar approaches the mysterious gateway.",
      dialogue: [{
        character: "Ragnar",
        line: "The signal is coming from beyond the gate.",
        delivery: "Quietly, with determination."
      }],
      cameraShots: [{
        shotType: "Wide cinematic shot",
        movement: "Slow forward dolly",
        visualPrompt: "A monumental cosmic gateway beneath a field of stars."
      }]
    }],
    createdBy: "scriptwriter",
    createdAt: "2026-12-11T00:00:00.000Z"
  };
}

function assertSafeExecutionPlan(plan, language) {
  assert.equal(plan.language, language);
  assert.equal(plan.sourceVisualPack.language, language);

  assert.equal(plan.executionPolicy.mode, "review_only");
  assert.equal(plan.executionPolicy.executionEnabled, false);
  assert.equal(plan.executionPolicy.generationEnabled, false);
  assert.equal(plan.executionPolicy.externalAiCallsEnabled, false);
  assert.equal(plan.executionPolicy.paidGenerationEnabled, false);
  assert.equal(plan.executionPolicy.publishingEnabled, false);
  assert.equal(plan.executionPolicy.requiresHumanReview, true);
  assert.equal(
    plan.executionPolicy.ownerApprovalRequiredForGeneration,
    true
  );

  const jobs = plan.batches.flatMap(batch => batch.jobs);

  assert.ok(jobs.length > 0);
  assert.equal(jobs.length, plan.executionSummary.totalJobs);

  for (const job of jobs) {
    assert.equal(job.productionLanguage, language);
    assert.equal(job.generationEnabled, false);
    assert.equal(job.provider, null);
    assert.equal(job.model, null);
    assert.equal(job.requiresHumanReview, true);
  }
}

for (const language of LANGUAGES) {
  test(
    `preserves ${language} across all deterministic production stages`,
    () => {
      const screenplay = createScreenplay(language);

      const shotPlan = createEpisodeShotPlan({
        screenplay
      });

      assert.equal(shotPlan.language, language);
      assert.equal(
        shotPlan.sourceScreenplay.language,
        language
      );

      const visualPack = createVisualProductionPack({
        shotPlan
      });

      assert.equal(visualPack.language, language);
      assert.equal(
        visualPack.sourceShotPlan.language,
        language
      );

      assert.ok(visualPack.assets.length > 0);

      for (const asset of visualPack.assets) {
        assert.equal(asset.productionLanguage, language);
        assert.ok(asset.prompt.includes(language));
        assert.equal(asset.requiresHumanReview, true);
        assert.equal(asset.status, "draft");
      }

      const executionPlan = createVisualExecutionPlan({
        visualPack
      });

      assertSafeExecutionPlan(executionPlan, language);
    }
  );
}

test("rejects a visual pack with paid generation enabled", () => {
  const shotPlan = createEpisodeShotPlan({
    screenplay: createScreenplay("English")
  });

  const visualPack = createVisualProductionPack({
    shotPlan
  });

  visualPack.productionSafety.paidGenerationEnabled = true;

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /paidGenerationEnabled/
  );
});

test("rejects an asset with a mismatched production language", () => {
  const shotPlan = createEpisodeShotPlan({
    screenplay: createScreenplay("English")
  });

  const visualPack = createVisualProductionPack({
    shotPlan
  });

  visualPack.assets[0].productionLanguage = "Spanish";

  assert.throws(
    () => createVisualExecutionPlan({ visualPack }),
    /production language does not match/
  );
});
