
import test from "node:test";
import assert from "node:assert/strict";

import {
  createEpisodeSubtitles
} from "../src/agents/subtitle-generator.js";

function createScreenplay(sceneDurations) {
  return {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    title: "Duration Consistency Test",
    language: "English",
    durationMinutes: 1,
    scenes: sceneDurations.map((duration, index) => ({
      sceneNumber: index + 1,
      heading: `SCENE ${index + 1}`,
      estimatedDurationSeconds: duration,
      dialogue: index % 2 === 0
        ? [{
            character: `Character ${index + 1}`,
            line: `Dialogue for scene ${index + 1}.`,
            delivery: "Calmly."
          }]
        : []
    }))
  };
}

test("accepts the exact lower 15 percent duration boundary", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay([51])
  });

  assert.equal(
    subtitles.totalEstimatedDurationSeconds,
    51
  );
});

test("accepts the exact upper 15 percent duration boundary", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay([69])
  });

  assert.equal(
    subtitles.totalEstimatedDurationSeconds,
    69
  );
});

test("rejects a duration just below the lower boundary", () => {
  assert.throws(
    () => createEpisodeSubtitles({
      screenplay: createScreenplay([50])
    }),
    /within 15 percent/
  );
});

test("rejects a duration just above the upper boundary", () => {
  assert.throws(
    () => createEpisodeSubtitles({
      screenplay: createScreenplay([70])
    }),
    /within 15 percent/
  );
});

test("preserves timeline offset after a scene without dialogue", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay([20, 10, 30])
  });

  assert.equal(subtitles.cueCount, 2);

  assert.equal(
    subtitles.cues[0].startMilliseconds,
    0
  );

  assert.equal(
    subtitles.cues[0].endMilliseconds,
    16000
  );

  assert.equal(
    subtitles.cues[1].startMilliseconds,
    30000
  );

  assert.equal(
    subtitles.cues[1].endMilliseconds,
    54000
  );
});

test("keeps every cue inside the total episode timeline", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay([20, 10, 30])
  });

  const episodeEndMilliseconds =
    subtitles.totalEstimatedDurationSeconds * 1000;

  for (const cue of subtitles.cues) {
    assert.ok(cue.startMilliseconds >= 0);

    assert.ok(
      cue.endMilliseconds > cue.startMilliseconds
    );

    assert.ok(
      cue.endMilliseconds <= episodeEndMilliseconds
    );
  }
});

test("keeps cue order stable across dialogue and silent scenes", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay([15, 10, 15, 10, 10])
  });

  assert.equal(
    subtitles.totalEstimatedDurationSeconds,
    60
  );

  assert.equal(subtitles.cueCount, 3);

  for (
    let index = 1;
    index < subtitles.cues.length;
    index += 1
  ) {
    assert.ok(
      subtitles.cues[index].startMilliseconds >=
      subtitles.cues[index - 1].endMilliseconds
    );
  }
});

test("keeps SRT and VTT timestamps aligned with cue data", () => {
  const subtitles = createEpisodeSubtitles({
    screenplay: createScreenplay([20, 10, 30])
  });

  for (const cue of subtitles.cues) {
    const srtStart =
      new Date(cue.startMilliseconds).toISOString()
        .slice(11, 23).replace(".", ",");

    const srtEnd =
      new Date(cue.endMilliseconds).toISOString()
        .slice(11, 23).replace(".", ",");

    const vttStart = srtStart.replace(",", ".");
    const vttEnd = srtEnd.replace(",", ".");

    assert.ok(
      subtitles.exports.srt.includes(
        `${srtStart} --> ${srtEnd}`
      )
    );

    assert.ok(
      subtitles.exports.vtt.includes(
        `${vttStart} --> ${vttEnd}`
      )
    );
  }
});

console.log("Subtitle duration consistency edge cases verified.");
console.log("Silent-scene timeline offsets verified.");
console.log("SRT and VTT timestamp alignment verified.");
