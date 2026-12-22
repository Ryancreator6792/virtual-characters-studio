
export const mockAdapter = {
  async generate(request) {
    if (!request || !request.task) {
      throw new Error("Invalid mock AI request");
    }

    return {
      provider: "mock",
      model: "mock-model-v1",
      output: {
        message: "Mock AI execution successful.",
        task: request.task,
        input_received: request.input
      },
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        total_tokens: 0
      },
      status: "completed"
    };
  }
};
