
import {
  validateEpisodeScreenplay
} from "./scriptwriter-screenplay-validator.js";

const MAX_OUTPUT_LENGTH = 48000;

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function requiredText(value, fieldName, maxLength = 5000) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength
  ) {
    throw new Error(`Invalid screenplay field: ${fieldName}.`);
  }

  return value.trim();
}

function buildCharacterContinuity(characterRoster) {
  if (!Array.isArray(characterRoster)) {
    throw new Error("A valid character roster is required.");
  }

  return characterRoster.map(character => ({
    id: requiredText(character.id, "character.id", 128),
    name: requiredText(character.name, "character.name", 200),
    role: requiredText(character.role, "character.role", 100),
    description: requiredText(
      character.description,
      "character.description",
      1500
    )
  }));
}

function buildScenePlan(scene, characterRoster) {
  if (!isObject(scene)) {
    throw new Error("Invalid screenplay scene.");
  }

  if (
    !Array.isArray(scene.cameraShots) ||
    scene.cameraShots.length < 1 ||
    scene.cameraShots.length > 12
  ) {
    throw new Error("Invalid camera shot list.");
  }

  const shots = scene.cameraShots.map((camera, index) => {
    if (!isObject(camera)) {
      throw new Error("Invalid camera shot.");
    }

    return {
      shotNumber: index + 1,
      shotType: requiredText(
        camera.shotType,
        "camera.shotType",
        200
      ),
      movement: requiredText(
        camera.movement,
        "camera.movement",
        300
      ),
      visualPrompt: requiredText(
        camera.visualPrompt,
        "camera.visualPrompt",
        5000
      ),
      characterReferences: characterRoster.map(
        character => character.id
      )
    };
  });

  return {
    sceneNumber: scene.sceneNumber,
    heading: requiredText(scene.heading, "scene.heading", 300),
    location: requiredText(scene.location, "scene.location", 500),
    timeOfDay: requiredText(scene.timeOfDay, "scene.timeOfDay", 100),
    estimatedDurationSeconds: scene.estimatedDurationSeconds,
    visualDescription: requiredText(
      scene.visualDescription,
      "scene.visualDescription",
      5000
    ),
    action: requiredText(
      scene.action,
      "scene.action",
      5000
    ),
    shots
  };
}

export function createEpisodeShotPlan({
  screenplay
} = {}) {
  if (!isObject(screenplay)) {
    throw new Error("A screenplay object is required.");
  }

  const validation = validateEpisodeScreenplay(screenplay);

  if (!validation.valid) {
    throw new Error(
      "Shot plan generation requires a valid episode screenplay."
    );
  }

  const productionLanguage = requiredText(
    screenplay.language,
    "screenplay.language",
    50
  );

  const characterRoster = buildCharacterContinuity(
    screenplay.characterRoster
  );

  const scenes = screenplay.scenes.map(scene =>
    buildScenePlan(scene, characterRoster)
  );

  const totalShots = scenes.reduce(
    (total, scene) => total + scene.shots.length,
    0
  );

  const totalSceneDurationSeconds = scenes.reduce(
    (total, scene) => total + scene.estimatedDurationSeconds,
    0
  );

  const targetDurationSeconds = screenplay.durationMinutes * 60;

  const durationDifferenceSeconds =
    totalSceneDurationSeconds - targetDurationSeconds;

  const shotPlan = {
    documentType: "episode_shot_plan",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_transform",

    language: productionLanguage,

    sourceScreenplay: {
      title: screenplay.title,
      topic: screenplay.topic,
      genre: screenplay.genre,
      targetAudience: screenplay.targetAudience,
      language: productionLanguage,
      durationMinutes: screenplay.durationMinutes,
      logline: screenplay.logline
    },

    characterContinuity: characterRoster,

    productionSummary: {
      totalScenes: scenes.length,
      totalShots,
      estimatedDurationMinutes: screenplay.durationMinutes,
      targetDurationSeconds,
      totalSceneDurationSeconds,
      actualEstimatedDurationMinutes:
        totalSceneDurationSeconds / 60,
      durationDifferenceSeconds
    },

    scenes,

    productionSafety: {
      mediaGenerationEnabled: false,
      externalAiCallsEnabled: false,
      requiresHumanReview: true,
      publishingEnabled: false
    },

    createdBy: "production_manager",
    createdAt: new Date().toISOString()
  };

  const serialized = JSON.stringify(shotPlan);

  if (serialized.length > MAX_OUTPUT_LENGTH) {
    throw new Error(
      "Shot plan exceeds the maximum allowed output size."
    );
  }

  return shotPlan;
}
