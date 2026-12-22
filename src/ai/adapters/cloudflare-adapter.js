
const DEFAULT_MODEL = "@cf/zai-org/glm-4.7-flash";

export const cloudflareAdapter = {
  async generate(request, context = {}) {
    const env = context.env;

    if (!env || !env.AI || typeof env.AI.run !== "function") {
      throw new Error(
        "Cloudflare AI binding is not available"
      );
    }

    if (
      !request ||
      request.input === undefined ||
      request.input === null
    ) {
      throw new Error("Valid AI input is required");
    }

    const model = request.model || DEFAULT_MODEL;

    const messages = Array.isArray(request.input.messages)
      ? request.input.messages
      : [
          {
            role: "user",
            content:
              typeof request.input === "string"
                ? request.input
                : JSON.stringify(request.input)
          }
        ];

    const aiResponse = await env.AI.run(model, {
      ...request.options,
      messages
    });

    const output =
      aiResponse?.choices?.[0]?.message?.content ??
      aiResponse?.response ??
      aiResponse;

    return {
      provider: "cloudflare",
      model,
      output,
      usage: aiResponse?.usage ?? null,
      status: "completed"
    };
  }
};
