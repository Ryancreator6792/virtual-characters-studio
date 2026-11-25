
import { getAdapter } from "./adapter-registry.js";
import { validateAIResponse } from "./ai-contract.js";

export async function executeAIRequest(request) {
  if (!request || typeof request !== "object") {
    throw new Error("A valid AI request is required");
  }

  if (!request.provider) {
    throw new Error("An AI provider must be specified");
  }

  const adapter = getAdapter(request.provider);

  if (!adapter) {
    throw new Error(
      `No adapter registered for provider: ${request.provider}`
    );
  }

  const response = await adapter.generate(request);

  return validateAIResponse(response);
}
