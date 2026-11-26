
import { selectProvider } from "./model-router.js";
import { createAIRequest } from "./ai-contract.js";
import { executeAIRequest } from "./adapter-executor.js";
import { logAIUsage } from "./usage-logger.js";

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
}
