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

function isProviderEnabled(provider, env) {
  if (provider.id === "cloudflare_flux") {
    return env?.IMAGE_PROVIDER_CLOUDFLARE_FLUX_ENABLED === "true";
  }

  return provider.enabled === true;
}

export function getImageProvider(providerId, env = {}) {
  const provider = IMAGE_PROVIDERS[providerId];

  if (!provider) {
    return null;
  }

  return {
    ...provider,
    enabled: isProviderEnabled(provider, env)
  };
}

export function listImageProviders(env = {}) {
  return Object.values(IMAGE_PROVIDERS).map(provider => ({
    id: provider.id,
    name: provider.name,
    adapter: provider.adapter,
    enabled: isProviderEnabled(provider, env),
    billingType: provider.billingType,
    capabilities: provider.capabilities
  }));
}

export function resolveImageProvider(env, providerId) {
  const provider = getImageProvider(providerId, env);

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
