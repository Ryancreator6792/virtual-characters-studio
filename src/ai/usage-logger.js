
import { calculateEstimatedCost } from "./cost-calculator.js";

function safeNumber(value) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const number = Number(value);

  return Number.isFinite(number) && number >= 0
    ? number
    : null;
}

function safeId(value) {
  return Number.isInteger(value) && value > 0
    ? value
    : null;
}

function getUsageMetrics(usage) {
  const source =
    usage &&
    typeof usage === "object" &&
    !Array.isArray(usage)
      ? usage
      : {};

  const promptTokens = safeNumber(
    source.prompt_tokens ?? source.input_tokens
  );

  const completionTokens = safeNumber(
    source.completion_tokens ?? source.output_tokens
  );

  const totalTokens = safeNumber(source.total_tokens) ??
    (
      promptTokens !== null &&
      completionTokens !== null
        ? promptTokens + completionTokens
        : null
    );

  const neurons = safeNumber(source.neurons);

  return {
    promptTokens,
    completionTokens,
    totalTokens,
    neurons
  };
}

export async function logAIUsage({
  db,
  result,
  taskId = null,
  projectId = null,
  characterId = null
}) {
  if (!db || typeof db.prepare !== "function") {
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

  const usage =
    result.usage &&
    typeof result.usage === "object" &&
    !Array.isArray(result.usage)
      ? result.usage
      : {};

  const metrics = getUsageMetrics(usage);

  const cost = calculateEstimatedCost({
    provider,
    model,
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
      metrics.promptTokens,
      metrics.completionTokens,
      metrics.totalTokens,
      metrics.neurons,
      cost.estimatedCostUsd,
      result.status ?? "completed",
      JSON.stringify({
        ...usage,
        cost_calculation: cost,
        usage_metrics_complete:
          metrics.promptTokens !== null &&
          metrics.completionTokens !== null,
        usage_available:
          Object.keys(usage).length > 0
      })
    ).run();

    return {
      saved: true,
      id: saved.meta?.last_row_id ?? null,
      estimated_cost_usd: cost.estimatedCostUsd,
      currency: cost.currency,
      usage_complete:
        metrics.promptTokens !== null &&
        metrics.completionTokens !== null,
      cost_calculation: cost
    };
  } catch (error) {
    return {
      saved: false,
      error: error instanceof Error
        ? error.message
        : String(error)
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
  if (!db || typeof db.prepare !== "function") {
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
      null,
      null,
      null,
      null,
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
      error: saveError instanceof Error
        ? saveError.message
        : String(saveError)
    };
  }
}
