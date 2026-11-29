
const IMAGE_MODEL = "@cf/black-forest-labs/flux-2-klein-9b";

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

export async function generateCharacterPortrait(env, prompt) {
  // Independent cost protection.
  // The paid model cannot run unless explicitly enabled.
  if (env?.IMAGE_GENERATION_ENABLED !== "true") {
    throw new Error(
      "Image generation is disabled. Explicit owner approval is required."
    );
  }

  if (!env?.AI || typeof env.AI.run !== "function") {
    throw new Error("Cloudflare AI binding is unavailable.");
  }

  if (typeof prompt !== "string" || prompt.trim().length < 20) {
    throw new Error("A detailed image prompt is required.");
  }

  const form = new FormData();

  form.set("prompt", prompt.trim());
  form.set("width", "1024");
  form.set("height", "1024");
  form.set("guidance", "4");

  const request = new Response(form);

  const result = await env.AI.run(IMAGE_MODEL, {
    multipart: {
      body: request.body,
      contentType: request.headers.get("content-type")
    }
  });

  if (!result?.image) {
    throw new Error("Image generation failed.");
  }

  return {
    model: IMAGE_MODEL,
    image: decodeBase64Image(result.image),
    usage: result.usage ?? null
  };
}
