
const MAX_CUES = 4800;
const MAX_TEXT_LENGTH = 6000;
const MAX_DURATION_MS = 60 * 60 * 1000;

const MAX_CHARACTERS_PER_LINE = 42;
const MAX_CHARACTERS_PER_SECOND = 20;
const MIN_CUE_DURATION_MS = 1000;
const MAX_CUE_DURATION_MS = 7000;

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
    throw new Error(`Invalid subtitle quality field: ${field}.`);
  }

  return value.trim();
}

function positiveInteger(value, field, maximum) {
  if (
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > maximum
  ) {
    throw new Error(`Invalid subtitle quality field: ${field}.`);
  }

  return value;
}

function addWarning(warnings, cueNumber, code, message) {
  warnings.push({
    severity: "warning",
    cueNumber,
    code,
    message
  });
}

function getMaximumLineLength(text) {
  return text
    .split(/\r?\n/)
    .reduce((maximum, line) => {
      return Math.max(maximum, Array.from(line).length);
    }, 0);
}

function validateExports(exports) {
  if (
    !isObject(exports) ||
    typeof exports.srt !== "string" ||
    !exports.srt.trim() ||
    typeof exports.vtt !== "string" ||
    !exports.vtt.startsWith("WEBVTT")
  ) {
    throw new Error("Valid SRT and WebVTT exports are required.");
  }
}

export function validateSubtitleQuality({
  subtitles
} = {}) {
  if (!isObject(subtitles)) {
    throw new Error("A subtitle document is required.");
  }

  if (
    subtitles.documentType !== "episode_subtitles" ||
    subtitles.schemaVersion !== "1.0.0"
  ) {
    throw new Error("A supported subtitle document is required.");
  }

  const language = requiredText(
    subtitles.language,
    "language",
    50
  );

  const cueCount = positiveInteger(
    subtitles.cueCount,
    "cueCount",
    MAX_CUES
  );

  if (
    !Array.isArray(subtitles.cues) ||
    subtitles.cues.length !== cueCount ||
    subtitles.cues.length > MAX_CUES
  ) {
    throw new Error("Subtitle cue count does not match the document.");
  }

  const totalDurationSeconds = subtitles.totalEstimatedDurationSeconds;

  if (
    typeof totalDurationSeconds !== "number" ||
    !Number.isFinite(totalDurationSeconds) ||
    totalDurationSeconds <= 0 ||
    totalDurationSeconds > MAX_DURATION_MS / 1000
  ) {
    throw new Error("Invalid subtitle document duration.");
  }

  validateExports(subtitles.exports);

  const totalDurationMilliseconds = Math.round(
    totalDurationSeconds * 1000
  );

  const warnings = [];
  let totalCharacters = 0;
  let totalCueDurationMilliseconds = 0;
  let maximumLineLength = 0;
  let maximumReadingSpeed = 0;

  // Tracks the furthest end time among all earlier cues.
  let maximumPreviousEndMilliseconds = 0;

  for (let index = 0; index < subtitles.cues.length; index += 1) {
    const cue = subtitles.cues[index];

    if (!isObject(cue)) {
      throw new Error(`Invalid subtitle cue at index ${index}.`);
    }

    const expectedCueNumber = index + 1;

    if (cue.cueNumber !== expectedCueNumber) {
      throw new Error("Subtitle cue numbers must be sequential.");
    }

    const cueLanguage = requiredText(
      cue.language,
      `cues[${index}].language`,
      50
    );

    if (cueLanguage !== language) {
      throw new Error("Subtitle cue language does not match the document.");
    }

    const cueText = requiredText(
      cue.text,
      `cues[${index}].text`,
      MAX_TEXT_LENGTH
    );

    if (
      !Number.isSafeInteger(cue.startMilliseconds) ||
      !Number.isSafeInteger(cue.endMilliseconds) ||
      cue.startMilliseconds < 0 ||
      cue.endMilliseconds <= cue.startMilliseconds ||
      cue.endMilliseconds > totalDurationMilliseconds
    ) {
      throw new Error(`Invalid timing in subtitle cue ${expectedCueNumber}.`);
    }

    const durationMilliseconds =
      cue.endMilliseconds - cue.startMilliseconds;

    if (
      cue.startMilliseconds <
      maximumPreviousEndMilliseconds
    ) {
      addWarning(
        warnings,
        expectedCueNumber,
        "cue_overlap",
        "This cue overlaps one or more earlier cues."
      );
    }

    if (durationMilliseconds < MIN_CUE_DURATION_MS) {
      addWarning(
        warnings,
        expectedCueNumber,
        "short_duration",
        "This cue may not remain visible long enough."
      );
    }

    if (durationMilliseconds > MAX_CUE_DURATION_MS) {
      addWarning(
        warnings,
        expectedCueNumber,
        "long_duration",
        "This cue remains visible for longer than recommended."
      );
    }

    const lineLength = getMaximumLineLength(cueText);

    maximumLineLength = Math.max(
      maximumLineLength,
      lineLength
    );

    if (lineLength > MAX_CHARACTERS_PER_LINE) {
      addWarning(
        warnings,
        expectedCueNumber,
        "long_line",
        "A subtitle line exceeds the recommended character limit."
      );
    }

    const characterCount = Array.from(cueText).length;

    const readingSpeed =
      characterCount / (durationMilliseconds / 1000);

    maximumReadingSpeed = Math.max(
      maximumReadingSpeed,
      readingSpeed
    );

    if (readingSpeed > MAX_CHARACTERS_PER_SECOND) {
      addWarning(
        warnings,
        expectedCueNumber,
        "high_reading_speed",
        "This cue may be difficult to read at its current speed."
      );
    }

    totalCharacters += characterCount;
    totalCueDurationMilliseconds += durationMilliseconds;

    maximumPreviousEndMilliseconds = Math.max(
      maximumPreviousEndMilliseconds,
      cue.endMilliseconds
    );
  }

  const warningCounts = {};

  for (const warning of warnings) {
    warningCounts[warning.code] =
      (warningCounts[warning.code] || 0) + 1;
  }

  return {
    documentType: "episode_subtitle_quality_report",
    schemaVersion: "1.0.0",
    status: warnings.length === 0 ? "passed" : "review_required",
    source: {
      documentType: subtitles.documentType,
      language,
      cueCount
    },
    metrics: {
      totalCharacters,
      totalCueDurationMilliseconds,
      maximumLineLength,
      maximumReadingSpeed: Number(
        maximumReadingSpeed.toFixed(2)
      ),
      averageCharactersPerCue: Number(
        (totalCharacters / cueCount).toFixed(2)
      )
    },
    thresholds: {
      maximumCharactersPerLine: MAX_CHARACTERS_PER_LINE,
      maximumCharactersPerSecond: MAX_CHARACTERS_PER_SECOND,
      minimumCueDurationMilliseconds: MIN_CUE_DURATION_MS,
      maximumCueDurationMilliseconds: MAX_CUE_DURATION_MS
    },
    warningCount: warnings.length,
    warningCounts,
    warnings,
    review: {
      requiresHumanReview: true,
      audioSynchronizationVerified: false,
      translationVerified: false,
      publishingApproved: false
    },
    createdBy: "subtitle_quality_validator",
    createdAt: new Date().toISOString()
  };
}
