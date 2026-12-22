
import assert from "node:assert/strict";

import {
  validateSubtitleQuality
} from "../src/agents/subtitle-quality-validator.js";

function formatTimestamp(milliseconds, separator) {
  const value = Math.floor(milliseconds);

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

function renderExports(cues) {
  const srt = cues.map((cue, index) => [
    String(index + 1),
    `${formatTimestamp(cue.startMilliseconds, ",")} --> ${formatTimestamp(cue.endMilliseconds, ",")}`,
    cue.text
  ].join("\n")).join("\n\n");

  const vttSections = cues.map(cue => [
    `${formatTimestamp(cue.startMilliseconds, ".")} --> ${formatTimestamp(cue.endMilliseconds, ".")}`,
    escapeVttText(cue.text)
  ].join("\n"));

  const vtt = [
    "WEBVTT",
    "",
    ...vttSections
  ].join("\n");

  return { srt, vtt };
}

function refreshExports(subtitles) {
  subtitles.exports = renderExports(subtitles.cues);
}

function createSubtitles(overrides = {}) {
  const cues = [
    {
      cueNumber: 1,
      sceneNumber: 1,
      character: "Alex",
      text: "We need to leave now.",
      delivery: "urgent",
      language: "English",
      startMilliseconds: 0,
      endMilliseconds: 2000,
      timingMode: "estimated"
    },
    {
      cueNumber: 2,
      sceneNumber: 1,
      character: "Maya",
      text: "I am ready.",
      delivery: "calm",
      language: "English",
      startMilliseconds: 2500,
      endMilliseconds: 4500,
      timingMode: "estimated"
    }
  ];

  return {
    documentType: "episode_subtitles",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_estimation",
    language: "English",
    timingAccuracy: "estimated_not_audio_synced",
    translationStatus: "not_translated",
    cueCount: cues.length,
    totalEstimatedDurationSeconds: 10,
    cues,
    exports: renderExports(cues),
    productionSafety: {
      audioGenerationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true
    },
    ...overrides
  };
}

function test(name, callback) {
  try {
    callback();
    console.log(`PASS: ${name}`);
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

test("valid subtitle document passes quality validation", () => {
  const report = validateSubtitleQuality({
    subtitles: createSubtitles()
  });

  assert.equal(report.documentType, "episode_subtitle_quality_report");
  assert.equal(report.status, "passed");
  assert.equal(report.warningCount, 0);
  assert.equal(report.source.cueCount, 2);
  assert.equal(report.review.requiresHumanReview, true);
  assert.equal(report.review.publishingApproved, false);
});

test("quality metrics are calculated correctly", () => {
  const report = validateSubtitleQuality({
    subtitles: createSubtitles()
  });

  assert.equal(report.metrics.totalCharacters, 32);
  assert.equal(report.metrics.maximumLineLength, 21);
  assert.equal(report.metrics.maximumReadingSpeed, 10.5);
  assert.equal(report.metrics.averageCharactersPerCue, 16);
});

test("overlapping cues produce a warning", () => {
  const subtitles = createSubtitles();

  subtitles.cues[1].startMilliseconds = 1500;
  refreshExports(subtitles);

  const report = validateSubtitleQuality({
    subtitles
  });

  assert.equal(report.status, "review_required");
  assert.ok(
    report.warnings.some(
      warning => warning.code === "cue_overlap"
    )
  );
});

test("nested overlap with an earlier long cue is detected", () => {
  const subtitles = createSubtitles({
    cueCount: 3,
    cues: [
      {
        cueNumber: 1,
        sceneNumber: 1,
        character: "Alex",
        text: "The first subtitle remains visible.",
        delivery: "calm",
        language: "English",
        startMilliseconds: 0,
        endMilliseconds: 5000,
        timingMode: "estimated"
      },
      {
        cueNumber: 2,
        sceneNumber: 1,
        character: "Maya",
        text: "A short subtitle.",
        delivery: "calm",
        language: "English",
        startMilliseconds: 1000,
        endMilliseconds: 1500,
        timingMode: "estimated"
      },
      {
        cueNumber: 3,
        sceneNumber: 1,
        character: "Alex",
        text: "This overlaps the first subtitle.",
        delivery: "urgent",
        language: "English",
        startMilliseconds: 2000,
        endMilliseconds: 3000,
        timingMode: "estimated"
      }
    ]
  });

  refreshExports(subtitles);

  const report = validateSubtitleQuality({
    subtitles
  });

  const overlapWarnings = report.warnings.filter(
    warning => warning.code === "cue_overlap"
  );

  assert.equal(overlapWarnings.length, 2);
  assert.deepEqual(
    overlapWarnings.map(warning => warning.cueNumber),
    [2, 3]
  );
});

test("long subtitle lines produce a warning", () => {
  const subtitles = createSubtitles();

  subtitles.cues[0].text = "A".repeat(50);
  refreshExports(subtitles);

  const report = validateSubtitleQuality({
    subtitles
  });

  assert.ok(
    report.warnings.some(
      warning => warning.code === "long_line"
    )
  );
});

test("high reading speed produces a warning", () => {
  const subtitles = createSubtitles();

  subtitles.cues[0].text = "A".repeat(100);
  refreshExports(subtitles);

  const report = validateSubtitleQuality({
    subtitles
  });

  assert.ok(
    report.warnings.some(
      warning => warning.code === "high_reading_speed"
    )
  );
});

test("short cue duration produces a warning", () => {
  const subtitles = createSubtitles();

  subtitles.cues[0].endMilliseconds = 500;
  refreshExports(subtitles);

  const report = validateSubtitleQuality({
    subtitles
  });

  assert.ok(
    report.warnings.some(
      warning => warning.code === "short_duration"
    )
  );
});

test("long cue duration produces a warning", () => {
  const subtitles = createSubtitles();

  subtitles.cues[0].endMilliseconds = 8000;
  refreshExports(subtitles);

  const report = validateSubtitleQuality({
    subtitles
  });

  assert.ok(
    report.warnings.some(
      warning => warning.code === "long_duration"
    )
  );
});

test("mismatched cue language is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.cues[0].language = "French";

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /language does not match/
  );
});

test("invalid cue timing is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.cues[0].endMilliseconds = 0;
  refreshExports(subtitles);

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /Invalid timing/
  );
});

test("incorrect cue count is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.cueCount = 10;

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /cue count does not match/
  );
});

test("invalid subtitle export is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.exports.vtt = "INVALID";

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /WebVTT/
  );
});

test("SRT text mismatch is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.exports.srt = subtitles.exports.srt.replace(
    "We need to leave now.",
    "The text was changed."
  );

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /SRT export mismatch/
  );
});

test("SRT timestamp mismatch is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.exports.srt = subtitles.exports.srt.replace(
    "00:00:00,000 --> 00:00:02,000",
    "00:00:01,000 --> 00:00:03,000"
  );

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /SRT export mismatch/
  );
});

test("WebVTT text mismatch is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.exports.vtt = subtitles.exports.vtt.replace(
    "We need to leave now.",
    "The text was changed."
  );

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /WebVTT text mismatch/
  );
});

test("WebVTT timestamp mismatch is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.exports.vtt = subtitles.exports.vtt.replace(
    "00:00:00.000 --> 00:00:02.000",
    "00:00:01.000 --> 00:00:03.000"
  );

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /WebVTT timing mismatch/
  );
});

test("unsupported subtitle document is rejected", () => {
  const subtitles = createSubtitles();

  subtitles.documentType = "unsupported_document";

  assert.throws(
    () => validateSubtitleQuality({ subtitles }),
    /supported subtitle document/
  );
});

test("validation does not modify the original subtitle document", () => {
  const subtitles = createSubtitles();
  const original = JSON.stringify(subtitles);

  validateSubtitleQuality({ subtitles });

  assert.equal(JSON.stringify(subtitles), original);
});

test("quality report never approves publishing or audio synchronization", () => {
  const report = validateSubtitleQuality({
    subtitles: createSubtitles()
  });

  assert.equal(report.review.audioSynchronizationVerified, false);
  assert.equal(report.review.translationVerified, false);
  assert.equal(report.review.publishingApproved, false);
});

console.log("All subtitle quality validator tests passed.");
