
const CLOUDFLARE_PRICE_PER_1000_NEURONS = 0.011;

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

export function calculateEstimatedCost({
  provider,
  usage
}) {
  if (
    typeof provider !== "string" ||
    provider.trim() === ""
  ) {
    throw new Error("A valid AI provider is required");
  }

  if (!usage || typeof usage !== "object") {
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

  if (providerId === "cloudflare") {
    const neurons = safeNumber(usage.neurons);

    if (neurons === null) {
      return {
        estimatedCostUsd: null,
        currency: "USD",
        reason: "Cloudflare Neurons usage is unavailable"
      };
    }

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

  return {
    estimatedCostUsd: null,
    currency: "USD",
    reason: "Pricing is not configured for this provider"
  };
}
