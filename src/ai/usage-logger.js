
import { calculateEstimatedCost } from "./cost-calculator.js";

function safeNumber(value) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) && number >= 0
    ? number
    : 0;
}

function safeId(value) {
  return Number.isInteger(value) && value > 0
    ? value
    : null;
}

export async function logAIUsage({
  db,
  result,
  taskId = null,
  projectId = null,
  characterId = null
}) {
  if (!db) {
    return {
      saved: false,
      reason: "Database binding unavailable"
    };
  }

  if (!result || typeof result !== "object") {
    throw new Error("A valid AI result is required");
  }

  const provider = result.provider;
  const model = result.model;

  if (
    typeof provider !== "string" ||
    provider.trim() === "" ||
    typeof model !== "string" ||
    model.trim() === ""
  ) {
    throw new Error(
      "AI provider and model are required for usage logging"
    );
  }

  const usage = result.usage ?? {};

  const promptTokens = safeNumber(
    usage.prompt_tokens ?? usage.input_tokens
  );

  const completionTokens = safeNumber(
    usage.completion_tokens ?? usage.output_tokens
  );

  const totalTokens = safeNumber(
    usage.total_tokens ?? promptTokens + completionTokens
  );

  const neurons = safeNumber(usage.neurons);

  const cost = calculateEstimatedCost({
    provider,
    usage
  });

  try {
    const saved = await db.prepare(`
      INSERT INTO ai_usage (
        task_id,
        project_id,
        character_id,
        provider,
        model,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        neurons,
        estimated_cost_usd,
        status,
        usage_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      safeId(taskId),
      safeId(projectId),
      safeId(characterId),
      provider.trim(),
      model.trim(),
      promptTokens,
      completionTokens,
      totalTokens,
      neurons,
      cost.estimatedCostUsd,
      result.status ?? "completed",
      JSON.stringify({
        ...usage,
        cost_calculation: cost
      })
    ).run();

    return {
      saved: true,
      id: saved.meta?.last_row_id ?? null,
      estimated_cost_usd: cost.estimatedCostUsd,
      currency: cost.currency
    };
  } catch (error) {
    return {
      saved: false,
      error: error.message
    };
  }
}

export async function logAIUsageFailure({
  db,
  provider,
  model,
  error,
  taskId = null,
  projectId = null,
  characterId = null
}) {
  if (!db) {
    return {
      saved: false,
      reason: "Database binding unavailable"
    };
  }

  if (
    typeof provider !== "string" ||
    provider.trim() === ""
  ) {
    return {
      saved: false,
      reason: "A valid provider is required"
    };
  }

  const errorMessage =
    error instanceof Error
      ? error.message
      : String(error ?? "Unknown AI error");

  try {
    const saved = await db.prepare(`
      INSERT INTO ai_usage (
        task_id,
        project_id,
        character_id,
        provider,
        model,
        prompt_tokens,
        completion_tokens,
        total_tokens,
        neurons,
        estimated_cost_usd,
        status,
        usage_json
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      safeId(taskId),
      safeId(projectId),
      safeId(characterId),
      provider.trim(),
      typeof model === "string" && model.trim() !== ""
        ? model.trim()
        : "unknown",
      0,
      0,
      0,
      0,
      null,
      "failed",
      JSON.stringify({
        error: errorMessage
      })
    ).run();

    return {
      saved: true,
      status: "failed",
      id: saved.meta?.last_row_id ?? null
    };
  } catch (saveError) {
    return {
      saved: false,
      error: saveError.message
    };
  }
}
