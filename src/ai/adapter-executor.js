
import { getAdapter } from "./adapter-registry.js";
import { validateAIResponse } from "./ai-contract.js";

export async function executeAIRequest(request) {
  if (
    !request ||
    typeof request !== "object" ||
    Array.isArray(request)
  ) {
    throw new Error("A valid AI request is required");
  }

  if (
    typeof request.provider !== "string" ||
    request.provider.trim() === ""
  ) {
    throw new Error("An AI provider must be specified");
  }

  if (
    typeof request.task !== "string" ||
    request.task.trim() === ""
  ) {
    throw new Error("A valid AI task is required");
  }

  if (
    request.input === undefined ||
    request.input === null
  ) {
    throw new Error("AI input is required");
  }

  const providerId = request.provider.trim().toLowerCase();

  const adapter = getAdapter(providerId);

  if (!adapter) {
    throw new Error(
      `No adapter registered for provider: ${providerId}`
    );
  }

  let response;

  try {
    response = await adapter.generate({
      ...request,
      provider: providerId
    });
  } catch (error) {
    throw new Error(
      `AI execution failed for ${providerId}: ${error.message}`
    );
  }

  return validateAIResponse(response);
}
