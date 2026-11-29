const IMAGE_PROVIDERS = {
  cloudflare_flux: {
    id: "cloudflare_flux",
    name: "Cloudflare Flux",
    adapter: "cloudflare",
    model: "@cf/black-forest-labs/flux-2-klein-9b",
    binding: "AI",
    enabled: false,
    requiresExplicitActivation: true,
    billingType: "potentially-paid",
    capabilities: {
      imageGeneration: true,
      characterPortrait: true,
      width: 1024,
      height: 1024
    }
  }
};

export function getImageProvider(providerId) {
  return IMAGE_PROVIDERS[providerId] ?? null;
}

export function listImageProviders() {
  return Object.values(IMAGE_PROVIDERS).map(provider => ({
    id: provider.id,
    name: provider.name,
    adapter: provider.adapter,
    enabled: provider.enabled,
    billingType: provider.billingType,
    capabilities: provider.capabilities
  }));
}

export function resolveImageProvider(env, providerId) {
  const provider = getImageProvider(providerId);

  if (!provider) {
    throw new Error(`Unknown image provider: ${providerId}`);
  }

  if (!provider.enabled) {
    throw new Error(`Image provider is disabled: ${providerId}`);
  }

  if (
    provider.requiresExplicitActivation &&
    env?.IMAGE_GENERATION_ENABLED !== "true"
  ) {
    throw new Error(
      "Image generation requires explicit owner approval."
    );
  }

  if (
    provider.binding === "AI" &&
    (!env?.AI || typeof env.AI.run !== "function")
  ) {
    throw new Error("Cloudflare AI binding is unavailable.");
  }

  return {
    id: provider.id,
    name: provider.name,
    adapter: provider.adapter,
    model: provider.model,
    binding: provider.binding,
    capabilities: provider.capabilities
  };
}