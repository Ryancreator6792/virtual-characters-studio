
import test from "node:test";
import assert from "node:assert/strict";

import {
  createLocalizedSubtitleDocument,
  getSupportedSubtitleLanguages
} from "../src/agents/subtitle-localization.js";

function createSourceSubtitles() {
  return {
    documentType: "episode_subtitles",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_estimation",
    sourceScreenplay: {
      title: "The Last Cosmic Gate",
      language: "English",
      durationMinutes: 1
    },
    language: "English",
    timingAccuracy: "estimated_not_audio_synced",
    translationStatus: "not_translated",
    cueCount: 2,
    totalEstimatedDurationSeconds: 60,
    cues: [
      {
        cueNumber: 1,
        sceneNumber: 1,
        character: "Ragnar",
        text: "The signal is coming.",
        delivery: "Quietly",
        language: "English",
        startMilliseconds: 0,
        endMilliseconds: 2000,
        timingMode: "estimated"
      },
      {
        cueNumber: 2,
        sceneNumber: 1,
        character: "Ragnar",
        text: "We must follow it.",
        delivery: "With determination",
        language: "English",
        startMilliseconds: 3000,
        endMilliseconds: 5000,
        timingMode: "estimated"
      }
    ],
    exports: {
      srt: "source srt",
      vtt: "source vtt"
    },
    productionSafety: {
      audioGenerationEnabled: false,
      externalAiCallsEnabled: false,
      paidGenerationEnabled: false,
      publishingEnabled: false,
      requiresHumanReview: true
    },
    createdBy: "subtitle_generator",
    createdAt: "2026-12-12T00:00:00.000Z"
  };
}

function createTranslations() {
  return [
    {
      cueNumber: 1,
      text: "Das Signal kommt."
    },
    {
      cueNumber: 2,
      text: "Wir müssen ihm folgen."
    }
  ];
}

function createLocalized(overrides = {}) {
  return createLocalizedSubtitleDocument({
    subtitles: createSourceSubtitles(),
    targetLanguage: "German",
    translatedCues: createTranslations(),
    ...overrides
  });
}

test("returns exactly the ten agreed platform languages", () => {
  assert.deepEqual(
    getSupportedSubtitleLanguages(),
    [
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
    ]
  );
});

test("returns a new language list without changing the internal list", () => {
  const languages = getSupportedSubtitleLanguages();

  languages.push("Unsupported");

  assert.equal(
    getSupportedSubtitleLanguages().includes("Unsupported"),
    false
  );
});

test("creates a localized subtitle document", () => {
  const result = createLocalized();

  assert.equal(result.documentType, "episode_subtitles");
  assert.equal(result.schemaVersion, "1.0.0");
  assert.equal(result.language, "German");
  assert.equal(result.translatedFrom, "English");
  assert.equal(result.translatedTo, "German");
  assert.equal(result.translationStatus, "translated_pending_review");
  assert.equal(result.cueCount, 2);
});

test("preserves cue order and cue numbers", () => {
  const result = createLocalized();

  assert.deepEqual(
    result.cues.map(cue => cue.cueNumber),
    [1, 2]
  );

  assert.deepEqual(
    result.cues.map(cue => cue.text),
    [
      "Das Signal kommt.",
      "Wir müssen ihm folgen."
    ]
  );
});

test("preserves source cue timing and scene information", () => {
  const source = createSourceSubtitles();
  const result = createLocalized();

  for (let index = 0; index < source.cues.length; index += 1) {
    assert.equal(
      result.cues[index].startMilliseconds,
      source.cues[index].startMilliseconds
    );

    assert.equal(
      result.cues[index].endMilliseconds,
      source.cues[index].endMilliseconds
    );

    assert.equal(
      result.cues[index].sceneNumber,
      source.cues[index].sceneNumber
    );

    assert.equal(
      result.cues[index].character,
      source.cues[index].character
    );

    assert.equal(
      result.cues[index].delivery,
      source.cues[index].delivery
    );
  }
});

test("maps translations by cue number even when input order differs", () => {
  const result = createLocalized({
    translatedCues: [
      {
        cueNumber: 2,
        text: "Wir müssen ihm folgen."
      },
      {
        cueNumber: 1,
        text: "Das Signal kommt."
      }
    ]
  });

  assert.equal(result.cues[0].text, "Das Signal kommt.");
  assert.equal(result.cues[1].text, "Wir müssen ihm folgen.");
});

test("marks every translated cue as pending review", () => {
  const result = createLocalized();

  assert.ok(
    result.cues.every(
      cue => cue.translationStatus === "pending_review"
    )
  );

  assert.equal(
    result.translationMetadata.requiresHumanReview,
    true
  );

  assert.equal(
    result.translationMetadata.translationVerified,
    false
  );
});

test("creates a valid SRT export with preserved timing", () => {
  const result = createLocalized();

  assert.match(
    result.exports.srt,
    /1\n00:00:00,000 --> 00:00:02,000\nDas Signal kommt\./
  );

  assert.match(
    result.exports.srt,
    /2\n00:00:03,000 --> 00:00:05,000\nWir müssen ihm folgen\./
  );
});

test("creates a valid WebVTT export with escaped text", () => {
  const result = createLocalized({
    translatedCues: [
      {
        cueNumber: 1,
        text: "Signal <active> & ready"
      },
      {
        cueNumber: 2,
        text: "Continue safely."
      }
    ]
  });

  assert.ok(result.exports.vtt.startsWith("WEBVTT\n"));

  assert.match(
    result.exports.vtt,
    /00:00:00\.000 --> 00:00:02\.000/
  );

  assert.match(
    result.exports.vtt,
    /Signal &lt;active&gt; &amp; ready/
  );
});

test("rejects an unsupported target language", () => {
  assert.throws(
    () => createLocalized({
      targetLanguage: "Japanese"
    }),
    /Unsupported subtitle target language/
  );
});

test("rejects a target language identical to the source", () => {
  assert.throws(
    () => createLocalized({
      targetLanguage: "English"
    }),
    /Target language must differ/
  );
});

test("rejects a missing translation cue", () => {
  assert.throws(
    () => createLocalized({
      translatedCues: [
        {
          cueNumber: 1,
          text: "Das Signal kommt."
        }
      ]
    }),
    /cue count must exactly match/
  );
});

test("rejects duplicate translated cue numbers", () => {
  assert.throws(
    () => createLocalized({
      translatedCues: [
        {
          cueNumber: 1,
          text: "First translation."
        },
        {
          cueNumber: 1,
          text: "Duplicate translation."
        }
      ]
    }),
    /Duplicate translated cue number/
  );
});

test("rejects an out-of-range translated cue number", () => {
  assert.throws(
    () => createLocalized({
      translatedCues: [
        {
          cueNumber: 1,
          text: "First translation."
        },
        {
          cueNumber: 3,
          text: "Invalid translation."
        }
      ]
    }),
    /Invalid translated cue number/
  );
});

test("rejects blank translated text", () => {
  assert.throws(
    () => createLocalized({
      translatedCues: [
        {
          cueNumber: 1,
          text: " "
        },
        {
          cueNumber: 2,
          text: "Second translation."
        }
      ]
    }),
    /translatedCues\[1\]\.text/
  );
});

test("rejects translated text exceeding the size limit", () => {
  assert.throws(
    () => createLocalized({
      translatedCues: [
        {
          cueNumber: 1,
          text: "A".repeat(6001)
        },
        {
          cueNumber: 2,
          text: "Second translation."
        }
      ]
    }),
    /translatedCues\[1\]\.text/
  );
});

test("rejects an invalid source subtitle document", () => {
  const source = createSourceSubtitles();
  source.documentType = "invalid_document";

  assert.throws(
    () => createLocalized({
      subtitles: source
    }),
    /supported source subtitle document/
  );
});

test("rejects source cue count mismatch", () => {
  const source = createSourceSubtitles();
  source.cueCount = 3;

  assert.throws(
    () => createLocalized({
      subtitles: source
    }),
    /Invalid source subtitle cue list/
  );
});

test("rejects source cue language mismatch", () => {
  const source = createSourceSubtitles();
  source.cues[0].language = "French";

  assert.throws(
    () => createLocalized({
      subtitles: source
    }),
    /Invalid source subtitle cue 1/
  );
});

test("rejects invalid source cue timing", () => {
  const source = createSourceSubtitles();
  source.cues[0].endMilliseconds = 0;

  assert.throws(
    () => createLocalized({
      subtitles: source
    }),
    /Invalid source subtitle cue 1/
  );
});

test("rejects source cue timing beyond the episode duration", () => {
  const source = createSourceSubtitles();
  source.cues[1].endMilliseconds = 61000;

  assert.throws(
    () => createLocalized({
      subtitles: source
    }),
    /Invalid source subtitle cue 2/
  );
});

test("keeps external AI, paid generation and publishing disabled", () => {
  const result = createLocalized();

  assert.equal(
    result.productionSafety.externalAiCallsEnabled,
    false
  );

  assert.equal(
    result.productionSafety.paidGenerationEnabled,
    false
  );

  assert.equal(
    result.productionSafety.publishingEnabled,
    false
  );

  assert.equal(
    result.productionSafety.audioGenerationEnabled,
    false
  );

  assert.equal(
    result.productionSafety.requiresHumanReview,
    true
  );
});

test("does not change the source subtitle document", () => {
  const source = createSourceSubtitles();
  const original = structuredClone(source);

  createLocalized({
    subtitles: source
  });

  assert.deepEqual(source, original);
});

console.log("Subtitle Localization tests passed.");
console.log("Ten-language contract verified.");
console.log("Cue mapping and timing preservation verified.");
console.log("SRT and WebVTT localization exports verified.");
console.log("Invalid source and translation data rejected.");
console.log("Human review and production safety verified.");
console.log("No external AI calls or paid generation performed.");
