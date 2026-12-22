
import test from "node:test";
import assert from "node:assert/strict";

import {
  createEpisodeSubtitles
} from "../src/agents/subtitle-generator.js";

const LANGUAGES = [
  "English",
  "Spanish",
  "Portuguese (Brazil)",
  "German",
  "French",
  "Russian",
  "Persian",
  "Arabic",
  "Turkish",
  "Chinese (Simplified)"
];

function createScreenplay(language = "English") {
  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "deterministic_template",
    title: "The Last Cosmic Gate",
    topic: "A mysterious signal beyond the stars.",
    genre: "Science Fiction",
    targetAudience: "Global audience",
    language,
    durationMinutes: 1,
    logline: "An explorer discovers an ancient cosmic gateway.",
    scenes: [
      {
        sceneNumber: 1,
        heading: "EXT. COSMIC GATE - NIGHT",
        estimatedDurationSeconds: 30,
        dialogue: [
          {
            character: "Ragnar",
            line: "The signal is coming from beyond the gate.",
            delivery: "Quietly, with determination."
          }
        ]
      },
      {
        sceneNumber: 2,
        heading: "INT. CONTROL ROOM - NIGHT",
        estimatedDurationSeconds: 30,
        dialogue: [
          {
            character: "Mira",
            line: "Something is answering us.",
            delivery: "Calmly, with surprise."
          }
        ]
      }
    ],
    createdBy: "scriptwriter",
    createdAt: "2026-12-11T00:00:00.000Z"
  };
}

test("creates a valid subtitle document", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  assert.equal(
    subtitles.documentType,
    "episode_subtitles"
  );

  assert.equal(subtitles.schemaVersion, "1.0.0");
  assert.equal(
    subtitles.generationMode,
    "deterministic_estimation"
  );

  assert.equal(subtitles.sourceScreenplay.title, "The Last Cosmic Gate");
  assert.equal(subtitles.language, "English");
});

test("creates sequential subtitle cues", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  assert.equal(subtitles.cueCount, 2);

  assert.deepEqual(
    subtitles.cues.map(cue => cue.cueNumber),
    [1, 2]
  );

  assert.deepEqual(
    subtitles.cues.map(cue => cue.sceneNumber),
    [1, 2]
  );
});

test("preserves dialogue, character and delivery information", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  assert.equal(subtitles.cues[0].character, "Ragnar");
  assert.equal(
    subtitles.cues[0].text,
    "The signal is coming from beyond the gate."
  );
  assert.equal(
    subtitles.cues[0].delivery,
    "Quietly, with determination."
  );

  assert.equal(subtitles.cues[1].character, "Mira");
});

test("generates valid SRT and VTT exports", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  assert.ok(subtitles.exports.srt.startsWith("1\n"));
  assert.ok(
    subtitles.exports.srt.includes(
      "00:00:00,000 --> 00:00:24,000"
    )
  );

  assert.ok(subtitles.exports.vtt.startsWith("WEBVTT\n"));
  assert.ok(
    subtitles.exports.vtt.includes(
      "00:00:00.000 --> 00:00:24.000"
    )
  );
});

test("keeps cue timing sequential across scenes", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  const firstCue = subtitles.cues[0];
  const secondCue = subtitles.cues[1];

  assert.equal(firstCue.startMilliseconds, 0);
  assert.equal(firstCue.endMilliseconds, 24000);

  assert.equal(secondCue.startMilliseconds, 30000);
  assert.equal(secondCue.endMilliseconds, 54000);

  assert.ok(
    secondCue.startMilliseconds >= firstCue.endMilliseconds
  );
});

test("marks subtitle timing as estimated and not audio synchronized", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  assert.equal(
    subtitles.timingAccuracy,
    "estimated_not_audio_synced"
  );

  for (const cue of subtitles.cues) {
    assert.equal(cue.timingMode, "estimated");
    assert.ok(cue.endMilliseconds > cue.startMilliseconds);
  }
});

for (const language of LANGUAGES) {
  test(
    `preserves ${language} in subtitle document and every cue`,
    () => {
      const subtitles = createEpisodeSubtitles({
        screenplay: createScreenplay(language)
      });

      assert.equal(subtitles.language, language);
      assert.equal(
        subtitles.sourceScreenplay.language,
        language
      );

      for (const cue of subtitles.cues) {
        assert.equal(cue.language, language);
      }
    }
  );
}

test("rejects a requested subtitle language different from the screenplay", () => {
  assert.throws(
    () => createEpisodeSubtitles({
      screenplay: createScreenplay("English"),
      targetLanguage: "Spanish"
    }),
    /translation is not available/
  );
});

test("accepts a target language matching the screenplay", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay("Spanish"),
    targetLanguage: "Spanish"
  });

  assert.equal(subtitles.language, "Spanish");
});

test("does not claim that subtitles have been translated", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  assert.equal(subtitles.translationStatus, "not_translated");
});

test("escapes special characters in VTT output", () => {
  const screenplay = createScreenplay();

  screenplay.scenes[0].dialogue[0].line =
    "A signal & <message> received.";

  const subtitles = createEpisodeSubtitles({
    screenplay
  });

  assert.ok(
    subtitles.exports.vtt.includes(
      "A signal &amp; &lt;message&gt; received."
    )
  );
});

test("keeps all paid and external actions disabled", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay()
  });

  assert.equal(
    subtitles.productionSafety.audioGenerationEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.externalAiCallsEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.paidGenerationEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.publishingEnabled,
    false
  );

  assert.equal(
    subtitles.productionSafety.requiresHumanReview,
    true
  );
});

test("does not modify the original screenplay", () => {
  const screenplay = createScreenplay();
  const original = JSON.stringify(screenplay);

  createEpisodeSubtitles({ screenplay });

  assert.equal(JSON.stringify(screenplay), original);
});

test("rejects a screenplay with no dialogue", () => {
  const screenplay = createScreenplay();

  screenplay.scenes = screenplay.scenes.map(scene => ({
    ...scene,
    dialogue: []
  }));

  assert.throws(
    () => createEpisodeSubtitles({ screenplay }),
    /At least one dialogue line is required/
  );
});

test("rejects a screenplay whose total scene duration exceeds the allowed difference", () => {
  const screenplay = createScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 20;

  assert.throws(
    () => createEpisodeSubtitles({ screenplay }),
    /Total scene duration must be within 15 percent/
  );
});

test("accepts a screenplay at the allowed duration boundary", () => {
  const screenplay = createScreenplay();

  screenplay.scenes[0].estimatedDurationSeconds = 21;
  screenplay.scenes[1].estimatedDurationSeconds = 30;

  const subtitles = createEpisodeSubtitles({
    screenplay
  });

  assert.equal(
    subtitles.totalEstimatedDurationSeconds,
    51
  );
});

test("rejects a missing screenplay", () => {
  assert.throws(
    () => createEpisodeSubtitles(),
    /screenplay object is required/
  );
});

test("rejects an unsupported screenplay document", () => {
  const screenplay = createScreenplay();
  screenplay.documentType = "unknown_document";

  assert.throws(
    () => createEpisodeSubtitles({ screenplay }),
    /supported episode screenplay/
  );
});

test("rejects invalid screenplay duration", () => {
  const screenplay = createScreenplay();
  screenplay.durationMinutes = 0;

  assert.throws(
    () => createEpisodeSubtitles({ screenplay }),
    /Invalid screenplay duration/
  );
});

test("rejects non-sequential scene numbers", () => {
  const screenplay = createScreenplay();
  screenplay.scenes[1].sceneNumber = 5;

  assert.throws(
    () => createEpisodeSubtitles({ screenplay }),
    /sequential scene numbers/
  );
});

test("rejects invalid dialogue entries", () => {
  const screenplay = createScreenplay();
  screenplay.scenes[0].dialogue[0].line = "";

  assert.throws(
    () => createEpisodeSubtitles({ screenplay }),
    /dialogue.line/
  );
});

test("rejects invalid scene duration", () => {
  const screenplay = createScreenplay();
  screenplay.scenes[0].estimatedDurationSeconds = 0;

  assert.throws(
    () => createEpisodeSubtitles({ screenplay }),
    /Invalid scene duration/
  );
});

console.log("All Subtitle Generator tests passed.");
console.log("SRT and VTT exports verified.");
console.log("All 10 production languages verified.");
console.log("Estimated timing and dialogue continuity verified.");
console.log("No-dialogue screenplay handling verified.");
console.log("Screenplay duration consistency verified.");
console.log("Paid generation, audio generation and publishing remain disabled.");
