
import { selectProvider } from "./model-router.js";
import { createAIRequest } from "./ai-contract.js";
import { executeAIRequest } from "./adapter-executor.js";

export async function generateWithAI(
  {
    provider,
    model = null,
    task,
    input,
    options = {},
    taskId = null,
    projectId = null,
    characterId = null
  },
  context = {}
) {
  const selectedProvider = selectProvider(provider);

  const request = createAIRequest({
    task,
    provider: selectedProvider.id,
    model,
    input,
    options
  });

  const result = await executeAIRequest(request, context);

  const db = context?.env?.DB;

  if (!db) {
    return {
      ...result,
      usage_record: {
        saved: false,
        reason: "Database binding unavailable"
      }
    };
  }

  const usage = result.usage ?? {};

  const promptTokens = Number(
    usage.prompt_tokens ?? usage.input_tokens ?? 0
  );

  const completionTokens = Number(
    usage.completion_tokens ?? usage.output_tokens ?? 0
  );

  const totalTokens = Number(
    usage.total_tokens ?? promptTokens + completionTokens
  );

  const neurons = Number(usage.neurons ?? 0);

  const validId = value =>
    Number.isInteger(value) && value > 0 ? value : null;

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
      validId(taskId),
      validId(projectId),
      validId(characterId),
      result.provider ?? selectedProvider.id,
      result.model ?? model ?? "unknown",
      Number.isFinite(promptTokens) ? promptTokens : 0,
      Number.isFinite(completionTokens) ? completionTokens : 0,
      Number.isFinite(totalTokens) ? totalTokens : 0,
      Number.isFinite(neurons) ? neurons : 0,
      null,
      result.status ?? "completed",
      JSON.stringify(usage)
    ).run();

    return {
      ...result,
      usage_record: {
        saved: true,
        id: saved.meta?.last_row_id ?? null
      }
    };
  } catch (error) {
    return {
      ...result,
      usage_record: {
        saved: false,
        error: error.message
      }
    };
  }
}
