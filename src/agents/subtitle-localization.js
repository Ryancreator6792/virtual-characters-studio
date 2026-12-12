
const SUPPORTED_LANGUAGES = Object.freeze([
  "English",
  "Spanish",
  "Portuguese (Brazil)",
  "German",
  "French",
  "Russian",
  "Persian",
  "Arabic",
  "Turkish (Istanbul)",
  "Simplified Chinese"
]);

const MAX_CUES = 4800;
const MAX_TEXT_LENGTH = 6000;
const MAX_OUTPUT_LENGTH = 2000000;
const MAX_SCENES = 120;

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
    throw new Error(
      `Invalid subtitle localization field: ${field}.`
    );
  }

  return value.trim();
}

function formatTimestamp(milliseconds, separator) {
  const value = Math.max(0, Math.floor(milliseconds));

  const hours = Math.floor(value / 3600000);
  const minutes = Math.floor((value % 3600000) / 60000);
  const seconds = Math.floor((value % 60000) / 1000);
  const remainder = value % 1000;

  return [
    String(hours).padStart(2, "0"),
    String(minutes).padStart(2, "0"),
    String(seconds).padStart(2, "0")
  ].join(":") +
    separator +
    String(remainder).padStart(3, "0");
}

function escapeVttText(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderSrt(cues) {
  return cues.map((cue, index) => [
    String(index + 1),
    `${formatTimestamp(cue.startMilliseconds, ",")} --> ${formatTimestamp(cue.endMilliseconds, ",")}`,
    cue.text
  ].join("\n")).join("\n\n");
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

function validateSourceSubtitles(subtitles) {
  if (!isObject(subtitles)) {
    throw new Error("A source subtitle document is required.");
  }

  if (
    subtitles.documentType !== "episode_subtitles" ||
    subtitles.schemaVersion !== "1.0.0"
  ) {
    throw new Error("A supported source subtitle document is required.");
  }

  if (
    !Array.isArray(subtitles.cues) ||
    subtitles.cues.length < 1 ||
    subtitles.cues.length > MAX_CUES ||
    subtitles.cues.length !== subtitles.cueCount
  ) {
    throw new Error("Invalid source subtitle cue list.");
  }

  const sourceLanguage = requiredText(
    subtitles.language,
    "source language",
    50
  );

  if (!isObject(subtitles.sourceScreenplay)) {
    throw new Error("Source screenplay metadata is required.");
  }

  if (
    subtitles.sourceScreenplay.language !== sourceLanguage ||
    !Number.isInteger(subtitles.sourceScreenplay.durationMinutes) ||
    subtitles.sourceScreenplay.durationMinutes < 1 ||
    subtitles.sourceScreenplay.durationMinutes > 60
  ) {
    throw new Error("Invalid source screenplay metadata.");
  }

  const totalDuration = subtitles.totalEstimatedDurationSeconds;

  if (
    typeof totalDuration !== "number" ||
    !Number.isFinite(totalDuration) ||
    totalDuration <= 0 ||
    totalDuration > 3600
  ) {
    throw new Error("Invalid source subtitle duration.");
  }

  const totalDurationMilliseconds = Math.round(
    totalDuration * 1000
  );

  for (let index = 0; index < subtitles.cues.length; index += 1) {
    const cue = subtitles.cues[index];

    if (
      !isObject(cue) ||
      cue.cueNumber !== index + 1 ||
      cue.language !== sourceLanguage ||
      typeof cue.text !== "string" ||
      !cue.text.trim() ||
      cue.text.length > MAX_TEXT_LENGTH ||
      typeof cue.character !== "string" ||
      !cue.character.trim() ||
      typeof cue.delivery !== "string" ||
      !cue.delivery.trim() ||
      !Number.isSafeInteger(cue.sceneNumber) ||
      cue.sceneNumber < 1 ||
      cue.sceneNumber > MAX_SCENES ||
      !Number.isSafeInteger(cue.startMilliseconds) ||
      !Number.isSafeInteger(cue.endMilliseconds) ||
      cue.startMilliseconds < 0 ||
      cue.endMilliseconds <= cue.startMilliseconds ||
      cue.endMilliseconds > totalDurationMilliseconds
    ) {
      throw new Error(
        `Invalid source subtitle cue ${index + 1}.`
      );
    }
  }
}

function validateTranslatedCues(translatedCues, sourceCues) {
  if (
    !Array.isArray(translatedCues) ||
    translatedCues.length !== sourceCues.length
  ) {
    throw new Error(
      "Translated cue count must exactly match the source cue count."
    );
  }

  const translationsByNumber = new Map();

  for (const item of translatedCues) {
    if (!isObject(item)) {
      throw new Error("Invalid translated subtitle cue.");
    }

    if (
      !Number.isSafeInteger(item.cueNumber) ||
      item.cueNumber < 1 ||
      item.cueNumber > sourceCues.length
    ) {
      throw new Error("Invalid translated cue number.");
    }

    if (translationsByNumber.has(item.cueNumber)) {
      throw new Error(
        `Duplicate translated cue number: ${item.cueNumber}.`
      );
    }

    translationsByNumber.set(
      item.cueNumber,
      requiredText(
        item.text,
        `translatedCues[${item.cueNumber}].text`,
        MAX_TEXT_LENGTH
      )
    );
  }

  for (let index = 0; index < sourceCues.length; index += 1) {
    if (!translationsByNumber.has(index + 1)) {
      throw new Error(
        `Missing translation for cue ${index + 1}.`
      );
    }
  }

  return translationsByNumber;
}

export function createLocalizedSubtitleDocument({
  subtitles,
  targetLanguage,
  translatedCues
} = {}) {
  validateSourceSubtitles(subtitles);

  const sourceLanguage = subtitles.language;

  const target = requiredText(
    targetLanguage,
    "targetLanguage",
    50
  );

  if (!SUPPORTED_LANGUAGES.includes(target)) {
    throw new Error("Unsupported subtitle target language.");
  }

  if (target === sourceLanguage) {
    throw new Error(
      "Target language must differ from the source language."
    );
  }

  const translationsByNumber = validateTranslatedCues(
    translatedCues,
    subtitles.cues
  );

  const cues = subtitles.cues.map(sourceCue => ({
    ...sourceCue,
    text: translationsByNumber.get(sourceCue.cueNumber),
    language: target,
    translationStatus: "pending_review"
  }));

  const localizedDocument = {
    ...subtitles,
    language: target,
    translationStatus: "translated_pending_review",
    translatedFrom: sourceLanguage,
    translatedTo: target,
    translationMetadata: {
      method: "externally_supplied_translation",
      sourceCueCount: subtitles.cueCount,
      translatedCueCount: cues.length,
      cueOrderPreserved: true,
      timingPreserved: true,
      translationVerified: false,
      requiresHumanReview: true
    },
    cues,
    exports: {
      srt: renderSrt(cues),
      vtt: renderVtt(cues)
    },
    productionSafety: {
      ...subtitles.productionSafety,
      audioGenerationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true
    },
    createdBy: "subtitle_localization",
    createdAt: new Date().toISOString()
  };

  if (
    JSON.stringify(localizedDocument).length >
    MAX_OUTPUT_LENGTH
  ) {
    throw new Error(
      "Localized subtitle document exceeds the output size limit."
    );
  }

  return localizedDocument;
}

export function getSupportedSubtitleLanguages() {
  return [...SUPPORTED_LANGUAGES];
}
