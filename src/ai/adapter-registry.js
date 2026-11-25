
const adapters = new Map();

export function registerAdapter(providerId, adapter) {
  if (!providerId || typeof providerId !== "string") {
    throw new Error("A valid provider ID is required");
  }

  if (!adapter || typeof adapter.generate !== "function") {
    throw new Error(
      "Adapter must implement a generate function"
    );
  }

  adapters.set(providerId, adapter);

  return true;
}

export function getAdapter(providerId) {
  return adapters.get(providerId) ?? null;
}

export function listRegisteredAdapters() {
  return Array.from(adapters.keys());
}

export function removeAdapter(providerId) {
  return adapters.delete(providerId);
}
