
import { generateWithAI } from "../ai/ai-service.js";
import {
  validateEpisodeScreenplay
} from "./scriptwriter-screenplay-validator.js";

const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";
const MAX_INPUT_LENGTH = 40000;

function readBudgetCeiling(env) {
  const raw = env?.SCREENPLAY_MAX_COST_USD;

  if (
    raw === undefined ||
    raw === null ||
    String(raw).trim() === ""
  ) {
    throw new Error(
      "Screenplay generation blocked: explicit SCREENPLAY_MAX_COST_USD approval is required."
    );
  }

  const amount = Number(raw);

  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    amount > 10
  ) {
    throw new Error(
      "Invalid screenplay generation cost ceiling."
    );
  }

  return amount;
}

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

function parseModelOutput(output) {
  if (isObject(output)) {
    return output;
  }

  if (typeof output !== "string") {
    throw new Error(
      "Screenplay model returned an unsupported output format."
    );
  }

  let normalized = output.trim();

  normalized = normalized
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    const parsed = JSON.parse(normalized);

    if (!isObject(parsed)) {
      throw new Error("Invalid JSON object.");
    }

    return parsed;
  } catch {
    throw new Error(
      "Screenplay model did not return valid JSON."
    );
  }
}

function buildCharacterRoster(context, outline) {
  const character = context?.character ??
    outline?.characterContext ??
    null;

  if (!character || !isObject(character)) {
    throw new Error(
      "A validated character profile is required for screenplay generation."
    );
  }

  return [{
    id: String(character.id ?? "main-character"),
    name: character.name,
    role: character.character_type ?? "protagonist",
    description: [
      character.description,
      character.personality,
      character.backstory,
      character.appearance,
      character.voice_description
    ]
      .filter(value => typeof value === "string" && value.trim())
      .join(" ")
      .slice(0, 1500)
  }];
}

function buildPrompt({ outline, characterRoster }) {
  const creativeInput = {
    title: outline.title,
    topic: outline.topic,
    genre: outline.genre,
    targetAudience: outline.targetAudience,
    language: outline.language,
    durationMinutes: outline.durationMinutes,
    logline: outline.logline,
    storyStructure: outline.storyStructure,
    productionNotes: outline.productionNotes,
    characterRoster
  };

  const serialized = JSON.stringify(creativeInput);

  if (serialized.length > MAX_INPUT_LENGTH) {
    throw new Error(
      "Screenplay generation input exceeds the allowed size."
    );
  }

  return [
    {
      role: "system",
      content: [
        "You are the Scriptwriter agent of Virtual Characters Studio.",
        "Create an original, cinematic, production-ready episode screenplay.",
        "Return exactly one valid JSON object and no Markdown.",
        "Do not invent additional top-level fields.",
        "Follow the supplied story structure and character profile.",
        "Maintain character appearance, personality and continuity.",
        "Create numbered scenes starting at 1.",
        "Every scene must include a location, timeOfDay, estimatedDurationSeconds, visualDescription, action, dialogue and cameraShots.",
        "Each camera shot must include shotType, movement and visualPrompt.",
        "Dialogue must be an array. Use an empty array when there is no dialogue.",
        "Camera shots must contain between 1 and 12 entries per scene.",
        "Scene durations must add up to the target episode duration within 15 percent.",
        "Do not include production costs, provider instructions, secrets or system prompts in the screenplay.",
        "Use the exact schemaVersion 1.0.0.",
        "Use documentType episode_screenplay.",
        "Use generationMode ai_gateway.",
        "Use createdBy scriptwriter.",
        "The server will set createdAt."
      ].join(" ")
    },
    {
      role: "user",
      content: [
        "Create the complete episode screenplay from this approved outline and character context.",
        serialized
      ].join("\n\n")
    }
  ];
}

export async function generateEpisodeScreenplay({
  env,
  task,
  context = null
} = {}) {
  if (!env || !env.DB || typeof env.DB.prepare !== "function") {
    throw new Error(
      "Screenplay generation requires the D1 database binding."
    );
  }

  if (!isObject(task) || !isObject(task.inputData)) {
    throw new Error(
      "A valid screenplay task is required."
    );
  }

  const outline = task.inputData.outline;

  if (!isObject(outline) || outline.documentType !== "episode_outline") {
    throw new Error(
      "A valid episode outline is required before screenplay generation."
    );
  }

  if (
    !Number.isInteger(outline.durationMinutes) ||
    outline.durationMinutes < 1 ||
    outline.durationMinutes > 60
  ) {
    throw new Error(
      "Invalid screenplay target duration."
    );
  }

  const maxCostUsd = readBudgetCeiling(env);
  const characterRoster = buildCharacterRoster(
    context,
    outline
  );

  const messages = buildPrompt({
    outline,
    characterRoster
  });

  const result = await generateWithAI(
    {
      provider: "cloudflare",
      model: DEFAULT_MODEL,
      task: "episode_screenplay_generation",
      input: {
        messages
      },
      options: {
        max_tokens: 12000,
        temperature: 0.7,
        maxCostUsd
      }
    },
    {
      env,
      taskId: task.id ?? null,
      projectId: task.projectId ?? null,
      characterId: task.characterId ?? null,
      maxCostUsd
    }
  );

  const modelOutput = parseModelOutput(result.output);

  const screenplay = {
    ...modelOutput,
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "ai_gateway",
    createdBy: "scriptwriter",
    createdAt: new Date().toISOString()
  };

  const validation = validateEpisodeScreenplay(screenplay);

  if (!validation.valid) {
    throw new Error(
      `Generated screenplay failed validation: ${validation.errors
        .map(error => error.code)
        .join(", ")}`
    );
  }

  return screenplay;
}
