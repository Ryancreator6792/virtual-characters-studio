
export const PROVIDERS = {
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
    enabled: false
  },

  mock: {
    name: "Mock AI (Test Only)",
    adapter: "mock",
    secretBinding: null,
    enabled: true
  }
};

export function getProvider(providerId) {
  return PROVIDERS[providerId] ?? null;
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

