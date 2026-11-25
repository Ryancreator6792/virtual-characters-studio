
export function createAIRequest({
  task,
  provider = null,
  model = null,
  input,
  options = {}
}) {
  if (!task || typeof task !== "string") {
    throw new Error("A valid task is required");
  }

  if (input === undefined || input === null) {
    throw new Error("AI input is required");
  }

  return {
    task,
    provider,
    model,
    input,
    options,
    createdAt: new Date().toISOString()
  };
}

export function validateAIResponse(response) {
  if (!response || typeof response !== "object") {
    throw new Error("Invalid AI response");
  }

  return {
    provider: response.provider ?? null,
    model: response.model ?? null,
    output: response.output ?? null,
    usage: response.usage ?? null,
    status: response.status ?? "completed"
  };
}
