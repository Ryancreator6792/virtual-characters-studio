const adapters = new Map();

function validateProviderId(providerId) {
  if (
    typeof providerId !== "string" ||
    providerId.trim() === ""
  ) {
    throw new Error("A valid provider ID is required");
  }

  return providerId.trim().toLowerCase();
}

export function registerAdapter(providerId, adapter) {
  const id = validateProviderId(providerId);

  if (
    !adapter ||
    typeof adapter !== "object" ||
    typeof adapter.generate !== "function"
  ) {
    throw new Error(
      "Adapter must implement a generate function"
    );
  }

  if (adapters.has(id)) {
    throw new Error(
      `Adapter is already registered: ${id}`
    );
  }

  // Capture the validated callable and preserve its original receiver.
  // Callers receive only this immutable contract, not the mutable source object.
  const generate = adapter.generate.bind(adapter);
  adapters.set(id, Object.freeze({ generate }));

  return true;
}

export function getAdapter(providerId) {
  const id = validateProviderId(providerId);

  return adapters.get(id) ?? null;
}

export function listRegisteredAdapters() {
  return Array.from(adapters.keys()).sort();
}

export function removeAdapter(providerId) {
  const id = validateProviderId(providerId);

  return adapters.delete(id);
}

export function hasAdapter(providerId) {
  const id = validateProviderId(providerId);

  return adapters.has(id);
}
