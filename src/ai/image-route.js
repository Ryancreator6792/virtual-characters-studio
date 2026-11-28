
import { generateCharacterPortrait } from "./image-generator.js";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function isAuthorized(request, env) {
  const token = env?.ADMIN_API_TOKEN;

  if (!token) {
    return false;
  }

  return request.headers.get("Authorization") === `Bearer ${token}`;
}

function buildPortraitPrompt(character) {
  const appearance = character.appearance || "Create a distinctive and visually memorable appearance.";
  const personality = character.personality || "Confident, expressive and charismatic.";
  const description = character.description || "";
  const name = character.name || "Original fictional character";

  return `
Create an exceptionally beautiful, premium-quality cinematic portrait
of an original fictional character named ${name}.

CHARACTER DESCRIPTION:
${description}

PHYSICAL APPEARANCE:
${appearance}

PERSONALITY:
${personality}

VISUAL DIRECTION:
High-end Hollywood fantasy and science-fiction character concept art.
Extremely attractive and memorable facial features.
Beautifully detailed eyes, realistic skin texture and sophisticated hair.
Distinctive visual identity and carefully designed wardrobe.
Professional cinematic lighting, dramatic atmosphere and rich details.
Natural facial proportions, anatomically correct features.
Shoulders-up portrait, face clearly visible and centered.
Premium film production quality, photorealistic artistic finish.

IMPORTANT:
The character must have a recognizable and consistent appearance.
Create an original fictional design.
No text, no letters, no logos, no watermark.
`.trim();
}

export async function handleCharacterPortrait(request, env, characterId) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  // Cost protection: image generation stays disabled
  // until the owner explicitly enables it.
  if (env.IMAGE_GENERATION_ENABLED !== "true") {
    return jsonResponse({
      error: "Image generation is disabled.",
      message: "No paid image generation has been executed. Explicit activation is required."
    }, 503);
  }

  const id = Number(characterId);

  if (!Number.isSafeInteger(id) || id < 1) {
    return jsonResponse({ error: "Invalid character ID." }, 400);
  }

  if (!env.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({ error: "Database is unavailable." }, 503);
  }

  try {
    const character = await env.DB.prepare(`
      SELECT
        c.id,
        c.name,
        c.description,
        p.appearance,
        p.personality
      FROM characters c
      LEFT JOIN character_profiles p
        ON p.character_id = c.id
      WHERE c.id = ?
      LIMIT 1
    `).bind(id).first();

    if (!character) {
      return jsonResponse({ error: "Character not found." }, 404);
    }

    const prompt = buildPortraitPrompt(character);
    const result = await generateCharacterPortrait(env, prompt);

    return new Response(result.image, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
        "X-Image-Model": result.model
      }
    });
  } catch (error) {
    return jsonResponse({
      error: "Character portrait generation failed.",
      message: error?.message || "Unknown error."
    }, 502);
  }
}
