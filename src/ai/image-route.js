import {
  createCharacterPortraitJob
} from "./image-job-service.js";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function isAuthorized(request, env) {
  const token = env?.ADMIN_API_TOKEN;

  return Boolean(
    token &&
    request.headers.get("Authorization") === `Bearer ${token}`
  );
}

function errorStatus(error) {
  const message = error?.message || "";

  if (message === "Character not found.") return 404;

  if (
    message.includes("required") ||
    message.includes("must be") ||
    message.includes("Invalid")
  ) {
    return 400;
  }

  return 500;
}

/**
 * Backward-compatible portrait endpoint.
 *
 * This route only creates a queued Image Job. It never calls an image
 * provider directly. Processing remains the responsibility of the
 * canonical, separately authorized Image Job processor route.
 */
export async function handleCharacterPortrait(request, env, characterId) {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({ error: "Database is unavailable." }, 503);
  }

  try {
    const result = await createCharacterPortraitJob({
      db: env.DB,
      characterId,
      providerId: "cloudflare_flux"
    });

    return jsonResponse({
      success: true,
      created: result.created,
      duplicate: result.duplicate,
      job: result.job
    }, result.created ? 201 : 200);
  } catch (error) {
    const status = errorStatus(error);

    return jsonResponse({
      error: status === 500
        ? "Portrait job creation failed."
        : error.message,
      message: status === 500
        ? "An unexpected server error occurred."
        : undefined
    }, status);
  }
}
