import { inspectDurableTaskRecovery } from "../agents/agent-task-recovery-inspection.js";
import { commitOwnerManualResume } from "../agents/owner-manual-resume-atomic-commit.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PATH = "/api/companion/owner/manual-resume-authorizations/commit";
const MAX_BODY_BYTES = 1024;

function jsonResponse(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function validRequestOrigin(request, url) {
  return request.headers.get("Origin") === url.origin;
}

/**
 * Owner-only commit boundary for an already issued manual-resume authorization.
 * The route reloads recovery evidence from D1 and commits only durable state.
 * It never claims a task lease, publishes Queue work, or invokes an executor.
 */
export async function handleOwnerManualResumeCommitRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== ROUTE_PATH) return null;

  const resolution = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
  if (!resolution.ok) {
    return jsonResponse({
      error: resolution.status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, resolution.status);
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  if (!validRequestOrigin(request, url)) {
    return jsonResponse({ error: "A same-origin request is required." }, 403);
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (!/^application\\/json(?:\\s*;\\s*charset=utf-8)?$/i.test(contentType)) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
  }

  let rawBody;
  try {
    rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
      return jsonResponse({ error: "Request body is too large." }, 413);
    }
  } catch {
    return jsonResponse({ error: "A valid JSON request is required." }, 400);
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "A valid JSON request is required." }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      Object.keys(body).length !== 2 ||
      !Object.prototype.hasOwnProperty.call(body, "authorizationId") ||
      !Object.prototype.hasOwnProperty.call(body, "taskId") ||
      typeof body.authorizationId !== "string" ||
      !/^[A-Za-z0-9_-]{16,128}$/.test(body.authorizationId) ||
      !Number.isSafeInteger(body.taskId) || body.taskId < 1) {
    return jsonResponse({
      error: "Body must contain only a valid authorizationId and positive integer taskId."
    }, 400);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function" || typeof env.DB.batch !== "function") {
    return jsonResponse({ error: "Manual resume storage is unavailable." }, 503);
  }

  try {
    const inspection = await inspectDurableTaskRecovery({
      db: env.DB,
      taskId: body.taskId
    });
    const result = await commitOwnerManualResume({
      db: env.DB,
      principal: resolution.principal,
      authorizationId: body.authorizationId,
      inspection
    });

    if (!result.committed) {
      const status = result.reason === "verified_owner_required" ? 403 :
        result.reason === "task_not_found" ? 404 : 409;
      return jsonResponse({
        error: "The authorization or current recovery evidence does not permit this commit.",
        reason: result.reason,
        safety: {
          authorizationConsumed: false,
          taskStateChanged: false,
          queuePublished: false,
          taskExecution: false,
          providerInvocation: false
        }
      }, status);
    }

    return jsonResponse({
      success: true,
      commit: {
        authorizationId: result.authorizationId,
        taskId: result.taskId,
        eventId: result.eventId,
        outboxDedupeKey: result.outboxDedupeKey,
        committedAt: result.committedAt,
        replayed: result.replayed
      },
      safety: {
        ownerAuthenticated: true,
        authorizationConsumed: true,
        taskQueued: true,
        taskExecution: false,
        queuePublished: false,
        providerInvocation: false
      }
    });
  } catch {
    return jsonResponse({
      error: "Manual resume commit is currently unavailable.",
      reason: "manual_resume_commit_failed",
      safety: {
        taskExecution: false,
        queuePublished: false,
        providerInvocation: false
      }
    }, 503);
  }
}
