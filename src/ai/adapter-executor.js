
import { getAdapter } from "./adapter-registry.js";
import { validateAIResponse } from "./ai-contract.js";
import { isProviderNotAppliedError, ProviderNotAppliedError } from "./provider-outcome.js";

export async function executeAIRequest(request, context = {}) {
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

  if (
    !context ||
    typeof context !== "object" ||
    Array.isArray(context)
  ) {
    throw new Error("Invalid AI execution context");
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
    response = await adapter.generate(
      {
        ...request,
        provider: providerId
      },
      context
    );
  } catch (error) {
    const wrapped = new Error(
      `AI execution failed for ${providerId}: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error }
    );

    // Only an explicit trusted adapter classification may establish that
    // the provider did not apply the operation. All other failures remain
    // ambiguous and must retain their budget reservation.
    if (isProviderNotAppliedError(error)) {
      throw new ProviderNotAppliedError(wrapped.message, { cause: error });
    }

    throw wrapped;
  }

  const validated = validateAIResponse(response);

  if (
    typeof validated.provider !== "string" ||
    validated.provider.trim().toLowerCase() !== providerId
  ) {
    throw new Error(
      `AI adapter response provider does not match the selected provider: ${providerId}`
    );
  }

  if (
    typeof validated.model !== "string" ||
    validated.model.trim() === ""
  ) {
    throw new Error(
      "AI adapter response must include the resolved model identifier"
    );
  }

  if (
    typeof request.model === "string" &&
    request.model.trim() !== "" &&
    validated.model.trim() !== request.model.trim()
  ) {
    throw new Error(
      "AI adapter response model does not match the selected model"
    );
  }

  if (validated.status !== "completed") {
    throw new Error(
      "AI adapter response must have completed status"
    );
  }

  return {
    ...validated,
    provider: providerId,
    model: validated.model.trim()
  };
}
