
const REQUIRED_SECTIONS = [
  "hook",
  "setup",
  "inciting_incident",
  "development",
  "climax",
  "resolution"
];

const PROJECT_FIELDS = [
  "id",
  "name",
  "title",
  "description",
  "genre",
  "target_audience",
  "language",
  "status",
  "created_at"
];

const CHARACTER_FIELDS = [
  "id",
  "project_id",
  "name",
  "character_type",
  "description",
  "status",
  "created_at",
  "personality",
  "backstory",
  "appearance",
  "voice_description",
  "language",
  "target_audience"
];

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function hasOnlyAllowedFields(value, allowedFields) {
  if (value === null) return true;
  if (!isObject(value)) return false;

  return Object.keys(value).every(
    key => allowedFields.includes(key)
  );
}

function addError(errors, code, message) {
  errors.push({ code, message });
}

export function validateEpisodeOutline(output) {
  const errors = [];

  if (!isObject(output)) {
    return {
      valid: false,
      errors: [{
        code: "invalid_output",
        message: "Output must be a JSON object."
      }]
    };
  }

  if (output.documentType !== "episode_outline") {
    addError(
      errors,
      "invalid_document_type",
      "Document type must be episode_outline."
    );
  }

  if (output.schemaVersion !== "1.1.0") {
    addError(
      errors,
      "invalid_schema_version",
      "Unsupported episode outline schema version."
    );
  }

  if (
    typeof output.title !== "string" ||
    !output.title.trim() ||
    output.title.length > 200
  ) {
    addError(
      errors,
      "invalid_title",
      "A valid episode title is required."
    );
  }

  if (
    typeof output.topic !== "string" ||
    !output.topic.trim() ||
    output.topic.length > 500
  ) {
    addError(
      errors,
      "invalid_topic",
      "A valid episode topic is required."
    );
  }

  if (
    !Number.isInteger(output.durationMinutes) ||
    output.durationMinutes < 1 ||
    output.durationMinutes > 60
  ) {
    addError(
      errors,
      "invalid_duration",
      "Episode duration must be between 1 and 60 minutes."
    );
  }

  if (
    !Array.isArray(output.storyStructure) ||
    output.storyStructure.length !== REQUIRED_SECTIONS.length
  ) {
    addError(
      errors,
      "invalid_story_structure",
      "Story structure must contain exactly six sections."
    );
  } else {
    const ids = output.storyStructure.map(
      section => isObject(section) ? section.id : null
    );

    for (const requiredId of REQUIRED_SECTIONS) {
      if (!ids.includes(requiredId)) {
        addError(
          errors,
          "missing_story_section",
          `Required story section is missing: ${requiredId}.`
        );
      }
    }

    if (
      new Set(ids).size !== REQUIRED_SECTIONS.length
    ) {
      addError(
        errors,
        "duplicate_story_section",
        "Story section identifiers must be unique."
      );
    }

    let percentageTotal = 0;
    let durationTotal = 0;

    for (const section of output.storyStructure) {
      if (!isObject(section)) {
        addError(
          errors,
          "invalid_story_section",
          "Every story section must be an object."
        );
        continue;
      }

      if (
        typeof section.name !== "string" ||
        !section.name.trim()
      ) {
        addError(
          errors,
          "invalid_section_name",
          "Every story section requires a name."
        );
      }

      if (
        !Number.isFinite(section.percentage) ||
        section.percentage <= 0 ||
        section.percentage > 100
      ) {
        addError(
          errors,
          "invalid_section_percentage",
          "Section percentages must be greater than 0 and at most 100."
        );
      } else {
        percentageTotal += section.percentage;
      }

      if (
        !Number.isFinite(section.targetMinutes) ||
        section.targetMinutes <= 0
      ) {
        addError(
          errors,
          "invalid_section_duration",
          "Every section requires a positive target duration."
        );
      } else {
        durationTotal += section.targetMinutes;
      }
    }

    if (Math.abs(percentageTotal - 100) > 0.001) {
      addError(
        errors,
        "invalid_percentage_total",
        "Story section percentages must total exactly 100."
      );
    }

    if (
      Number.isFinite(output.durationMinutes) &&
      Math.abs(durationTotal - output.durationMinutes) > 0.1
    ) {
      addError(
        errors,
        "invalid_duration_total",
        "Section durations must match the episode duration."
      );
    }
  }

  if (
    output.projectContext !== null &&
    output.projectContext !== undefined &&
    !hasOnlyAllowedFields(
      output.projectContext,
      PROJECT_FIELDS
    )
  ) {
    addError(
      errors,
      "invalid_project_context",
      "Project context contains invalid or unauthorized fields."
    );
  }

  if (
    output.characterContext !== null &&
    output.characterContext !== undefined &&
    !hasOnlyAllowedFields(
      output.characterContext,
      CHARACTER_FIELDS
    )
  ) {
    addError(
      errors,
      "invalid_character_context",
      "Character context contains invalid or unauthorized fields."
    );
  }

  if (
    output.projectContext &&
    output.characterContext &&
    output.characterContext.project_id !== output.projectContext.id
  ) {
    addError(
      errors,
      "context_project_mismatch",
      "Character does not belong to the supplied project."
    );
  }

  if (output.createdBy !== "scriptwriter") {
    addError(
      errors,
      "invalid_creator",
      "Episode outline must be created by Scriptwriter."
    );
  }

  return {
    valid: errors.length === 0,
    errors
  };
}
