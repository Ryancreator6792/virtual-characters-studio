const modelDefinitions = [
  {
    id: "@cf/zai-org/glm-4.7-flash",
    provider: "cloudflare",
    capabilities: ["text-generation"],
    enabled: true,
    default: true
  },
  {
    id: "mock-model-v1",
    provider: "mock",
    capabilities: ["text-generation"],
    enabled: true,
    default: true
  }
];

export const MODEL_CATALOG = Object.freeze(
  modelDefinitions.map((model) => Object.freeze({
    ...model,
    capabilities: Object.freeze([...model.capabilities])
  }))
);

function normalizeProviderIdentifier(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("A valid provider ID is required");
  }

  return value.trim().toLowerCase();
}

function normalizeModelIdentifier(value) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error("A valid model ID is required");
  }

  // Model identifiers are provider-defined opaque values. Preserve case.
  return value.trim();
}

function normalizeCapabilities(capabilities) {
  if (capabilities === undefined) {
    return [];
  }

  if (
    !Array.isArray(capabilities) ||
    capabilities.some((capability) =>
      typeof capability !== "string" || capability.trim() === ""
    )
  ) {
    throw new Error("Required model capabilities must be non-empty strings");
  }

  return [...new Set(capabilities.map((capability) => capability.trim().toLowerCase()))];
}

export function getModel(modelId) {
  if (typeof modelId !== "string" || modelId.trim() === "") {
    return null;
  }

  const normalized = modelId.trim();

  return MODEL_CATALOG.find(
    (model) => model.id === normalized
  ) ?? null;
}

export function listModels({ provider = null, enabledOnly = false } = {}) {
  const normalizedProvider = provider === null
    ? null
    : normalizeProviderIdentifier(provider);

  return MODEL_CATALOG.filter((model) =>
    (normalizedProvider === null || model.provider === normalizedProvider) &&
    (!enabledOnly || model.enabled)
  );
}

export function selectModel({
  provider,
  model = null,
  requiredCapabilities = []
} = {}, providerLookup) {
  const providerId = normalizeProviderIdentifier(provider);

  if (typeof providerLookup !== "function") {
    throw new Error("A provider eligibility lookup is required");
  }

  const providerRecord = providerLookup(providerId);

  if (!providerRecord || providerRecord.enabled !== true) {
    throw new Error(`AI provider is currently disabled or unknown: ${providerId}`);
  }

  const normalizedModel = model === null
    ? null
    : normalizeModelIdentifier(model);
  const capabilities = normalizeCapabilities(requiredCapabilities);

  const candidates = listModels({
    provider: providerId,
    enabledOnly: true
  }).filter((entry) =>
    (normalizedModel === null
      ? entry.default === true
      : entry.id === normalizedModel) &&
    capabilities.every((capability) => entry.capabilities.includes(capability))
  );

  if (candidates.length === 0) {
    throw new Error("No enabled model satisfies the requested provider, model, and capabilities");
  }

  if (candidates.length > 1) {
    throw new Error("Model selection is ambiguous; specify an exact model ID");
  }

  const selected = candidates[0];

  return Object.freeze({
    id: selected.id,
    provider: selected.provider,
    capabilities: selected.capabilities
  });
}
