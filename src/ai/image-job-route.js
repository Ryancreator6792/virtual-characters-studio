
import {
  createCharacterPortraitJob,
  getCharacterPortraitJob,
  listCharacterPortraitJobs,
  cancelCharacterPortraitJob
} from "./image-job-service.js";

import {
  processImageJob
} from "./image-job-processor.js";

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

  return Boolean(
    token &&
    request.headers.get("Authorization") === `Bearer ${token}`
  );
}

function isPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function errorStatus(error) {
  const message = error?.message || "";

  if (
    message === "Image job not found." ||
    message === "Character not found."
  ) {
    return 404;
  }

  if (
    message.includes("transition") ||
    message.includes("conflict")
  ) {
    return 409;
  }

  if (
    message.includes("required") ||
    message.includes("must be") ||
    message.includes("Invalid") ||
    message.includes("exceeds") ||
    message.includes("plain object")
  ) {
    return 400;
  }

  return 500;
}

function handleError(error) {
  const status = errorStatus(error);

  return jsonResponse({
    error: status === 500
      ? "Image job operation failed."
      : error.message,
    message: status === 500
      ? "An unexpected server error occurred."
      : undefined
  }, status);
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function handleImageJobRoutes(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  const collectionPath = "/api/image-jobs";
  const collectionMatch = path === collectionPath;

  const processMatch = path.match(
    /^\/api\/image-jobs\/([1-9][0-9]*)\/process$/
  );

  const cancelMatch = path.match(
    /^\/api\/image-jobs\/([1-9][0-9]*)\/cancel$/
  );

  const jobMatch = path.match(
    /^\/api\/image-jobs\/([1-9][0-9]*)$/
  );

  if (
    !collectionMatch &&
    !processMatch &&
    !cancelMatch &&
    !jobMatch
  ) {
    return null;
  }

  if (!isAuthorized(request, env)) {
    return jsonResponse({ error: "Unauthorized." }, 401);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Database is unavailable."
    }, 503);
  }

  try {
    if (processMatch && method === "POST") {
      const result = await processImageJob({
        env,
        jobId: processMatch[1]
      });

      const statusCode =
        result.status === "conflict"
          ? 409
          : result.status === "failed"
            ? 502
            : 200;

      return jsonResponse({
        success: result.status === "succeeded",
        ...result
      }, statusCode);
    }

    if (collectionMatch && method === "POST") {
      const body = await readJson(request);

      if (!isPlainObject(body)) {
        return jsonResponse({
          error: "A valid JSON object is required."
        }, 400);
      }

      const result = await createCharacterPortraitJob({
        db: env.DB,
        characterId: body.characterId,
        providerId: body.providerId ?? "cloudflare_flux",
        modelId: body.modelId ?? null,
        idempotencyKey: body.idempotencyKey ?? null,
        metadata: body.metadata ?? null
      });

      return jsonResponse({
        success: true,
        created: result.created,
        duplicate: result.duplicate,
        job: result.job
      }, result.created ? 201 : 200);
    }

    if (collectionMatch && method === "GET") {
      const characterId = url.searchParams.has("characterId")
        ? url.searchParams.get("characterId")
        : null;

      const status = url.searchParams.get("status") || null;
      const limit = url.searchParams.get("limit") || 20;

      const jobs = await listCharacterPortraitJobs({
        db: env.DB,
        characterId,
        status,
        limit
      });

      return jsonResponse({
        success: true,
        total: jobs.length,
        jobs
      });
    }

    if (cancelMatch && method === "POST") {
      const result = await cancelCharacterPortraitJob({
        db: env.DB,
        jobId: cancelMatch[1]
      });

      return jsonResponse({
        success: true,
        ...result
      });
    }

    if (jobMatch && method === "GET") {
      const job = await getCharacterPortraitJob({
        db: env.DB,
        jobId: jobMatch[1]
      });

      if (!job) {
        return jsonResponse({
          error: "Image job not found."
        }, 404);
      }

      return jsonResponse({
        success: true,
        job
      });
    }

    return jsonResponse({
      error: "Method not allowed."
    }, 405);

  } catch (error) {
    return handleError(error);
  }
}
