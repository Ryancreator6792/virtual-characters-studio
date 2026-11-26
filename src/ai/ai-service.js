
import { selectProvider } from "./model-router.js";
import { createAIRequest } from "./ai-contract.js";
import { executeAIRequest } from "./adapter-executor.js";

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

  return await executeAIRequest(request, context);
}
