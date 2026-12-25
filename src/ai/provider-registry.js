
const providerDefinitions = {
  openai: {
    name: "OpenAI",
    adapter: "openai",
    secretBinding: "OPENAI_API_KEY",
    enabled: false
  },

  anthropic: {
    name: "Anthropic",
    adapter: "anthropic",
    secretBinding: "ANTHROPIC_API_KEY",
    enabled: false
  },

  google: {
    name: "Google AI",
    adapter: "google",
    secretBinding: "GOOGLE_API_KEY",
    enabled: false
  },

  cloudflare: {
    name: "Cloudflare AI",
    adapter: "cloudflare",
    secretBinding: null,
    enabled: true
  },

  mock: {
    name: "Mock AI (Test Only)",
    adapter: "mock",
    secretBinding: null,
    enabled: true
  }
};

export const PROVIDERS = Object.freeze(
  Object.fromEntries(
    Object.entries(providerDefinitions).map(
      ([id, provider]) => [
        id,
        Object.freeze({ ...provider })
      ]
    )
  )
);

export function normalizeProviderId(providerId) {
  if (typeof providerId !== "string") {
    return null;
  }

  const normalized = providerId.trim().toLowerCase();

  return normalized === "" ? null : normalized;
}

export function getProvider(providerId) {
  const id = normalizeProviderId(providerId);

  if (!id || !Object.hasOwn(PROVIDERS, id)) {
    return null;
  }

  return PROVIDERS[id];
}

export function listProviders() {
  return Object.entries(PROVIDERS).map(
    ([id, provider]) => ({
      id,
      name: provider.name,
      enabled: provider.enabled
    })
  );
}
