
import { cloudflareImageAdapter } from "./image-adapters/cloudflare-image-adapter.js";

const IMAGE_ADAPTERS = new Map();

function normalizeAdapterId(adapterId) {
  if (
    typeof adapterId !== "string" ||
    !adapterId.trim()
  ) {
    throw new Error("A valid image adapter ID is required.");
  }

  return adapterId.trim().toLowerCase();
}

export function registerImageAdapter(adapter) {
  if (
    !adapter ||
    typeof adapter !== "object" ||
    typeof adapter.generate !== "function"
  ) {
    throw new Error(
      "Image adapter must implement a generate function."
    );
  }

  const id = normalizeAdapterId(adapter.id);

  if (IMAGE_ADAPTERS.has(id)) {
    throw new Error(
      `Image adapter is already registered: ${id}`
    );
  }

  IMAGE_ADAPTERS.set(id, adapter);

  return true;
}

export function getImageAdapter(adapterId) {
  const id = normalizeAdapterId(adapterId);

  return IMAGE_ADAPTERS.get(id) ?? null;
}

export function hasImageAdapter(adapterId) {
  const id = normalizeAdapterId(adapterId);

  return IMAGE_ADAPTERS.has(id);
}

export function listImageAdapters() {
  return Array.from(IMAGE_ADAPTERS.keys()).sort();
}

// Register the built-in Cloudflare adapter.
registerImageAdapter(cloudflareImageAdapter);

export async function executeImageAdapter({
  env,
  provider,
  prompt
}) {
  if (!env || typeof env !== "object") {
    throw new Error("A valid execution environment is required.");
  }

  if (!provider || typeof provider !== "object") {
    throw new Error("A valid image provider is required.");
  }

  // Independent cost protection must remain enabled.
  if (env.IMAGE_GENERATION_ENABLED !== "true") {
    throw new Error(
      "Image generation is disabled. Explicit owner approval is required."
    );
  }

  const adapter = getImageAdapter(provider.adapter);

  if (!adapter) {
    throw new Error(
      `No image adapter registered for: ${provider.adapter}`
    );
  }

  const result = await adapter.generate({
    env,
    provider,
    prompt
  });

  if (
    !result ||
    !(result.image instanceof Uint8Array)
  ) {
    throw new Error(
      "Image adapter returned an invalid image result."
    );
  }

  return result;
}
