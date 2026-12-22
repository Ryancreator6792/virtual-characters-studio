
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

export const cloudflareImageAdapter = {
  id: "cloudflare",

  async generate({ env, provider, prompt }) {
    if (!env?.AI || typeof env.AI.run !== "function") {
      throw new Error("Cloudflare AI binding is unavailable.");
    }

    if (!provider?.model || !provider?.capabilities) {
      throw new Error("A valid image provider configuration is required.");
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
      throw new Error("Cloudflare image generation failed.");
    }

    return {
      provider: provider.id,
      adapter: "cloudflare",
      model: provider.model,
      image: decodeBase64Image(result.image),
      usage: result.usage ?? null
    };
  }
};
