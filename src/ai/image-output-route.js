
import { getImageJob } from "./image-job-store.js";

const MAX_URL_LENGTH = 2048;

const ALLOWED_CONTENT_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif"
]);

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

function normalizeContentType(value, fallback) {
  if (
    typeof value === "string" &&
    ALLOWED_CONTENT_TYPES.has(value.toLowerCase())
  ) {
    return value.toLowerCase();
  }

  if (
    typeof fallback === "string" &&
    ALLOWED_CONTENT_TYPES.has(fallback.toLowerCase())
  ) {
    return fallback.toLowerCase();
  }

  return "image/png";
}

export async function handleImageOutputRoute(request, env) {
  const url = new URL(request.url);

  if (url.href.length > MAX_URL_LENGTH) {
    return jsonResponse({
      error: "Request URL is too long."
    }, 414);
  }

  const match = url.pathname.match(
    /^\/api\/image-jobs\/([1-9][0-9]*)\/output$/
  );

  if (!match) {
    return null;
  }

  if (request.method !== "GET") {
    return jsonResponse({
      error: "Method not allowed."
    }, 405);
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({
      error: "Unauthorized."
    }, 401);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Database is unavailable."
    }, 503);
  }

  if (
    !env?.IMAGE_STORAGE ||
    typeof env.IMAGE_STORAGE.get !== "function"
  ) {
    return jsonResponse({
      error: "Image storage is unavailable."
    }, 503);
  }

  try {
    const job = await getImageJob({
      db: env.DB,
      jobId: match[1]
    });

    if (!job) {
      return jsonResponse({
        error: "Image job not found."
      }, 404);
    }

    if (
      job.status !== "succeeded" ||
      typeof job.resultStorageKey !== "string" ||
      !job.resultStorageKey.trim()
    ) {
      return jsonResponse({
        error: "Image output is not available."
      }, 409);
    }

    const object = await env.IMAGE_STORAGE.get(
      job.resultStorageKey
    );

    if (!object || !object.body) {
      return jsonResponse({
        error: "Stored image was not found."
      }, 404);
    }

    const contentType = normalizeContentType(
      object.httpMetadata?.contentType,
      job.resultContentType
    );

    const headers = new Headers({
      "Content-Type": contentType,
      "Content-Disposition": `inline; filename="image-${job.id}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    });

    if (
      Number.isSafeInteger(object.size) &&
      object.size >= 0
    ) {
      headers.set("Content-Length", String(object.size));
    }

    return new Response(object.body, {
      status: 200,
      headers
    });
  } catch {
    return jsonResponse({
      error: "Image output could not be retrieved."
    }, 500);
  }
}
