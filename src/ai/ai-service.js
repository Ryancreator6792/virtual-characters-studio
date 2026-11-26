
import { selectProvider } from "./model-router.js";
import { createAIRequest } from "./ai-contract.js";
import { executeAIRequest } from "./adapter-executor.js";
import {
  logAIUsage,
  logAIUsageFailure
} from "./usage-logger.js";

export async function generateWithAI(
  {
    provider,
    model = null,
    task,
    input,
    options = {}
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

  try {
    if (context.forceFailure === true) {
      throw new Error("Simulated AI failure for logging test.");
    }

    const result = await executeAIRequest(
      request,
      context
    );

    const usageRecord = await logAIUsage({
      db: context?.env?.DB,
      result,
      taskId: context?.taskId ?? null,
      projectId: context?.projectId ?? null,
      characterId: context?.characterId ?? null
    });

    return {
      ...result,
      usage_record: usageRecord
    };
  } catch (error) {
    const failureRecord = await logAIUsageFailure({
      db: context?.env?.DB,
      provider: selectedProvider.id,
      model: model ?? "unknown",
      error,
      taskId: context?.taskId ?? null,
      projectId: context?.projectId ?? null,
      characterId: context?.characterId ?? null
    });

    throw new Error(
      `AI execution failed: ${
        error instanceof Error
          ? error.message
          : String(error)
      }. Usage log: ${
        failureRecord.saved
          ? "saved"
          : "not saved"
      }`
    );
  }
}
