
export function createAIRequest({
  task,
  provider = null,
  model = null,
  input,
  options = {}
}) {
  if (
    typeof task !== "string" ||
    task.trim() === ""
  ) {
    throw new Error("A valid task is required");
  }

  if (input === undefined || input === null) {
    throw new Error("AI input is required");
  }

  if (
    provider !== null &&
    (typeof provider !== "string" || provider.trim() === "")
  ) {
    throw new Error("Invalid AI provider");
  }

  if (
    model !== null &&
    (typeof model !== "string" || model.trim() === "")
  ) {
    throw new Error("Invalid AI model");
  }

  if (
    !options ||
    typeof options !== "object" ||
    Array.isArray(options)
  ) {
    throw new Error("AI options must be an object");
  }

  return {
    task: task.trim(),
    provider: provider ? provider.trim().toLowerCase() : null,
    model: model ? model.trim() : null,
    input,
    options,
    createdAt: new Date().toISOString()
  };
}

export function validateAIResponse(response) {
  if (
    !response ||
    typeof response !== "object" ||
    Array.isArray(response)
  ) {
    throw new Error("Invalid AI response");
  }

  if (
    response.output === undefined ||
    response.output === null
  ) {
    throw new Error("AI response output is missing");
  }

  return {
    provider: response.provider ?? null,
    model: response.model ?? null,
    output: response.output,
    usage: response.usage ?? null,
    status: response.status ?? "completed"
  };
}
