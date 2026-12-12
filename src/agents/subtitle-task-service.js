
import {
  getAgentTask
} from "./agent-task-engine.js";

import {
  validateEpisodeScreenplay
} from "./scriptwriter-screenplay-validator.js";

import {
  createEpisodeSubtitles
} from "./subtitle-generator.js";

import {
  translateEpisodeSubtitles
} from "./subtitle-translation-generator.js";

import {
  validateSubtitleQuality
} from "./subtitle-quality-validator.js";

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

async function loadCompletedScreenplay({
  db,
  task
}) {
  const sourceTaskId = Number(
    task?.inputData?.sourceScreenplayTaskId
  );

  if (
    !Number.isSafeInteger(sourceTaskId) ||
    sourceTaskId < 1
  ) {
    throw new Error(
      "A valid source screenplay task ID is required."
    );
  }

  if (sourceTaskId === task.id) {
    throw new Error(
      "A task cannot use itself as its screenplay source."
    );
  }

  const sourceTask = await getAgentTask({
    db,
    taskId: sourceTaskId
  });

  if (!sourceTask) {
    throw new Error(
      "The source screenplay task was not found."
    );
  }

  const allowedTaskTypes = [
    "episode_screenplay_generate",
    "episode_screenplay_template_draft"
  ];

  if (
    !allowedTaskTypes.includes(sourceTask.taskType) ||
    sourceTask.agentId !== "scriptwriter"
  ) {
    throw new Error(
      "The source task is not a Scriptwriter screenplay task."
    );
  }

  if (sourceTask.status !== "completed") {
    throw new Error(
      "The source screenplay task is not completed."
    );
  }

  if (
    task.projectId !== sourceTask.projectId ||
    task.characterId !== sourceTask.characterId ||
    task.contentId !== sourceTask.contentId
  ) {
    throw new Error(
      "The screenplay source does not match the subtitle task."
    );
  }

  const screenplay = sourceTask.outputData;
  const validation = validateEpisodeScreenplay(screenplay);

  if (!validation.valid) {
    throw new Error(
      "The stored screenplay is invalid."
    );
  }

  return screenplay;
}

export async function createSubtitlesFromCompletedScreenplay({
  db,
  env,
  task
} = {}) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error(
      "A valid D1 database is required."
    );
  }

  if (!isObject(task) || !isObject(task.inputData)) {
    throw new Error(
      "A valid subtitle task is required."
    );
  }

  const allowedSubtitleTaskTypes = [
    "episode_subtitles_create",
    "episode_subtitle_translation_create"
  ];

  if (
    !allowedSubtitleTaskTypes.includes(task.taskType) ||
    task.agentId !== "localization_manager"
  ) {
    throw new Error(
      "A Localization Manager subtitle task is required."
    );
  }

  const screenplay = await loadCompletedScreenplay({
    db,
    task
  });

  let subtitles;

  if (task.taskType === "episode_subtitle_translation_create") {
    const sourceSubtitles = createEpisodeSubtitles({
      screenplay,
      targetLanguage: screenplay.language
    });

    subtitles = await translateEpisodeSubtitles({
      env: {
        ...env,
        DB: db
      },
      task,
      subtitles: sourceSubtitles,
      targetLanguage: task.inputData.targetLanguage
    });
  } else {
    subtitles = createEpisodeSubtitles({
      screenplay,
      targetLanguage: task.inputData.targetLanguage
    });
  }

  const qualityReport = validateSubtitleQuality({
    subtitles
  });

  return {
    ...subtitles,
    qualityReport
  };
}
