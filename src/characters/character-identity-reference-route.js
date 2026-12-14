
import {
  buildStoredCharacterIdentityReference
} from "./character-identity-reference.js";

export async function handleCharacterIdentityReferenceRoute(
  request,
  env
) {
  const url = new URL(request.url);
  const match = url.pathname.match(
    /^\/api\/characters\/(\d+)\/identity-reference$/
  );

  if (!match) {
    return null;
  }

  if (request.method !== "GET") {
    return Response.json(
      { error: "Method not allowed." },
      {
        status: 405,
        headers: { Allow: "GET" }
      }
    );
  }

  const characterId = Number(match[1]);

  if (!Number.isSafeInteger(characterId) || characterId <= 0) {
    return Response.json(
      { error: "Invalid character ID." },
      { status: 400 }
    );
  }

  if (!env.ADMIN_API_TOKEN) {
    return Response.json(
      { error: "Admin API token is not configured." },
      { status: 503 }
    );
  }

  if (
    request.headers.get("Authorization") !==
    `Bearer ${env.ADMIN_API_TOKEN}`
  ) {
    return Response.json(
      { error: "Unauthorized." },
      { status: 401 }
    );
  }

  if (!env.DB) {
    return Response.json(
      { error: "Database is not configured." },
      { status: 503 }
    );
  }

  try {
    const character = await env.DB.prepare(`
      SELECT
        c.id,
        c.name,
        c.character_type,
        c.description,
        p.personality,
        p.backstory,
        p.appearance,
        p.voice_description,
        p.language,
        p.target_audience
      FROM characters c
      LEFT JOIN character_profiles p
        ON p.character_id = c.id
      WHERE c.id = ?
    `).bind(characterId).first();

    if (!character) {
      return Response.json(
        { error: "Character not found." },
        { status: 404 }
      );
    }

    const identityReference =
      buildStoredCharacterIdentityReference(character);

    return Response.json({
      success: true,
      identity_reference: identityReference
    });
  } catch {
    return Response.json(
      { error: "Unable to build character identity reference." },
      { status: 500 }
    );
  }
}
