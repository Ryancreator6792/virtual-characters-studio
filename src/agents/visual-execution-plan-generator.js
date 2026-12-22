
const MAX_ASSETS = 1440;
const MAX_BATCH_SIZE = 10;
const MAX_OUTPUT_LENGTH = 2_000_000;

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function readText(value, field, maxLength = 5000) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength
  ) {
    throw new Error(`Invalid execution plan field: ${field}.`);
  }

  return value.trim();
}

function readPositiveInteger(value, field, maximum) {
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    throw new Error(`Invalid execution plan field: ${field}.`);
  }

  return value;
}

function validateProductionSafety(safety) {
  if (!isObject(safety)) {
    throw new Error("Visual production safety settings are required.");
  }

  const disabledFlags = [
    "mediaGenerationEnabled",
    "externalAiCallsEnabled",
    "paidGenerationEnabled",
    "publishingEnabled"
  ];

  for (const flag of disabledFlags) {
    if (safety[flag] !== false) {
      throw new Error(
        `Execution is blocked because ${flag} must remain disabled.`
      );
    }
  }

  if (
    safety.requiresHumanReview !== true ||
    safety.ownerApprovalRequiredForPaidGeneration !== true
  ) {
    throw new Error(
      "Human review and owner approval safeguards are required."
    );
  }
}

function validateDurationReport(report) {
  if (report === undefined || report === null) {
    return null;
  }

  if (!isObject(report)) {
    throw new Error("Invalid visual execution duration report.");
  }

  const {
    targetDurationSeconds,
    totalSceneDurationSeconds,
    actualEstimatedDurationMinutes,
    durationDifferenceSeconds,
    durationStatus
  } = report;

  if (
    !Number.isFinite(targetDurationSeconds) ||
    targetDurationSeconds <= 0 ||
    !Number.isFinite(totalSceneDurationSeconds) ||
    totalSceneDurationSeconds <= 0 ||
    !Number.isFinite(actualEstimatedDurationMinutes) ||
    actualEstimatedDurationMinutes <= 0 ||
    !Number.isFinite(durationDifferenceSeconds)
  ) {
    throw new Error("Invalid visual execution duration report.");
  }

  const expectedDifference =
    totalSceneDurationSeconds - targetDurationSeconds;

  if (
    durationDifferenceSeconds !== expectedDifference ||
    Math.abs(
      actualEstimatedDurationMinutes -
      totalSceneDurationSeconds / 60
    ) > 0.000001
  ) {
    throw new Error(
      "Visual execution duration report is inconsistent."
    );
  }

  const expectedStatus =
    expectedDifference === 0
      ? "on_target"
      : expectedDifference > 0
        ? "over_target"
        : "under_target";

  if (durationStatus !== expectedStatus) {
    throw new Error(
      "Visual execution duration status is inconsistent."
    );
  }

  return {
    targetDurationSeconds,
    totalSceneDurationSeconds,
    actualEstimatedDurationMinutes,
    durationDifferenceSeconds,
    durationStatus
  };
}

function validateAsset(
  asset,
  index,
  seenIds,
  productionLanguage
) {
  if (!isObject(asset)) {
    throw new Error(`Invalid visual asset at index ${index}.`);
  }

  const assetId = readText(
    asset.assetId,
    `assets[${index}].assetId`,
    128
  );

  if (seenIds.has(assetId)) {
    throw new Error("Duplicate visual asset ID.");
  }

  seenIds.add(assetId);

  const sceneNumber = readPositiveInteger(
    asset.sceneNumber,
    `assets[${index}].sceneNumber`,
    120
  );

  const shotNumber = readPositiveInteger(
    asset.shotNumber,
    `assets[${index}].shotNumber`,
    12
  );

  if (asset.aspectRatio !== "16:9") {
    throw new Error("Only 16:9 visual assets are supported.");
  }

  if (asset.status !== "draft") {
    throw new Error("Only draft visual assets can be planned.");
  }

  if (asset.requiresHumanReview !== true) {
    throw new Error("Every visual asset must require human review.");
  }

  if (
    !Array.isArray(asset.characterReferences) ||
    asset.characterReferences.length > 30
  ) {
    throw new Error("Invalid visual asset character references.");
  }

  const characterReferences = asset.characterReferences.map(
    (id, referenceIndex) =>
      readText(
        id,
        `assets[${index}].characterReferences[${referenceIndex}]`,
        128
      )
  );

  if (new Set(characterReferences).size !== characterReferences.length) {
    throw new Error("Duplicate character reference in visual asset.");
  }

  const assetLanguage = readText(
    asset.productionLanguage || productionLanguage,
    `assets[${index}].productionLanguage`,
    50
  );

  if (assetLanguage !== productionLanguage) {
    throw new Error(
      "Visual asset production language does not match the execution plan."
    );
  }

  return {
    assetId,
    productionLanguage,
    sceneNumber,
    shotNumber,
    sceneHeading: readText(
      asset.sceneHeading,
      `assets[${index}].sceneHeading`,
      300
    ),
    location: readText(
      asset.location,
      `assets[${index}].location`,
      500
    ),
    timeOfDay: readText(
      asset.timeOfDay,
      `assets[${index}].timeOfDay`,
      100
    ),
    shotType: readText(
      asset.shotType,
      `assets[${index}].shotType`,
      200
    ),
    cameraMovement: readText(
      asset.cameraMovement,
      `assets[${index}].cameraMovement`,
      300
    ),
    prompt: readText(
      asset.prompt,
      `assets[${index}].prompt`,
      6000
    ),
    characterReferences,
    aspectRatio: "16:9",
    intendedUse: readText(
      asset.intendedUse,
      `assets[${index}].intendedUse`,
      128
    ),
    requiresHumanReview: true
  };
}

function createJob(asset, index) {
  return {
    jobId: `visual-job-${String(index + 1).padStart(4, "0")}`,
    assetId: asset.assetId,
    productionLanguage: asset.productionLanguage,
    sceneNumber: asset.sceneNumber,
    shotNumber: asset.shotNumber,
    sceneHeading: asset.sceneHeading,
    location: asset.location,
    timeOfDay: asset.timeOfDay,
    shotType: asset.shotType,
    cameraMovement: asset.cameraMovement,
    characterReferences: [...asset.characterReferences],
    prompt: asset.prompt,
    aspectRatio: asset.aspectRatio,
    outputType: "image",
    provider: null,
    model: null,
    status: "planned",
    requiresHumanReview: true,
    generationEnabled: false
  };
}

function createBatches(jobs) {
  const batches = [];

  for (
    let offset = 0;
    offset < jobs.length;
    offset += MAX_BATCH_SIZE
  ) {
    const batchJobs = jobs.slice(
      offset,
      offset + MAX_BATCH_SIZE
    );

    const batchNumber = batches.length + 1;

    batches.push({
      batchId: `visual-batch-${String(batchNumber).padStart(3, "0")}`,
      sequence: batchNumber,
      status: "planned",
      jobCount: batchJobs.length,
      jobs: batchJobs
    });
  }

  return batches;
}

export function createVisualExecutionPlan({
  visualPack
} = {}) {
  if (!isObject(visualPack)) {
    throw new Error("A visual production pack is required.");
  }

  if (
    visualPack.documentType !== "episode_visual_production_pack" ||
    visualPack.schemaVersion !== "1.0.0" ||
    visualPack.generationMode !== "deterministic_transform"
  ) {
    throw new Error("A valid visual production pack is required.");
  }

  validateProductionSafety(visualPack.productionSafety);

  if (
    !isObject(visualPack.sourceShotPlan) ||
    !Array.isArray(visualPack.assets) ||
    visualPack.assets.length < 1 ||
    visualPack.assets.length > MAX_ASSETS
  ) {
    throw new Error("Invalid visual production pack assets.");
  }

  if (
    visualPack.sourceShotPlan.totalAssets !== visualPack.assets.length
  ) {
    throw new Error("Visual production asset count does not match.");
  }

  const productionLanguage = readText(
    visualPack.language ||
      visualPack.sourceShotPlan.language ||
      "English",
    "productionLanguage",
    50
  );

  const title = readText(
    visualPack.sourceShotPlan.title,
    "sourceShotPlan.title",
    200
  );

  const totalScenes = readPositiveInteger(
    visualPack.sourceShotPlan.totalScenes,
    "sourceShotPlan.totalScenes",
    120
  );

  const durationReport = validateDurationReport(
    visualPack.sourceShotPlan.durationReport
  );

  const seenIds = new Set();

  const assets = visualPack.assets.map(
    (asset, index) =>
      validateAsset(
        asset,
        index,
        seenIds,
        productionLanguage
      )
  );

  for (const asset of assets) {
    if (asset.sceneNumber > totalScenes) {
      throw new Error("A visual asset references an unknown scene.");
    }
  }

  const jobs = assets.map(createJob);
  const batches = createBatches(jobs);

  const plan = {
    documentType: "episode_visual_execution_plan",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_transform",
    language: productionLanguage,

    sourceVisualPack: {
      title,
      language: productionLanguage,
      totalScenes,
      totalAssets: assets.length,
      durationReport
    },

    executionSummary: {
      totalJobs: jobs.length,
      totalBatches: batches.length,
      batchSize: MAX_BATCH_SIZE,
      plannedJobs: jobs.length,
      approvedJobs: 0,
      completedJobs: 0,
      blockedJobs: 0
    },

    executionPolicy: {
      mode: "review_only",
      status: "awaiting_human_review",
      executionEnabled: false,
      generationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true,
      ownerApprovalRequiredForGeneration: true,
      providerSelectionRequired: true,
      modelSelectionRequired: true,
      costEstimateRequiredBeforePaidGeneration: true
    },

    batches,

    createdBy: "visual_director"
  };

  if (JSON.stringify(plan).length > MAX_OUTPUT_LENGTH) {
    throw new Error(
      "Visual execution plan exceeds the maximum allowed output size."
    );
  }

  return plan;
}
