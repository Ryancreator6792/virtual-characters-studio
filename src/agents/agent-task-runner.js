
import {
  getAgentTask,
  claimAgentTask,
  completeAgentTask,
  failAgentTask,
  createAgentTask
} from "./agent-task-engine.js";

import {
  getAgent,
  AGENT_REGISTRY_VERSION,
  listAgents
} from "./agent-registry.js";

import {
  authorizeAgentTaskExecution
} from "./agent-task-runtime-authorization.js";

import {
  runAllowlistedDurableAgentTask
} from "./agent-task-durable-executor.js";

import {
  getAgentTaskForRecovery
} from "./agent-task-lease-store.js";

import {
  runDurableTaskRecoveryPass
} from "./agent-task-recovery-pass.js";

import {
  DURABLE_AGENT_TASK_ALLOWLIST
} from "./agent-task-durable-allowlist.js";

import {
  getAgentTaskSummary
} from "./agent-task-store.js";

import {
  runObserverChecks
} from "./observer-checks.js";

import {
  getAgentContext
} from "./agent-context-store.js";

import {
  validateEpisodeOutline
} from "./scriptwriter-output-validator.js";

import {
  generateEpisodeScreenplay
} from "./scriptwriter-screenplay-generator.js";

import {
  createDeterministicEpisodeScreenplay
} from "./deterministic-screenplay-generator.js";

import {
  validateEpisodeScreenplay
} from "./scriptwriter-screenplay-validator.js";

import {
  createEpisodeShotPlan
} from "./production-shot-plan-generator.js";

import {
  createVisualProductionPack
} from "./visual-production-pack-generator.js";

import {
  createVisualExecutionPlan
} from "./visual-execution-plan-generator.js";

import {
  createSubtitlesFromCompletedScreenplay
} from "./subtitle-task-service.js";

function readText(value, fallback, maxLength = 300) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }

  if (typeof value !== "string") {
    throw new Error("Invalid task input.");
  }

  const normalized = value.trim();

  if (!normalized || normalized.length > maxLength) {
    throw new Error("Invalid task input.");
  }

  return normalized;
}

function readDuration(value) {
  if (value === undefined || value === null) {
    return 15;
  }

  const duration = Number(value);

  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 60
  ) {
    throw new Error("Invalid episode duration.");
  }

  return duration;
}

function resolveProductionLanguage(input, context) {
  const project = context?.project || null;
  const character = context?.character || null;

  const projectLanguage = readText(
    project?.language,
    "English",
    50
  );

  const characterLanguage = readText(
    character?.language,
    projectLanguage,
    50
  );

  return readText(
    input?.language,
    characterLanguage,
    50
  );
}

function createEpisodeOutline({ task, context = null }) {
  const input = task?.inputData;

  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input)
  ) {
    throw new Error("Episode outline input is required.");
  }

  const topic = readText(input.topic, null, 500);

  if (!topic) {
    throw new Error("Episode topic is required.");
  }

  const title = readText(input.title, topic, 200);
  const genre = readText(input.genre, "unspecified", 100);
  const audience = readText(input.audience, "general audience", 200);
  const language = resolveProductionLanguage(input, context);
  const durationMinutes = readDuration(input.durationMinutes);

  const project = context?.project || null;
  const character = context?.character || null;

  const sections = [
    {
      id: "hook",
      name: "Opening Hook",
      percentage: 5,
      purpose: "Capture attention and introduce the central question."
    },
    {
      id: "setup",
      name: "Story Setup",
      percentage: 20,
      purpose: "Introduce the setting, main character and initial situation."
    },
    {
      id: "inciting_incident",
      name: "Inciting Incident",
      percentage: 15,
      purpose: "Introduce the event that starts the main conflict."
    },
    {
      id: "development",
      name: "Story Development",
      percentage: 35,
      purpose: "Develop the conflict, character decisions and consequences."
    },
    {
      id: "climax",
      name: "Climax",
      percentage: 15,
      purpose: "Present the central confrontation or decisive moment."
    },
    {
      id: "resolution",
      name: "Resolution",
      percentage: 10,
      purpose: "Resolve the main story question and establish the ending."
    }
  ].map(section => ({
    ...section,
    targetMinutes: Number(
      (durationMinutes * section.percentage / 100).toFixed(2)
    )
  }));

  return {
    documentType: "episode_outline",
    schemaVersion: "1.1.0",
    generationMode: "deterministic_template",
    requiresCreativeExpansion: true,
    requiresHumanReview: true,
    title,
    topic,
    genre,
    targetAudience: audience,
    language,
    durationMinutes,
    projectContext: project,
    characterContext: character,
    logline: `An episode about ${topic}, designed for ${audience}.`,
    creativeBrief: {
      centralTopic: topic,
      intendedAudience: audience,
      genre,
      productionLanguage: language,
      targetDurationMinutes: durationMinutes,
      projectName: project?.name || project?.title || null,
      characterName: character?.name || null,
      characterPersonality: character?.personality || null,
      characterBackstory: character?.backstory || null,
      characterAppearance: character?.appearance || null,
      characterVoice: character?.voice_description || null
    },
    storyStructure: sections,
    productionNotes: [
      "Expand each story section into original scenes and dialogue.",
      "Maintain character and story continuity.",
      "Use the supplied character profile as a creative reference.",
      "Review the completed script before production.",
      "Do not publish this outline as a finished episode."
    ],
    createdBy: "scriptwriter",
    createdAt: new Date().toISOString()
  };
}

function resolveScreenplayTaskType(outline) {
  const language = readText(
    outline?.language,
    "English",
    50
  );

  return language.toLowerCase() === "english"
    ? "episode_screenplay_template_draft"
    : "episode_screenplay_generate";
}

async function enqueueDeterministicScreenplay({
  db,
  outlineTask,
  outline
}) {
  if (
    !outlineTask ||
    outlineTask.status !== "processing" ||
    outlineTask.taskType !== "episode_outline_draft" ||
    outlineTask.agentId !== "scriptwriter"
  ) {
    throw new Error("A processing Scriptwriter outline task is required.");
  }

  const validation = validateEpisodeOutline(outline);

  if (!validation.valid) {
    throw new Error("A valid episode outline is required.");
  }

  const screenplayTaskType = resolveScreenplayTaskType(outline);

  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "scriptwriter",
    taskType: screenplayTaskType,
    inputData: {
      outline
    },
    projectId: outlineTask.projectId ?? null,
    characterId: outlineTask.characterId ?? null,
    contentId: outlineTask.contentId ?? null,
    priority: outlineTask.priority ?? 5
  });
}

async function enqueueProductionShotPlan({
  db,
  screenplayTask
}) {
  const allowedTaskTypes = [
    "episode_screenplay_generate",
    "episode_screenplay_template_draft"
  ];

  if (
    !screenplayTask ||
    screenplayTask.status !== "processing" ||
    !allowedTaskTypes.includes(screenplayTask.taskType) ||
    screenplayTask.agentId !== "scriptwriter"
  ) {
    throw new Error("A processing Scriptwriter screenplay task is required.");
  }

  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "production_manager",
    taskType: "episode_shot_plan_create",
    inputData: {
      sourceScreenplayTaskId: screenplayTask.id
    },
    projectId: screenplayTask.projectId ?? null,
    characterId: screenplayTask.characterId ?? null,
    contentId: screenplayTask.contentId ?? null,
    priority: screenplayTask.priority ?? 5
  });
}

async function enqueueEpisodeSubtitles({
  db,
  screenplayTask,
  screenplay
}) {
  const allowedTaskTypes = [
    "episode_screenplay_generate",
    "episode_screenplay_template_draft"
  ];

  if (
    !screenplayTask ||
    screenplayTask.status !== "processing" ||
    !allowedTaskTypes.includes(screenplayTask.taskType) ||
    screenplayTask.agentId !== "scriptwriter"
  ) {
    throw new Error("A processing Scriptwriter screenplay task is required.");
  }

  const validation = validateEpisodeScreenplay(screenplay);

  if (!validation.valid) {
    throw new Error("A valid screenplay is required for subtitle creation.");
  }

  const language = readText(
    screenplay.language,
    null,
    50
  );

  if (!language) {
    throw new Error("A screenplay language is required for subtitles.");
  }

  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "localization_manager",
    taskType: "episode_subtitles_create",
    inputData: {
      sourceScreenplayTaskId: screenplayTask.id,
      targetLanguage: language
    },
    projectId: screenplayTask.projectId ?? null,
    characterId: screenplayTask.characterId ?? null,
    contentId: screenplayTask.contentId ?? null,
    priority: screenplayTask.priority ?? 5
  });
}

async function loadCompletedScreenplay({ db, task }) {
  const sourceTaskId = Number(
    task?.inputData?.sourceScreenplayTaskId
  );

  if (
    !Number.isSafeInteger(sourceTaskId) ||
    sourceTaskId < 1
  ) {
    throw new Error("A valid source screenplay task ID is required.");
  }

  if (sourceTaskId === task.id) {
    throw new Error("A task cannot use itself as its screenplay source.");
  }

  const sourceTask = await getAgentTask({
    db,
    taskId: sourceTaskId
  });

  if (!sourceTask) {
    throw new Error("The source screenplay task was not found.");
  }

  const allowedTaskTypes = [
    "episode_screenplay_generate",
    "episode_screenplay_template_draft"
  ];

  if (
    !allowedTaskTypes.includes(sourceTask.taskType) ||
    sourceTask.agentId !== "scriptwriter"
  ) {
    throw new Error("The source task is not a Scriptwriter screenplay task.");
  }

  if (sourceTask.status !== "completed") {
    throw new Error("The source screenplay task is not completed.");
  }

  if (
    task.projectId !== sourceTask.projectId ||
    task.characterId !== sourceTask.characterId
  ) {
    throw new Error("The screenplay source does not match the production task.");
  }

  const screenplay = sourceTask.outputData;
  const validation = validateEpisodeScreenplay(screenplay);

  if (!validation.valid) {
    throw new Error("The stored screenplay is invalid.");
  }

  return screenplay;
}

async function enqueueVisualProductionPack({
  db,
  shotPlanTask
}) {
  if (
    !shotPlanTask ||
    shotPlanTask.status !== "processing" ||
    shotPlanTask.taskType !== "episode_shot_plan_create" ||
    shotPlanTask.agentId !== "production_manager"
  ) {
    throw new Error("A processing Production Manager shot plan task is required.");
  }

  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "visual_director",
    taskType: "episode_visual_pack_create",
    inputData: {
      sourceShotPlanTaskId: shotPlanTask.id
    },
    projectId: shotPlanTask.projectId ?? null,
    characterId: shotPlanTask.characterId ?? null,
    contentId: shotPlanTask.contentId ?? null,
    priority: shotPlanTask.priority ?? 5
  });
}

async function loadCompletedShotPlan({ db, task }) {
  const sourceTaskId = Number(
    task?.inputData?.sourceShotPlanTaskId
  );

  if (
    !Number.isSafeInteger(sourceTaskId) ||
    sourceTaskId < 1
  ) {
    throw new Error("A valid source shot plan task ID is required.");
  }

  if (sourceTaskId === task.id) {
    throw new Error("A task cannot use itself as its shot plan source.");
  }

  const sourceTask = await getAgentTask({
    db,
    taskId: sourceTaskId
  });

  if (!sourceTask) {
    throw new Error("The source shot plan task was not found.");
  }

  if (
    sourceTask.taskType !== "episode_shot_plan_create" ||
    sourceTask.agentId !== "production_manager"
  ) {
    throw new Error("The source task is not a Production Manager shot plan task.");
  }

  if (sourceTask.status !== "completed") {
    throw new Error("The source shot plan task is not completed.");
  }

  if (
    task.projectId !== sourceTask.projectId ||
    task.characterId !== sourceTask.characterId
  ) {
    throw new Error("The shot plan source does not match the visual task.");
  }

  if (
    !sourceTask.outputData ||
    sourceTask.outputData.documentType !== "episode_shot_plan"
  ) {
    throw new Error("The stored shot plan is invalid.");
  }

  return sourceTask.outputData;
}

async function enqueueVisualExecutionPlan({
  db,
  visualPackTask
}) {
  if (
    !visualPackTask ||
    visualPackTask.status !== "processing" ||
    visualPackTask.taskType !== "episode_visual_pack_create" ||
    visualPackTask.agentId !== "visual_director"
  ) {
    throw new Error("A processing Visual Director visual pack task is required.");
  }

  return createAgentTask({
    db,
    creatorAgentId: "production_manager",
    agentId: "visual_director",
    taskType: "episode_visual_execution_plan_create",
    inputData: {
      sourceVisualPackTaskId: visualPackTask.id
    },
    projectId: visualPackTask.projectId ?? null,
    characterId: visualPackTask.characterId ?? null,
    contentId: visualPackTask.contentId ?? null,
    priority: visualPackTask.priority ?? 5
  });
}

async function loadCompletedVisualPack({ db, task }) {
  const sourceTaskId = Number(
    task?.inputData?.sourceVisualPackTaskId
  );

  if (
    !Number.isSafeInteger(sourceTaskId) ||
    sourceTaskId < 1
  ) {
    throw new Error("A valid source visual pack task ID is required.");
  }

  if (sourceTaskId === task.id) {
    throw new Error("A task cannot use itself as its visual pack source.");
  }

  const sourceTask = await getAgentTask({
    db,
    taskId: sourceTaskId
  });

  if (!sourceTask) {
    throw new Error("The source visual pack task was not found.");
  }

  if (
    sourceTask.taskType !== "episode_visual_pack_create" ||
    sourceTask.agentId !== "visual_director"
  ) {
    throw new Error("The source task is not a Visual Director visual pack task.");
  }

  if (sourceTask.status !== "completed") {
    throw new Error("The source visual pack task is not completed.");
  }

  if (
    task.projectId !== sourceTask.projectId ||
    task.characterId !== sourceTask.characterId
  ) {
    throw new Error("The visual pack source does not match the execution task.");
  }

  if (
    !sourceTask.outputData ||
    sourceTask.outputData.documentType !== "episode_visual_production_pack"
  ) {
    throw new Error("The stored visual production pack is invalid.");
  }

  return sourceTask.outputData;
}

const TASK_HANDLERS = {
  system_health_check: {
    agentId: "system_observer",
    execute: async ({ env }) => {
      return runObserverChecks({ env });
    }
  },

  agent_registry_snapshot: {
    agentId: "system_observer",
    execute: async () => {
      const agents = listAgents();

      return {
        registryVersion: AGENT_REGISTRY_VERSION,
        totalAgents: agents.length,
        enabledAgents: agents.filter(agent => agent.enabled).length,
        agents: agents.map(agent => ({
          id: agent.id,
          name: agent.name,
          department: agent.department,
          enabled: agent.enabled,
          autonomy: agent.autonomy
        }))
      };
    }
  },

  task_queue_summary: {
    agentId: "system_observer",
    execute: async ({ db }) => {
      return getAgentTaskSummary({ db });
    }
  },

  episode_outline_draft: {
    agentId: "scriptwriter",
    execute: async ({ db, task, enqueueScreenplayFromOutline }) => {
      const context = await getAgentContext({
        db,
        projectId: task.projectId ?? null,
        characterId: task.characterId ?? null
      });

      const outline = createEpisodeOutline({
        task,
        context
      });
      const validation = validateEpisodeOutline(outline);
      if (!validation.valid) {
        throw new Error("Episode outline validation failed.");
      }

      if (typeof enqueueScreenplayFromOutline === "function") {
        await enqueueScreenplayFromOutline({ outline });
      }
      return outline;
    }
  },

  episode_screenplay_template_draft: {
    agentId: "scriptwriter",
    execute: async ({ db, task, enqueueShotPlanFromScreenplay }) => {
      const context = await getAgentContext({
        db,
        projectId: task.projectId ?? null,
        characterId: task.characterId ?? null
      });

      const screenplay = createDeterministicEpisodeScreenplay({
        task,
        context
      });
      const validation = validateEpisodeScreenplay(screenplay);
      if (!validation.valid) {
        throw new Error("Episode screenplay validation failed.");
      }

      if (typeof enqueueShotPlanFromScreenplay === "function") {
        await enqueueShotPlanFromScreenplay({ screenplay });
      }
      return screenplay;
    }
  },

  episode_screenplay_generate: {
    agentId: "scriptwriter",
    execute: async ({ db, env, task }) => {
      const context = await getAgentContext({
        db,
        projectId: task.projectId ?? null,
        characterId: task.characterId ?? null
      });

      return generateEpisodeScreenplay({
        env,
        task,
        context
      });
    }
  },

  episode_shot_plan_create: {
    agentId: "production_manager",
    execute: async ({ db, task, enqueueVisualPackFromShotPlan }) => {
      const screenplay = await loadCompletedScreenplay({
        db,
        task
      });

      const shotPlan = createEpisodeShotPlan({
        screenplay
      });

      if (typeof enqueueVisualPackFromShotPlan === "function") {
        await enqueueVisualPackFromShotPlan({ shotPlan });
      }

      return shotPlan;
    }
  },

  episode_subtitles_create: {
    agentId: "localization_manager",
    execute: async ({ db, env, task }) => {
      return createSubtitlesFromCompletedScreenplay({
        db,
        env,
        task
      });
    }
  },

  episode_subtitle_translation_create: {
    agentId: "localization_manager",
    execute: async ({ db, env, task }) => {
      return createSubtitlesFromCompletedScreenplay({
        db,
        env,
        task
      });
    }
  },

  episode_visual_pack_create: {
    agentId: "visual_director",
    execute: async ({ db, task, enqueueVisualExecutionPlanFromPack }) => {
      const shotPlan = await loadCompletedShotPlan({ db, task });
      const visualPack = createVisualProductionPack({ shotPlan });
      if (typeof enqueueVisualExecutionPlanFromPack === "function") {
        await enqueueVisualExecutionPlanFromPack({ visualPack });
      }
      return visualPack;
    }
  },

  episode_visual_execution_plan_create: {
    agentId: "visual_director",
    execute: async ({ db, task }) => {
      const visualPack = await loadCompletedVisualPack({
        db,
        task
      });

      return createVisualExecutionPlan({
        visualPack
      });
    }
  }
};

const DURABLE_TASK_TYPES = Object.freeze(
  Object.keys(DURABLE_AGENT_TASK_ALLOWLIST)
);

// The handler registry is built only from this module's private trusted handlers and the immutable durable task allowlist.
// No request payload or caller-provided function can expand the durable surface.
const DURABLE_OBSERVER_HANDLERS = Object.freeze(
  Object.fromEntries(
    DURABLE_TASK_TYPES.map(taskType => [
      taskType,
      context => TASK_HANDLERS[taskType].execute(context)
    ])
  )
);

function validateDatabase(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A valid D1 database is required.");
  }
}

function validateAgent(agentId) {
  if (
    typeof agentId !== "string" ||
    !agentId.trim()
  ) {
    throw new Error("A valid agentId is required.");
  }

  const agent = getAgent(agentId);

  if (!agent || !agent.enabled) {
    throw new Error("Agent is unavailable.");
  }

  return agent;
}

function hasExplicitScreenplayCostApproval(env) {
  const raw = env?.SCREENPLAY_MAX_COST_USD;

  if (
    raw === undefined ||
    raw === null ||
    String(raw).trim() === ""
  ) {
    return false;
  }

  const amount = Number(raw);

  return (
    Number.isFinite(amount) &&
    amount > 0 &&
    amount <= 10
  );
}

function hasExplicitSubtitleTranslationCostApproval(env) {
  const raw = env?.SUBTITLE_TRANSLATION_MAX_COST_USD;

  if (
    raw === undefined ||
    raw === null ||
    String(raw).trim() === ""
  ) {
    return false;
  }

  const amount = Number(raw);

  return (
    Number.isFinite(amount) &&
    amount > 0 &&
    amount <= 1
  );
}

export async function runAgentTask({
  db,
  env,
  taskId,
  agentId
} = {}) {
  validateDatabase(db);

  const agent = validateAgent(agentId);

  const existingTask = await getAgentTask({
    db,
    taskId
  });

  if (!existingTask) {
    return {
      executed: false,
      reason: "task_not_found",
      task: null
    };
  }

  if (existingTask.agentId !== agent.id) {
    return {
      executed: false,
      reason: "agent_mismatch",
      task: existingTask
    };
  }

  if (existingTask.status !== "queued") {
    return {
      executed: false,
      reason: "task_not_queued",
      task: existingTask
    };
  }

  const handler = TASK_HANDLERS[existingTask.taskType];

  if (!handler) {
    return {
      executed: false,
      reason: "unsupported_task_type",
      task: existingTask
    };
  }

  if (handler.agentId !== agent.id) {
    return {
      executed: false,
      reason: "agent_not_allowed_for_task",
      task: existingTask
    };
  }

  // Only trusted server-side configuration can approve restricted AI costs.
  // Request-body data and task input are never accepted as owner approval.
  const ownerApproved =
    (
      existingTask.taskType === "episode_screenplay_generate" &&
      hasExplicitScreenplayCostApproval(env)
    ) ||
    (
      existingTask.taskType === "episode_subtitle_translation_create" &&
      hasExplicitSubtitleTranslationCostApproval(env)
    );

  const authorization = authorizeAgentTaskExecution({
    taskType: existingTask.taskType,
    agentId: agent.id,
    ownerApproved
  });

  if (!authorization.allowed) {
    return {
      executed: false,
      reason: authorization.reason,
      authorization,
      task: existingTask
    };
  }

  // Server-side opt-in only. The durable executor is dispatched before the
  // legacy claim so a task can never be claimed by both execution paths.
  if (env?.DURABLE_AGENT_EXECUTOR_ENABLED === "true") {
    return runAllowlistedDurableAgentTask({
      db,
      env,
      taskId,
      agentId: agent.id,
      loadTask: getAgentTask,
      handlers: DURABLE_OBSERVER_HANDLERS
    });
  }

  const claim = await claimAgentTask({
    db,
    taskId,
    agentId: agent.id
  });

  if (!claim.claimed) {
    return {
      executed: false,
      reason: "task_not_claimable",
      task: claim.task
    };
  }

  try {
    const outputData = await handler.execute({
      db,
      env,
      task: claim.task
    });

    if (existingTask.taskType === "episode_outline_draft") {
      const validation = validateEpisodeOutline(outputData);

      if (!validation.valid) {
        throw new Error("Episode outline validation failed.");
      }

      await enqueueDeterministicScreenplay({
        db,
        outlineTask: claim.task,
        outline: outputData
      });
    }

    const screenplayTaskTypes = [
      "episode_screenplay_generate",
      "episode_screenplay_template_draft"
    ];

    if (screenplayTaskTypes.includes(existingTask.taskType)) {
      const validation = validateEpisodeScreenplay(outputData);

      if (!validation.valid) {
        throw new Error("Episode screenplay validation failed.");
      }

      await enqueueProductionShotPlan({
        db,
        screenplayTask: claim.task
      });

      await enqueueEpisodeSubtitles({
        db,
        screenplayTask: claim.task,
        screenplay: outputData
      });
    }

    if (existingTask.taskType === "episode_shot_plan_create") {
      await enqueueVisualProductionPack({
        db,
        shotPlanTask: claim.task
      });
    }

    if (existingTask.taskType === "episode_visual_pack_create") {
      await enqueueVisualExecutionPlan({
        db,
        visualPackTask: claim.task
      });
    }

    const completed = await completeAgentTask({
      db,
      taskId,
      agentId: agent.id,
      outputData
    });

    return {
      executed: true,
      task: completed.task
    };
  } catch {
    try {
      const failed = await failAgentTask({
        db,
        taskId,
        agentId: agent.id,
        errorMessage: "Task execution failed."
      });

      return {
        executed: false,
        failed: true,
        reason: "task_execution_failed",
        task: failed.task
      };
    } catch {
      return {
        executed: false,
        failed: true,
        reason: "task_failure_recording_failed",
        taskId
      };
    }
  }
}


/**
 * Creates the trusted server-side executor used by the durable Queue consumer.
 * The returned closure exposes task identity only; handlers and task loading
 * remain private to this module and the durable executor's fixed allowlist.
 */
export function createTrustedDurableQueueTaskExecutor({
  db,
  env,
  clock = () => new Date().toISOString()
} = {}) {
  validateDatabase(db);
  if (typeof clock !== "function") {
    throw new Error("A trusted clock function is required.");
  }

  return async ({ taskId, agentId, signal } = {}) => {
    if (!Number.isSafeInteger(taskId) || taskId < 1) {
      throw new Error("A valid taskId is required.");
    }
    if (typeof agentId !== "string" || !agentId.trim()) {
      throw new Error("A valid agentId is required.");
    }

    const now = clock();
    if (typeof now !== "string" || !Number.isFinite(Date.parse(now))) {
      throw new Error("The trusted clock must return a valid timestamp.");
    }

    return runAllowlistedDurableAgentTask({
      db,
      env,
      taskId,
      agentId: agentId.trim(),
      loadTask: getAgentTask,
      handlers: DURABLE_OBSERVER_HANDLERS,
      now,
      clock,
      signal
    });
  };
}


/**
 * Runs one trusted, bounded durable-task recovery pass.
 *
 * Preview is the default and remains read-only. Mutating recovery and
 * allowlisted retry execution require an explicit mode="recover" call.
 * Task loading and handler authority stay inside this module; callers cannot
 * inject replacement executors or expand the private durable allowlist.
 *
 * This function is intentionally not wired to HTTP, Queue, Cron, or a Worker
 * entrypoint. A caller must explicitly invoke it for each pass.
 */
export async function runTrustedDurableTaskRecoveryPass({
  db,
  env,
  now = Date.now(),
  limit = 10,
  mode = "preview",
  clock = () => Date.now()
} = {}) {
  validateDatabase(db);
  if (typeof clock !== "function") {
    throw new Error("A trusted clock function is required.");
  }

  return runDurableTaskRecoveryPass({
    db,
    env,
    now,
    limit,
    mode,
    clock,
    loadTask: getAgentTaskForRecovery,
    handlers: DURABLE_OBSERVER_HANDLERS
  });
}
