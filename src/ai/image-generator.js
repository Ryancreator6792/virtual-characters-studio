
import { resolveImageProvider } from "./image-provider-registry.js";
import { executeImageAdapter } from "./image-adapter-executor.js";

export async function generateCharacterPortrait(
  env,
  prompt,
  providerId = "cloudflare_flux"
) {
  // Independent cost protection.
  if (env?.IMAGE_GENERATION_ENABLED !== "true") {
    throw new Error(
      "Image generation is disabled. Explicit owner approval is required."
    );
  }

  // Resolve and validate the provider centrally.
  const provider = resolveImageProvider(env, providerId);

  if (typeof prompt !== "string" || prompt.trim().length < 20) {
    throw new Error("A detailed image prompt is required.");
  }

  // Execute through the registered image adapter.
  const result = await executeImageAdapter({
    env,
    provider,
    prompt: prompt.trim()
  });

  if (!result?.image) {
    throw new Error("Image generation failed.");
  }

  return {
    provider: result.provider,
    model: result.model,
    image: result.image,
    usage: result.usage ?? null
  };
}
