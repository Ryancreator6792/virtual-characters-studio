
import { cloudflareImageAdapter } from "./image-adapters/cloudflare-image-adapter.js";

const IMAGE_ADAPTERS = new Map([
  ["cloudflare", cloudflareImageAdapter]
]);

export function getImageAdapter(adapterId) {
  if (typeof adapterId !== "string" || !adapterId.trim()) {
    throw new Error("A valid image adapter ID is required.");
  }

  return IMAGE_ADAPTERS.get(adapterId.trim().toLowerCase()) ?? null;
}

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

  if (!result || !result.image) {
    throw new Error("Image adapter returned an invalid result.");
  }

  return result;
}
