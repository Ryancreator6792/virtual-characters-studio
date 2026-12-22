
import {
  createCharacterPortraitJob,
  getCharacterPortraitJob,
  listCharacterPortraitJobs,
  cancelCharacterPortraitJob
} from "./image-job-service.js";

import {
  processImageJob
} from "./image-job-processor.js";

const MAX_BODY_BYTES = 16 * 1024;
const MAX_URL_LENGTH = 2048;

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

function isJsonContentType(request) {
  const contentType = request.headers.get("Content-Type") || "";

  return /^application\/json(?:\s*;|$)/i.test(contentType.trim());
}

async function readJson(request) {
  if (!isJsonContentType(request)) {
    return {
      ok: false,
      status: 415,
      error: "Content-Type must be application/json."
    };
  }

  const contentLength = request.headers.get("Content-Length");

  if (contentLength !== null) {
    const declaredLength = Number(contentLength);

    if (
      !Number.isSafeInteger(declaredLength) ||
      declaredLength < 0
    ) {
      return {
        ok: false,
        status: 400,
        error: "Invalid Content-Length header."
      };
    }

    if (declaredLength > MAX_BODY_BYTES) {
      return {
        ok: false,
        status: 413,
        error: "Request body exceeds the 16 KB limit."
      };
    }
  }

  try {
    const rawBody = await request.text();

    const actualBytes = new TextEncoder().encode(rawBody).byteLength;

    if (actualBytes > MAX_BODY_BYTES) {
      return {
        ok: false,
        status: 413,
        error: "Request body exceeds the 16 KB limit."
      };
    }

    if (!rawBody.trim()) {
      return {
        ok: false,
        status: 400,
        error: "Request body cannot be empty."
      };
    }

    const body = JSON.parse(rawBody);

    if (!isPlainObject(body)) {
      return {
        ok: false,
        status: 400,
        error: "A valid JSON object is required."
      };
    }

    return {
      ok: true,
      body
    };
  } catch {
    return {
      ok: false,
      status: 400,
      error: "Invalid JSON request body."
    };
  }
}

function validateUrl(url) {
  return url.href.length <= MAX_URL_LENGTH;
}

export async function handleImageJobRoutes(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (!validateUrl(url)) {
    return jsonResponse({
      error: "Request URL is too long."
    }, 414);
  }

  const reconciliationPath = "/api/admin/image-jobs/reconciliation";

  if (path === reconciliationPath) {
    if (method !== "GET") {
      return jsonResponse({ error: "Method not allowed." }, 405);
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ error: "Unauthorized." }, 401);
    }

    if (!env?.DB || typeof env.DB.prepare !== "function") {
      return jsonResponse({ error: "Database is unavailable." }, 503);
    }

    const rawMinutes = url.searchParams.get("staleAfterMinutes") ?? "15";
    const staleAfterMinutes = Number(rawMinutes);

    if (
      !Number.isSafeInteger(staleAfterMinutes) ||
      staleAfterMinutes < 1 ||
      staleAfterMinutes > 10080
    ) {
      return jsonResponse({
        error: "staleAfterMinutes must be an integer between 1 and 10080."
      }, 400);
    }

    try {
      const processingJobs = await listCharacterPortraitJobs({
        db: env.DB,
        status: "processing",
        limit: 100
      });

      const now = Date.now();
      const thresholdMs = staleAfterMinutes * 60 * 1000;
      const staleJobs = processingJobs
        .map(job => {
          const startedAtMs = Date.parse(job.startedAt || "");
          const ageMs = Number.isFinite(startedAtMs)
            ? Math.max(0, now - startedAtMs)
            : null;

          return {
            id: job.id,
            characterId: job.characterId,
            providerId: job.providerId,
            status: job.status,
            attemptCount: job.attemptCount,
            startedAt: job.startedAt,
            updatedAt: job.updatedAt,
            ageMinutes: ageMs === null
              ? null
              : Math.floor(ageMs / 60000),
            stale: ageMs === null || ageMs >= thresholdMs
          };
        })
        .filter(job => job.stale);

      return jsonResponse({
        success: true,
        mode: "read_only",
        automaticRecovery: false,
        providerExecution: false,
        staleAfterMinutes,
        processingJobsScanned: processingJobs.length,
        staleCount: staleJobs.length,
        jobs: staleJobs,
        note: "This endpoint only identifies potentially stale jobs. It does not retry, cancel, alter budgets, or change job status. Review provider, storage, and budget records before any manual decision."
      });
    } catch {
      return jsonResponse({
        error: "Image job reconciliation inspection failed."
      }, 500);
    }
  }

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
      const parsed = await readJson(request);

      if (!parsed.ok) {
        return jsonResponse({
          error: parsed.error
        }, parsed.status);
      }

      const body = parsed.body;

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
