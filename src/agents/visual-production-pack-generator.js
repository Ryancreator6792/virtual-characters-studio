
const MAX_OUTPUT_LENGTH = 48000;
const MAX_SCENES = 120;
const MAX_SHOTS_PER_SCENE = 12;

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
    throw new Error(`Invalid visual production field: ${field}.`);
  }

  return value.trim();
}

function readTextList(value, field, maxItems = 30) {
  if (!Array.isArray(value) || value.length > maxItems) {
    throw new Error(`Invalid visual production field: ${field}.`);
  }

  return value.map((item, index) =>
    readText(item, `${field}[${index}]`, 128)
  );
}

function buildCharacterMap(characterContinuity) {
  if (
    !Array.isArray(characterContinuity) ||
    characterContinuity.length < 1 ||
    characterContinuity.length > 30
  ) {
    throw new Error("A valid character continuity list is required.");
  }

  const map = new Map();

  for (const character of characterContinuity) {
    if (!isObject(character)) {
      throw new Error("Invalid character continuity entry.");
    }

    const id = readText(character.id, "character.id", 128);

    if (map.has(id)) {
      throw new Error("Duplicate character continuity ID.");
    }

    map.set(id, {
      id,
      name: readText(character.name, "character.name", 200),
      role: readText(character.role, "character.role", 100),
      description: readText(
        character.description,
        "character.description",
        1500
      )
    });
  }

  return map;
}

function buildDurationReport(shotPlan) {
  const summary = shotPlan.productionSummary;

  if (summary === undefined || summary === null) {
    return null;
  }

  if (!isObject(summary)) {
    throw new Error("Invalid shot plan duration report.");
  }

  const {
    targetDurationSeconds,
    totalSceneDurationSeconds,
    actualEstimatedDurationMinutes,
    durationDifferenceSeconds
  } = summary;

  if (
    !Number.isFinite(targetDurationSeconds) ||
    targetDurationSeconds <= 0 ||
    !Number.isFinite(totalSceneDurationSeconds) ||
    totalSceneDurationSeconds <= 0 ||
    !Number.isFinite(actualEstimatedDurationMinutes) ||
    actualEstimatedDurationMinutes <= 0 ||
    !Number.isFinite(durationDifferenceSeconds)
  ) {
    throw new Error("Invalid shot plan duration report.");
  }

  const sceneDurationTotal = shotPlan.scenes.reduce(
    (total, scene) => {
      if (
        !Number.isFinite(scene.estimatedDurationSeconds) ||
        scene.estimatedDurationSeconds <= 0
      ) {
        throw new Error("Invalid scene duration in shot plan.");
      }

      return total + scene.estimatedDurationSeconds;
    },
    0
  );

  if (
    sceneDurationTotal !== totalSceneDurationSeconds ||
    durationDifferenceSeconds !==
      totalSceneDurationSeconds - targetDurationSeconds ||
    Math.abs(
      actualEstimatedDurationMinutes -
      totalSceneDurationSeconds / 60
    ) > 0.000001
  ) {
    throw new Error("Shot plan duration report is inconsistent.");
  }

  return {
    targetDurationSeconds,
    totalSceneDurationSeconds,
    actualEstimatedDurationMinutes,
    durationDifferenceSeconds,
    durationStatus:
      durationDifferenceSeconds === 0
        ? "on_target"
        : durationDifferenceSeconds > 0
          ? "over_target"
          : "under_target"
  };
}

function buildAsset({
  scene,
  shot,
  sceneIndex,
  shotIndex,
  characterMap,
  productionLanguage
}) {
  if (!isObject(scene) || !isObject(shot)) {
    throw new Error("Invalid scene or shot data.");
  }

  const characterReferences = readTextList(
    shot.characterReferences,
    "shot.characterReferences"
  );

  const characters = characterReferences.map(id => {
    const character = characterMap.get(id);

    if (!character) {
      throw new Error("A shot references an unknown character.");
    }

    return character;
  });

  const sceneNumber = scene.sceneNumber;

  if (
    !Number.isInteger(sceneNumber) ||
    sceneNumber < 1 ||
    sceneNumber > MAX_SCENES
  ) {
    throw new Error("Invalid scene number.");
  }

  const shotNumber = shot.shotNumber;

  if (
    !Number.isInteger(shotNumber) ||
    shotNumber < 1 ||
    shotNumber > MAX_SHOTS_PER_SCENE
  ) {
    throw new Error("Invalid shot number.");
  }

  const heading = readText(scene.heading, "scene.heading", 300);
  const location = readText(scene.location, "scene.location", 500);
  const timeOfDay = readText(scene.timeOfDay, "scene.timeOfDay", 100);
  const shotType = readText(shot.shotType, "shot.shotType", 200);
  const movement = readText(shot.movement, "shot.movement", 300);
  const visualPrompt = readText(
    shot.visualPrompt,
    "shot.visualPrompt",
    5000
  );

  const characterDirection = characters.length
    ? characters.map(character =>
        `${character.name} (${character.role}): ${character.description}`
      ).join("\n")
    : "No named character is required in this shot.";

  const prompt = [
    "Create one cinematic 16:9 visual frame.",
    `Production language: ${productionLanguage}.`,
    `Scene: ${heading}.`,
    `Location: ${location}.`,
    `Time of day: ${timeOfDay}.`,
    `Shot type: ${shotType}.`,
    `Camera movement reference: ${movement}.`,
    `Visual direction: ${visualPrompt}`,
    `Character continuity: ${characterDirection}`,
    `If visible text is essential inside the image, it must use ${productionLanguage}.`,
    "Avoid unnecessary text, captions, subtitles, logos, and watermarks.",
    "Preserve consistent character identity, appearance, wardrobe, and scene continuity.",
    "Do not add unlisted main characters or change established character designs."
  ].join("\n");

  return {
    assetId: `scene-${sceneIndex + 1}-shot-${shotIndex + 1}`,
    sceneNumber,
    shotNumber,
    productionLanguage,
    sceneHeading: heading,
    location,
    timeOfDay,
    shotType,
    cameraMovement: movement,
    characterReferences,
    prompt,
    aspectRatio: "16:9",
    intendedUse: "cinematic_episode_frame",
    status: "draft",
    requiresHumanReview: true
  };
}

export function createVisualProductionPack({
  shotPlan
} = {}) {
  if (!isObject(shotPlan)) {
    throw new Error("A shot plan object is required.");
  }

  if (
    shotPlan.documentType !== "episode_shot_plan" ||
    shotPlan.schemaVersion !== "1.0.0" ||
    !Array.isArray(shotPlan.scenes) ||
    shotPlan.scenes.length < 1 ||
    shotPlan.scenes.length > MAX_SCENES
  ) {
    throw new Error("A valid episode shot plan is required.");
  }

  const productionLanguage = readText(
    shotPlan.language || shotPlan.sourceScreenplay?.language || "English",
    "productionLanguage",
    50
  );

  const characterMap = buildCharacterMap(
    shotPlan.characterContinuity
  );

  const durationReport = buildDurationReport(shotPlan);
  const assets = [];

  shotPlan.scenes.forEach((scene, sceneIndex) => {
    if (
      !isObject(scene) ||
      !Array.isArray(scene.shots) ||
      scene.shots.length < 1 ||
      scene.shots.length > MAX_SHOTS_PER_SCENE
    ) {
      throw new Error("Invalid shot list in episode plan.");
    }

    scene.shots.forEach((shot, shotIndex) => {
      assets.push(
        buildAsset({
          scene,
          shot,
          sceneIndex,
          shotIndex,
          characterMap,
          productionLanguage
        })
      );
    });
  });

  const pack = {
    documentType: "episode_visual_production_pack",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_transform",
    language: productionLanguage,

    sourceShotPlan: {
      title: readText(
        shotPlan.sourceScreenplay?.title,
        "sourceScreenplay.title",
        200
      ),
      topic: readText(
        shotPlan.sourceScreenplay?.topic,
        "sourceScreenplay.topic",
        500
      ),
      language: productionLanguage,
      totalScenes: shotPlan.scenes.length,
      totalAssets: assets.length,
      durationReport
    },

    characterContinuity: [...characterMap.values()],
    assets,

    productionSafety: {
      mediaGenerationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      ownerApprovalRequiredForPaidGeneration: true,
      requiresHumanReview: true,
      publishingEnabled: false
    },

    createdBy: "visual_director",
    createdAt: new Date().toISOString()
  };

  if (JSON.stringify(pack).length > MAX_OUTPUT_LENGTH) {
    throw new Error(
      "Visual production pack exceeds the maximum allowed output size."
    );
  }

  return pack;
}
