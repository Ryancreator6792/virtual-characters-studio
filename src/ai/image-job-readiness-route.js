
import { getImageJob } from "./image-job-store.js";
import { inspectImageJobReadiness } from "./image-job-preflight.js";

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

export async function handleImageJobReadinessRoute(request, env) {
  const url = new URL(request.url);

  const match = url.pathname.match(
    /^\/api\/image-jobs\/([1-9][0-9]*)\/readiness$/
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

    const readiness = inspectImageJobReadiness({
      env,
      job
    });

    return jsonResponse({
      success: true,
      job: {
        id: job.id,
        status: job.status
      },
      readiness
    });

  } catch {
    return jsonResponse({
      error: "Image job readiness inspection failed."
    }, 500);
  }
}
