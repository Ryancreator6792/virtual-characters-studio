
const MAX_CUES = 4800;
const MAX_OUTPUT_LENGTH = 2000000;

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function requiredText(value, field, maxLength = 5000) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength
  ) {
    throw new Error(`Invalid subtitle source field: ${field}.`);
  }

  return value.trim();
}

function formatTimestamp(totalMilliseconds, separator) {
  const milliseconds = Math.max(
    0,
    Math.floor(totalMilliseconds)
  );

  const hours = Math.floor(milliseconds / 3600000);
  const minutes = Math.floor(
    (milliseconds % 3600000) / 60000
  );
  const seconds = Math.floor(
    (milliseconds % 60000) / 1000
  );
  const remainder = milliseconds % 1000;

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0")
  ].join(":") +
    separator +
    String(remainder).padStart(3, "0");
}

function estimateDialogueWeight(line) {
  const normalized = requiredText(
    line,
    "dialogue.line",
    3000
  );

  const words = normalized
    .split(/\s+/)
    .filter(Boolean).length;

  const characters = Array.from(normalized).length;

  return Math.max(
    1,
    words,
    Math.ceil(characters / 8)
  );
}

function distributeCueDurations(dialogue, sceneDurationSeconds) {
  if (!dialogue.length) {
    return [];
  }

  const availableSeconds = sceneDurationSeconds * 0.8;
  const minimumCueSeconds = Math.min(
    1.2,
    availableSeconds / dialogue.length
  );

  const weights = dialogue.map(item =>
    estimateDialogueWeight(item.line)
  );

  const totalWeight = weights.reduce(
    (sum, weight) => sum + weight,
    0
  );

  const minimumTotal = minimumCueSeconds * dialogue.length;

  if (minimumTotal >= availableSeconds) {
    return dialogue.map(() => availableSeconds / dialogue.length);
  }

  const remainingSeconds = availableSeconds - minimumTotal;

  return weights.map(weight =>
    minimumCueSeconds +
    remainingSeconds * weight / totalWeight
  );
}

function createSceneCues({
  scene,
  language,
  episodeOffsetSeconds
}) {
  if (!isObject(scene)) {
    throw new Error("Invalid screenplay scene.");
  }

  const duration = scene.estimatedDurationSeconds;

  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 3600
  ) {
    throw new Error("Invalid scene duration for subtitles.");
  }

  if (
    !Array.isArray(scene.dialogue) ||
    scene.dialogue.length > 40
  ) {
    throw new Error("Invalid scene dialogue list.");
  }

  const dialogue = scene.dialogue.map(item => {
    if (!isObject(item)) {
      throw new Error("Invalid dialogue entry.");
    }

    return {
      character: requiredText(
        item.character,
        "dialogue.character",
        150
      ),
      line: requiredText(
        item.line,
        "dialogue.line",
        3000
      ),
      delivery: requiredText(
        item.delivery,
        "dialogue.delivery",
        300
      )
    };
  });

  const durations = distributeCueDurations(
    dialogue,
    duration
  );

  let cursorSeconds = 0;

  return dialogue.map((item, index) => {
    const cueDuration = durations[index];

    const startSeconds =
      episodeOffsetSeconds + cursorSeconds;

    const endSeconds =
      startSeconds + cueDuration;

    cursorSeconds += cueDuration;

    return {
      cueNumber: null,
      sceneNumber: scene.sceneNumber,
      character: item.character,
      text: item.line,
      delivery: item.delivery,
      language,
      startMilliseconds: Math.round(
        startSeconds * 1000
      ),
      endMilliseconds: Math.round(
        endSeconds * 1000
      ),
      timingMode: "estimated"
    };
  });
}

function renderSrt(cues) {
  return cues.map((cue, index) => [
    String(index + 1),
    `${formatTimestamp(cue.startMilliseconds, ",")} --> ${formatTimestamp(cue.endMilliseconds, ",")}`,
    cue.text
  ].join("\n")).join("\n\n");
}

function escapeVttText(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderVtt(cues) {
  const sections = cues.map(cue => [
    `${formatTimestamp(cue.startMilliseconds, ".")} --> ${formatTimestamp(cue.endMilliseconds, ".")}`,
    escapeVttText(cue.text)
  ].join("\n"));

  return [
    "WEBVTT",
    "",
    ...sections
  ].join("\n");
}

export function createEpisodeSubtitles({
  screenplay,
  targetLanguage
} = {}) {
  if (!isObject(screenplay)) {
    throw new Error("A screenplay object is required.");
  }

  if (
    screenplay.documentType !== "episode_screenplay" ||
    screenplay.schemaVersion !== "1.0.0"
  ) {
    throw new Error("A supported episode screenplay is required.");
  }

  const language = requiredText(
    screenplay.language,
    "screenplay.language",
    50
  );

  if (
    targetLanguage !== undefined &&
    targetLanguage !== null &&
    requiredText(
      targetLanguage,
      "targetLanguage",
      50
    ) !== language
  ) {
    throw new Error(
      "Subtitle translation is not available in this generator. The requested language must match the screenplay language."
    );
  }

  if (
    !Number.isInteger(screenplay.durationMinutes) ||
    screenplay.durationMinutes < 1 ||
    screenplay.durationMinutes > 60
  ) {
    throw new Error("Invalid screenplay duration.");
  }

  if (
    !Array.isArray(screenplay.scenes) ||
    screenplay.scenes.length < 1 ||
    screenplay.scenes.length > 120
  ) {
    throw new Error("A valid screenplay scene list is required.");
  }

  let episodeOffsetSeconds = 0;
  let cues = [];

  for (let index = 0; index < screenplay.scenes.length; index += 1) {
    const scene = screenplay.scenes[index];

    if (
      !isObject(scene) ||
      scene.sceneNumber !== index + 1
    ) {
      throw new Error(
        "Screenplay scenes must have sequential scene numbers."
      );
    }

    const sceneCues = createSceneCues({
      scene,
      language,
      episodeOffsetSeconds
    });

    cues = cues.concat(sceneCues);

    episodeOffsetSeconds += scene.estimatedDurationSeconds;

    if (cues.length > MAX_CUES) {
      throw new Error("Subtitle cue limit exceeded.");
    }
  }

  const expectedDurationSeconds =
    screenplay.durationMinutes * 60;

  const allowedDurationDifference =
    expectedDurationSeconds * 0.15;

  if (
    Math.abs(
      episodeOffsetSeconds - expectedDurationSeconds
    ) > allowedDurationDifference
  ) {
    throw new Error(
      "Total scene duration must be within 15 percent of the screenplay duration."
    );
  }

  if (cues.length === 0) {
    throw new Error(
      "At least one dialogue line is required to generate episode subtitles."
    );
  }

  cues = cues.map((cue, index) => ({
    ...cue,
    cueNumber: index + 1
  }));

  const subtitleDocument = {
    documentType: "episode_subtitles",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_estimation",
    sourceScreenplay: {
      title: requiredText(
        screenplay.title,
        "screenplay.title",
        1000
      ),
      language,
      durationMinutes: screenplay.durationMinutes
    },
    language,
    timingAccuracy: "estimated_not_audio_synced",
    translationStatus: "not_translated",
    cueCount: cues.length,
    totalEstimatedDurationSeconds: episodeOffsetSeconds,
    cues,
    exports: {
      srt: renderSrt(cues),
      vtt: renderVtt(cues)
    },
    productionSafety: {
      audioGenerationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true
    },
    createdBy: "subtitle_generator",
    createdAt: new Date().toISOString()
  };

  if (
    JSON.stringify(subtitleDocument).length >
    MAX_OUTPUT_LENGTH
  ) {
    throw new Error("Subtitle document exceeds the output size limit.");
  }

  return subtitleDocument;
}
