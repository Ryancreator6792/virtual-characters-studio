
const CLOUDFLARE_PRICE_PER_1000_NEURONS = 0.011;

const MODEL_TOKEN_PRICING = {
  "@cf/zai-org/glm-4.7-flash": {
    inputUsdPerMillionTokens: 0.06,
    outputUsdPerMillionTokens: 0.4
  }
};

function safeNumber(value) {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  const number = Number(value);

  if (!Number.isFinite(number) || number < 0) {
    return null;
  }

  return number;
}

function getTokenCount(usage, primary, fallback) {
  const value = usage[primary] ?? usage[fallback];
  return safeNumber(value);
}

export function calculateEstimatedCost({
  provider,
  model = null,
  usage
}) {
  if (
    typeof provider !== "string" ||
    provider.trim() === ""
  ) {
    throw new Error("A valid AI provider is required");
  }

  if (!usage || typeof usage !== "object" || Array.isArray(usage)) {
    return {
      estimatedCostUsd: null,
      currency: "USD",
      reason: "Usage information is unavailable"
    };
  }

  const providerId = provider.trim().toLowerCase();

  if (providerId === "mock") {
    return {
      estimatedCostUsd: 0,
      currency: "USD",
      billingUnit: "mock",
      reason: "Mock execution has no AI provider charge"
    };
  }

  if (providerId !== "cloudflare") {
    return {
      estimatedCostUsd: null,
      currency: "USD",
      reason: "Pricing is not configured for this provider"
    };
  }

  const neurons = safeNumber(usage.neurons);

  if (neurons !== null) {
    const estimatedCostUsd =
      neurons *
      CLOUDFLARE_PRICE_PER_1000_NEURONS /
      1000;

    return {
      estimatedCostUsd: Number(
        estimatedCostUsd.toFixed(10)
      ),
      currency: "USD",
      billingUnit: "neurons",
      neurons,
      ratePer1000Neurons:
        CLOUDFLARE_PRICE_PER_1000_NEURONS
    };
  }

  const pricing = MODEL_TOKEN_PRICING[model];

  if (!pricing) {
    return {
      estimatedCostUsd: null,
      currency: "USD",
      reason: "No verified pricing is configured for this Cloudflare model"
    };
  }

  const promptTokens = getTokenCount(
    usage,
    "prompt_tokens",
    "input_tokens"
  );

  const completionTokens = getTokenCount(
    usage,
    "completion_tokens",
    "output_tokens"
  );

  if (
    promptTokens === null ||
    completionTokens === null
  ) {
    return {
      estimatedCostUsd: null,
      currency: "USD",
      reason: "Reliable input and output token usage is unavailable"
    };
  }

  const inputCost =
    promptTokens *
    pricing.inputUsdPerMillionTokens /
    1_000_000;

  const outputCost =
    completionTokens *
    pricing.outputUsdPerMillionTokens /
    1_000_000;

  const estimatedCostUsd = inputCost + outputCost;

  return {
    estimatedCostUsd: Number(
      estimatedCostUsd.toFixed(10)
    ),
    currency: "USD",
    billingUnit: "tokens",
    model,
    promptTokens,
    completionTokens,
    inputCostUsd: Number(inputCost.toFixed(10)),
    outputCostUsd: Number(outputCost.toFixed(10)),
    inputUsdPerMillionTokens:
      pricing.inputUsdPerMillionTokens,
    outputUsdPerMillionTokens:
      pricing.outputUsdPerMillionTokens
  };
}
