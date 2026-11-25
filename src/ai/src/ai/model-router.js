
import {
  getProvider,
  listProviders
} from "./provider-registry.js";

export function selectProvider(providerId) {
  const provider = getProvider(providerId);

  if (!provider) {
    throw new Error(
      `Unknown AI provider: ${providerId}`
    );
  }

  if (!provider.enabled) {
    throw new Error(
      `AI provider is currently disabled: ${providerId}`
    );
  }

  return {
    id: providerId,
    name: provider.name,
    adapter: provider.adapter,
    secretBinding: provider.secretBinding
  };
}

export function getAvailableProviders() {
  return listProviders().filter(
    provider => provider.enabled
  );
}
