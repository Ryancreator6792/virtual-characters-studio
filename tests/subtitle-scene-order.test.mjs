
import assert from "node:assert/strict";

import {
  createEpisodeSubtitles
} from "../src/agents/subtitle-generator.js";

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
  ].join(":") + separator + String(remainder).padStart(3, "0");
}

function escapeVttText(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function createSubtitles(sceneNumbers = [1, 2]) {
  const cues = sceneNumbers.map((sceneNumber, index) => ({
    cueNumber: index + 1,
    sceneNumber,
    character: "Alex",
    text: `Dialogue ${index + 1}.`,
    delivery: "calm",
    language: "English",
    startMilliseconds: index * 2000,
    endMilliseconds: (index + 1) * 2000,
    timingMode: "estimated"
  }));

  const srt = cues.map((cue, index) => [
    String(index + 1),
    `${formatTimestamp(cue.startMilliseconds, ",")} --> ${formatTimestamp(cue.endMilliseconds, ",")}`,
    cue.text
  ].join("\n")).join("\n\n");

  const vttSections = cues.map(cue => [
    `${formatTimestamp(cue.startMilliseconds, ".")} --> ${formatTimestamp(cue.endMilliseconds, ".")}`,
    escapeVttText(cue.text)
  ].join("\n"));

  return {
    documentType: "episode_subtitles",
    schemaVersion: "1.0.0",
    language: "English",
    cueCount: cues.length,
    totalEstimatedDurationSeconds: 10,
    cues,
    exports: {
      srt,
      vtt: ["WEBVTT", "", ...vttSections].join("\n")
    }
  };
}

function createScreenplay() {
  const dialogueLines = [
    "We have reached the signal.",
    "The system is still active.",
    "Something is moving outside.",
    "Keep the connection open."
  ];

  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    title: "Subtitle Integration Test",
    language: "English",
    durationMinutes: 1,
    scenes: [
      {
        sceneNumber: 1,
        estimatedDurationSeconds: 30,
        dialogue: dialogueLines.map(line => ({
          character: "Alex",
          line,
          delivery: "calm"
        }))
      },
      {
        sceneNumber: 2,
        estimatedDurationSeconds: 30,
        dialogue: dialogueLines.map(line => ({
          character: "Morgan",
          line,
          delivery: "serious"
        }))
      }
    ]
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

test("ascending scene order passes validation", () => {
  const report = validateSubtitleQuality({
    subtitles: createSubtitles([1, 2])
  });

  assert.equal(report.status, "passed");
  assert.equal(report.source.cueCount, 2);
});

test("backwards scene order is rejected", () => {
  assert.throws(
    () => validateSubtitleQuality({
      subtitles: createSubtitles([2, 1])
    }),
    /scene order moves backwards/
  );
});

test("scene number zero is rejected", () => {
  assert.throws(
    () => validateSubtitleQuality({
      subtitles: createSubtitles([0, 1])
    }),
    /sceneNumber/
  );
});

test("scene number above the maximum is rejected", () => {
  assert.throws(
    () => validateSubtitleQuality({
      subtitles: createSubtitles([1, 121])
    }),
    /sceneNumber/
  );
});

test("non-integer scene number is rejected", () => {
  assert.throws(
    () => validateSubtitleQuality({
      subtitles: createSubtitles([1, 1.5])
    }),
    /sceneNumber/
  );
});

test("real subtitle generator output passes quality validation", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  const report = validateSubtitleQuality({
    subtitles
  });

  assert.equal(report.status, "passed");
  assert.equal(report.source.cueCount, 8);

  assert.deepEqual(
    subtitles.cues.map(cue => cue.sceneNumber),
    [1, 1, 1, 1, 2, 2, 2, 2]
  );

  assert.equal(subtitles.totalEstimatedDurationSeconds, 60);
  assert.ok(subtitles.exports.srt.startsWith("1\n"));
  assert.ok(subtitles.exports.vtt.startsWith("WEBVTT\n"));
  assert.equal(report.review.requiresHumanReview, true);
  assert.equal(report.review.audioSynchronizationVerified, false);
});

console.log("All subtitle scene order tests passed.");
console.log("Real subtitle generation and quality integration verified.");
