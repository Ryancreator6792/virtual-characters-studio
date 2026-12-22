
const TOP_LEVEL_FIELDS = [
  "documentType",
  "schemaVersion",
  "generationMode",
  "title",
  "topic",
  "genre",
  "targetAudience",
  "language",
  "durationMinutes",
  "logline",
  "creativeDirection",
  "characterRoster",
  "scenes",
  "createdBy",
  "createdAt"
];

const CHARACTER_FIELDS = [
  "id",
  "name",
  "role",
  "description"
];

const SCENE_FIELDS = [
  "sceneNumber",
  "heading",
  "location",
  "timeOfDay",
  "estimatedDurationSeconds",
  "visualDescription",
  "action",
  "dialogue",
  "cameraShots"
];

const DIALOGUE_FIELDS = [
  "character",
  "line",
  "delivery"
];

const CAMERA_FIELDS = [
  "shotType",
  "movement",
  "visualPrompt"
];

const ALLOWED_GENERATION_MODES = [
  "ai_gateway",
  "deterministic_template"
];

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function hasOnlyFields(value, allowedFields) {
  return (
    isObject(value) &&
    Object.keys(value).every(
      key => allowedFields.includes(key)
    )
  );
}

function validText(value, maxLength = 5000) {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= maxLength
  );
}

function addError(errors, code, message) {
  errors.push({ code, message });
}

export function validateEpisodeScreenplay(output) {
  const errors = [];

  if (!isObject(output)) {
    return {
      valid: false,
      errors: [{
        code: "invalid_output",
        message: "Screenplay output must be a JSON object."
      }]
    };
  }

  if (
    !Object.keys(output).every(
      key => TOP_LEVEL_FIELDS.includes(key)
    )
  ) {
    addError(
      errors,
      "unauthorized_top_level_field",
      "Screenplay contains an unsupported top-level field."
    );
  }

  if (output.documentType !== "episode_screenplay") {
    addError(
      errors,
      "invalid_document_type",
      "Document type must be episode_screenplay."
    );
  }

  if (output.schemaVersion !== "1.0.0") {
    addError(
      errors,
      "invalid_schema_version",
      "Unsupported screenplay schema version."
    );
  }

  if (
    !ALLOWED_GENERATION_MODES.includes(
      output.generationMode
    )
  ) {
    addError(
      errors,
      "invalid_generation_mode",
      "Screenplay generation mode must be ai_gateway or deterministic_template."
    );
  }

  for (const field of [
    "title",
    "topic",
    "genre",
    "targetAudience",
    "language",
    "logline"
  ]) {
    if (!validText(output[field], 1000)) {
      addError(
        errors,
        `invalid_${field}`,
        `A valid ${field} is required.`
      );
    }
  }

  if (
    !Number.isInteger(output.durationMinutes) ||
    output.durationMinutes < 1 ||
    output.durationMinutes > 60
  ) {
    addError(
      errors,
      "invalid_duration",
      "Screenplay duration must be between 1 and 60 minutes."
    );
  }

  if (
    !isObject(output.creativeDirection) ||
    !validText(output.creativeDirection.tone, 300) ||
    !validText(output.creativeDirection.style, 500) ||
    !validText(output.creativeDirection.continuityNotes, 3000)
  ) {
    addError(
      errors,
      "invalid_creative_direction",
      "Creative direction requires tone, style and continuity notes."
    );
  }

  if (
    !Array.isArray(output.characterRoster) ||
    output.characterRoster.length < 1 ||
    output.characterRoster.length > 30
  ) {
    addError(
      errors,
      "invalid_character_roster",
      "Screenplay must contain between 1 and 30 characters."
    );
  } else {
    const characterNames = new Set();

    for (const character of output.characterRoster) {
      if (!hasOnlyFields(character, CHARACTER_FIELDS)) {
        addError(
          errors,
          "invalid_character_fields",
          "Character contains unsupported fields."
        );
        continue;
      }

      if (
        !validText(character.name, 150) ||
        !validText(character.role, 100) ||
        !validText(character.description, 1500)
      ) {
        addError(
          errors,
          "invalid_character",
          "Every character requires a name, role and description."
        );
      }

      const normalizedName = typeof character.name === "string"
        ? character.name.trim().toLowerCase()
        : "";

      if (normalizedName && characterNames.has(normalizedName)) {
        addError(
          errors,
          "duplicate_character",
          "Character names must be unique."
        );
      }

      if (normalizedName) {
        characterNames.add(normalizedName);
      }
    }
  }

  if (
    !Array.isArray(output.scenes) ||
    output.scenes.length < 1 ||
    output.scenes.length > 120
  ) {
    addError(
      errors,
      "invalid_scenes",
      "Screenplay must contain between 1 and 120 scenes."
    );
  } else {
    let totalDurationSeconds = 0;

    for (let index = 0; index < output.scenes.length; index += 1) {
      const scene = output.scenes[index];

      if (!hasOnlyFields(scene, SCENE_FIELDS)) {
        addError(
          errors,
          "invalid_scene_fields",
          `Scene ${index + 1} contains unsupported fields.`
        );
        continue;
      }

      if (scene.sceneNumber !== index + 1) {
        addError(
          errors,
          "invalid_scene_number",
          "Scene numbers must be sequential and start at 1."
        );
      }

      for (const field of [
        "heading",
        "location",
        "timeOfDay",
        "visualDescription",
        "action"
      ]) {
        if (!validText(scene[field], 5000)) {
          addError(
            errors,
            `invalid_scene_${field}`,
            `Scene ${index + 1} requires a valid ${field}.`
          );
        }
      }

      if (
        !Number.isInteger(scene.estimatedDurationSeconds) ||
        scene.estimatedDurationSeconds < 1 ||
        scene.estimatedDurationSeconds > 3600
      ) {
        addError(
          errors,
          "invalid_scene_duration",
          `Scene ${index + 1} has an invalid duration.`
        );
      } else {
        totalDurationSeconds += scene.estimatedDurationSeconds;
      }

      if (
        !Array.isArray(scene.dialogue) ||
        scene.dialogue.length > 40
      ) {
        addError(
          errors,
          "invalid_scene_dialogue",
          `Scene ${index + 1} dialogue must be an array of at most 40 lines.`
        );
      } else {
        for (const line of scene.dialogue) {
          if (!hasOnlyFields(line, DIALOGUE_FIELDS)) {
            addError(
              errors,
              "invalid_dialogue_fields",
              `Scene ${index + 1} contains unsupported dialogue fields.`
            );
            continue;
          }

          if (
            !validText(line.character, 150) ||
            !validText(line.line, 3000) ||
            !validText(line.delivery, 300)
          ) {
            addError(
              errors,
              "invalid_dialogue",
              `Scene ${index + 1} contains an invalid dialogue line.`
            );
          }
        }
      }

      if (
        !Array.isArray(scene.cameraShots) ||
        scene.cameraShots.length < 1 ||
        scene.cameraShots.length > 12
      ) {
        addError(
          errors,
          "invalid_camera_shots",
          `Scene ${index + 1} must contain between 1 and 12 camera shots.`
        );
      } else {
        for (const shot of scene.cameraShots) {
          if (!hasOnlyFields(shot, CAMERA_FIELDS)) {
            addError(
              errors,
              "invalid_camera_fields",
              `Scene ${index + 1} contains unsupported camera fields.`
            );
            continue;
          }

          if (
            !validText(shot.shotType, 100) ||
            !validText(shot.movement, 150) ||
            !validText(shot.visualPrompt, 2000)
          ) {
            addError(
              errors,
              "invalid_camera_shot",
              `Scene ${index + 1} contains an invalid camera shot.`
            );
          }
        }
      }
    }

    if (
      Number.isInteger(output.durationMinutes) &&
      output.durationMinutes >= 1 &&
      output.durationMinutes <= 60
    ) {
      const expectedSeconds = output.durationMinutes * 60;
      const allowedDifference = expectedSeconds * 0.15;

      if (
        Math.abs(totalDurationSeconds - expectedSeconds) >
        allowedDifference
      ) {
        addError(
          errors,
          "screenplay_duration_mismatch",
          "Total scene duration must be within 15 percent of the target episode duration."
        );
      }
    }
  }

  if (output.createdBy !== "scriptwriter") {
    addError(
      errors,
      "invalid_creator",
      "Screenplay must be created by Scriptwriter."
    );
  }

  if (!validText(output.createdAt, 100)) {
    addError(
      errors,
      "invalid_created_at",
      "A valid creation timestamp is required."
    );
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
