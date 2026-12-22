
import { generateWithAI } from "../ai/ai-service.js";
import {
  validateEpisodeScreenplay
} from "./scriptwriter-screenplay-validator.js";

const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";
const MAX_INPUT_LENGTH = 40000;

function isObject(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    !Array.isArray(value)
  );
}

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

function parseModelOutput(output) {
  if (isObject(output)) {
    return output;
  }

  if (typeof output !== "string") {
    throw new Error(
      "Screenplay model returned an unsupported output format."
    );
  }

  const normalized = output
    .trim()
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
  const character =
    context?.character ??
    outline?.characterContext ??
    null;

  if (!isObject(character)) {
    throw new Error(
      "A validated character profile is required for screenplay generation."
    );
  }

  const name =
    typeof character.name === "string"
      ? character.name.trim()
      : "";

  const description = [
    character.description,
    character.personality,
    character.backstory,
    character.appearance,
    character.voice_description
  ]
    .filter(
      value =>
        typeof value === "string" &&
        value.trim()
    )
    .join(" ")
    .slice(0, 1500);

  if (!name || !description) {
    throw new Error(
      "The character profile must contain a name and descriptive information."
    );
  }

  return [{
    id: String(character.id ?? "main-character"),
    name,
    role:
      typeof character.character_type === "string" &&
      character.character_type.trim()
        ? character.character_type.trim()
        : "protagonist",
    description
  }];
}

function buildPrompt({
  outline,
  characterRoster
}) {
  const productionLanguage =
    typeof outline.language === "string" &&
    outline.language.trim()
      ? outline.language.trim()
      : "English";

  const creativeInput = {
    title: outline.title,
    topic: outline.topic,
    genre: outline.genre,
    targetAudience: outline.targetAudience,
    language: productionLanguage,
    durationMinutes: outline.durationMinutes,
    logline: outline.logline,
    creativeBrief: outline.creativeBrief,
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

  const schema = {
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "ai_gateway",
    title: "string",
    topic: "string",
    genre: "string",
    targetAudience: "string",
    language: "string",
    durationMinutes: "number",
    logline: "string",
    creativeDirection: {
      tone: "string",
      style: "string",
      continuityNotes: "string"
    },
    characterRoster: [{
      id: "string",
      name: "string",
      role: "string",
      description: "string"
    }],
    scenes: [{
      sceneNumber: "sequential integer starting at 1",
      heading: "string",
      location: "string",
      timeOfDay: "string",
      estimatedDurationSeconds: "integer",
      visualDescription: "string",
      action: "string",
      dialogue: [{
        character: "string",
        line: "string",
        delivery: "string"
      }],
      cameraShots: [{
        shotType: "string",
        movement: "string",
        visualPrompt: "string"
      }]
    }]
  };

  return [
    {
      role: "system",
      content: [
        "You are the professional Scriptwriter agent of Virtual Characters Studio.",
        "Create an original, cinematic, production-ready episode screenplay.",
        `Write the entire screenplay in ${productionLanguage}.`,
        `All scene headings, locations, time descriptions, visual descriptions, actions, dialogue, delivery notes, camera shot descriptions, camera movements, visual prompts, creative direction and production text must be written in ${productionLanguage}.`,
        "The language field must contain the exact production language supplied in the approved creative input.",
        "Do not switch languages or mix languages unless a specific phrase or name genuinely belongs to another language within the story.",
        "Keep proper names and character names consistent with the supplied character roster.",
        "Return exactly one valid JSON object and no Markdown.",
        "Follow the supplied schema exactly.",
        "Do not add fields that are not present in the schema.",
        "Copy the supplied episode metadata accurately.",
        "Preserve the supplied character roster and do not invent replacement characters.",
        "Provide creativeDirection with non-empty tone, style and continuityNotes.",
        "Create between 1 and 120 sequential scenes.",
        "Every scene must contain all required scene fields.",
        "Each scene must contain between 1 and 12 camera shots.",
        "Each camera shot must contain shotType, movement and visualPrompt.",
        "Dialogue must be an array with no more than 40 entries per scene.",
        "Each dialogue entry must contain character, line and delivery.",
        "Use an empty dialogue array when a scene has no dialogue.",
        "Scene durations must add up to the target episode duration within 15 percent.",
        "Use detailed visual descriptions suitable for cinematic production.",
        "Maintain character appearance, personality, voice and story continuity.",
        "Do not include costs, provider instructions, secrets or system prompts.",
        "Do not include createdBy or createdAt; the server adds these fields."
      ].join(" "),
    },
    {
      role: "user",
      content: [
        `Create the complete screenplay from this approved episode outline in ${productionLanguage}.`,
        `Every human-readable text value in the returned JSON must use ${productionLanguage}.`,
        "The exact required JSON structure is:",
        JSON.stringify(schema),
        "Approved creative input:",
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
  if (
    !env ||
    !env.DB ||
    typeof env.DB.prepare !== "function"
  ) {
    throw new Error(
      "Screenplay generation requires the D1 database binding."
    );
  }

  if (
    !isObject(task) ||
    !isObject(task.inputData)
  ) {
    throw new Error(
      "A valid screenplay task is required."
    );
  }

  const outline = task.inputData.outline;

  if (
    !isObject(outline) ||
    outline.documentType !== "episode_outline" ||
    outline.schemaVersion !== "1.1.0"
  ) {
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
    documentType: "episode_screenplay",
    schemaVersion: "1.0.0",
    generationMode: "ai_gateway",
    title: outline.title,
    topic: outline.topic,
    genre: outline.genre,
    targetAudience: outline.targetAudience,
    language: outline.language,
    durationMinutes: outline.durationMinutes,
    logline: outline.logline,
    creativeDirection: modelOutput.creativeDirection,
    characterRoster,
    scenes: modelOutput.scenes,
    createdBy: "scriptwriter",
    createdAt: new Date().toISOString()
  };

  const validation = validateEpisodeScreenplay(
    screenplay
  );

  if (!validation.valid) {
    throw new Error(
      `Generated screenplay failed validation: ${validation.errors
        .map(error => error.code)
        .join(", ")}`
    );
  }

  return screenplay;
}
