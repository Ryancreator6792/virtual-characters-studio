
import {
  getProvider,
  listProviders,
  normalizeProviderId
} from "./provider-registry.js";

export function selectProvider(providerId) {
  const normalizedProviderId = normalizeProviderId(providerId);
  const provider = getProvider(normalizedProviderId);

  if (!provider) {
    throw new Error(
      `Unknown AI provider: ${String(providerId)}`
    );
  }

  if (!provider.enabled) {
    throw new Error(
      `AI provider is currently disabled: ${normalizedProviderId}`
    );
  }

  return Object.freeze({
    id: normalizedProviderId,
    name: provider.name,
    adapter: provider.adapter,
    secretBinding: provider.secretBinding
  });
}

export function getAvailableProviders() {
  return listProviders().filter(
    provider => provider.enabled
  );
}
