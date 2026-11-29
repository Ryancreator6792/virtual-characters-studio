
import { resolveImageProvider } from "./image-provider-registry.js";

function decodeBase64Image(base64) {
  if (typeof base64 !== "string" || !base64.length) {
    throw new Error("Image generation returned an empty image.");
  }

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes;
}

export async function generateCharacterPortrait(
  env,
  prompt,
  providerId = "cloudflare_flux"
) {
  // Independent cost protection.
  // This check must remain before provider resolution or AI execution.
  if (env?.IMAGE_GENERATION_ENABLED !== "true") {
    throw new Error(
      "Image generation is disabled. Explicit owner approval is required."
    );
  }

  // Resolve the provider from the central registry.
  const provider = resolveImageProvider(env, providerId);

  if (provider.adapter !== "cloudflare") {
    throw new Error(
      `Unsupported image adapter: ${provider.adapter}`
    );
  }

  if (typeof prompt !== "string" || prompt.trim().length < 20) {
    throw new Error("A detailed image prompt is required.");
  }

  const form = new FormData();

  form.set("prompt", prompt.trim());
  form.set("width", String(provider.capabilities.width));
  form.set("height", String(provider.capabilities.height));
  form.set("guidance", "4");

  const request = new Response(form);

  const result = await env.AI.run(provider.model, {
    multipart: {
      body: request.body,
      contentType: request.headers.get("content-type")
    }
  });

  if (!result?.image) {
    throw new Error("Image generation failed.");
  }

  return {
    provider: provider.id,
    model: provider.model,
    image: decodeBase64Image(result.image),
    usage: result.usage ?? null
  };
}
