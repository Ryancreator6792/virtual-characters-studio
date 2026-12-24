import { issueFreshOwnerManualResumeAuthorization } from "../agents/owner-manual-resume-authorization-issuance.js";
import { consumeFreshOwnerManualResumeAuthorization } from "../agents/owner-manual-resume-authorization-consumption.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PATH = "/api/companion/owner/manual-resume-authorizations";
const REVOCATION_ROUTE_PATH = ROUTE_PATH + "/revoke";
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
  const origin = request.headers.get("Origin");
  return typeof origin === "string" && origin === url.origin;
}

function mapIssuanceFailure(reason) {
  if (reason === "task_id_invalid") return { status: 400, error: "A positive taskId is required." };
  if (reason === "task_not_found") return { status: 404, error: "The requested task was not found." };
  if (reason === "authorization_storage_unavailable" ||
      reason === "recovery_inspection_unavailable" ||
      reason === "inspection_digest_unavailable" ||
      reason === "authorization_persistence_failed") {
    return { status: 503, error: "Manual resume authorization is currently unavailable." };
  }
  return { status: 409, error: "The current recovery evidence does not permit issuing this authorization." };
}

/**
 * Issues a short-lived owner authorization receipt after a fresh, read-only
 * recovery inspection. It does not consume the authorization or resume work.
 */
export async function handleOwnerManualResumeAuthorizationRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== ROUTE_PATH && url.pathname !== REVOCATION_ROUTE_PATH) return null;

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

  if (url.pathname === REVOCATION_ROUTE_PATH) {
    return handleOwnerManualResumeAuthorizationRevocation(request, env, resolution.principal, url);
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  if (!validRequestOrigin(request, url)) {
    return jsonResponse({ error: "A same-origin request is required." }, 403);
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)) {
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
      Object.keys(body).length !== 1 ||
      !Object.prototype.hasOwnProperty.call(body, "taskId") ||
      !Number.isSafeInteger(body.taskId) || body.taskId < 1) {
    return jsonResponse({ error: "Body must contain only a positive integer taskId." }, 400);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function" || typeof env.DB.batch !== "function") {
    return jsonResponse({ error: "Manual resume authorization storage is unavailable." }, 503);
  }

  const result = await issueFreshOwnerManualResumeAuthorization({
    db: env.DB,
    principal: resolution.principal,
    taskId: body.taskId
  });

  if (!result.issued) {
    const failure = mapIssuanceFailure(result.reason);
    return jsonResponse({ error: failure.error, reason: result.reason }, failure.status);
  }

  return jsonResponse({
    success: true,
    authorization: result.authorization,
    inspection: result.inspection,
    auditRecorded: result.auditRecorded,
    safety: {
      ownerAuthenticated: true,
      authorizationConsumed: false,
      taskResumed: false,
      taskExecution: false,
      queueDispatch: false,
      providerInvocation: false
    }
  });
}


const CONSUMPTION_ROUTE_PATH = "/api/companion/owner/manual-resume-authorizations/consume";

function mapConsumptionFailure(reason) {
  if (reason === "authorization_request_invalid") {
    return { status: 400, error: "A valid authorizationId and positive taskId are required." };
  }
  if (reason === "verified_owner_required") {
    return { status: 403, error: "A verified owner is required." };
  }
  if (reason === "task_not_found") {
    return { status: 404, error: "The requested task was not found." };
  }
  if (reason === "authorization_storage_unavailable" ||
      reason === "recovery_inspection_unavailable" ||
      reason === "inspection_digest_unavailable" ||
      reason === "authorization_consumption_failed") {
    return { status: 503, error: "Manual resume authorization consumption is currently unavailable." };
  }
  return { status: 409, error: "The authorization is not current or the recovery evidence no longer matches." };
}

/**
 * Consumes a short-lived owner authorization receipt exactly once after a
 * fresh server-side recovery inspection. This records authorization use only:
 * it never resumes/retries a task, dispatches a queue, or invokes a provider.
 */
export async function handleOwnerManualResumeAuthorizationConsumptionRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== CONSUMPTION_ROUTE_PATH) return null;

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
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)) {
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
    return jsonResponse({ error: "Manual resume authorization storage is unavailable." }, 503);
  }

  let result;
  try {
    result = await consumeFreshOwnerManualResumeAuthorization({
      db: env.DB,
      principal: resolution.principal,
      authorizationId: body.authorizationId,
      taskId: body.taskId
    });
  } catch {
    return jsonResponse({
      error: "Manual resume authorization consumption is currently unavailable.",
      reason: "authorization_consumption_failed"
    }, 503);
  }

  if (!result.consumed) {
    const failure = mapConsumptionFailure(result.reason);
    return jsonResponse({
      error: failure.error,
      reason: result.reason,
      safety: {
        authorizationConsumed: false,
        taskResumed: false,
        taskExecution: false,
        queueDispatch: false,
        providerInvocation: false
      }
    }, failure.status);
  }

  return jsonResponse({
    success: true,
    authorization: {
      authorizationId: result.authorizationId,
      taskId: result.taskId,
      consumedAt: result.consumedAt
    },
    auditRecorded: result.auditRecorded,
    safety: {
      ownerAuthenticated: true,
      authorizationConsumed: true,
      taskResumed: false,
      taskExecution: false,
      queueDispatch: false,
      providerInvocation: false
    }
  });
}


/**
 * Revokes one active owner authorization receipt. Revocation changes only the
 * authorization lifecycle and immutable audit trail; it never touches a task.
 */
async function handleOwnerManualResumeAuthorizationRevocation(request, env, principal, url) {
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
    return jsonResponse({ error: "Manual resume authorization storage is unavailable." }, 503);
  }
  if (typeof globalThis.crypto?.randomUUID !== "function") {
    return jsonResponse({ error: "Secure authorization revocation is unavailable." }, 503);
  }

  try {
    const authorization = await env.DB.prepare(`
      SELECT authorization_id, task_id, inspection_digest
      FROM owner_manual_resume_authorizations
      WHERE authorization_id = ? AND owner_id = 'owner' AND task_id = ?
      LIMIT 1
    `).bind(body.authorizationId, body.taskId).first();

    if (!authorization || typeof authorization.inspection_digest !== "string") {
      return jsonResponse({
        error: "The authorization is not current or cannot be revoked.",
        reason: "authorization_not_current"
      }, 409);
    }

    const { revokeOwnerManualResumeAuthorization } = await import("../agents/owner-manual-resume-authorization-store.js");
    const result = await revokeOwnerManualResumeAuthorization({
      db: env.DB,
      principal,
      authorizationId: authorization.authorization_id,
      auditEventId: globalThis.crypto.randomUUID(),
      taskId: body.taskId,
      inspectionDigest: authorization.inspection_digest
    });
    if (!result.revoked) {
      return jsonResponse({
        error: "The authorization is not current or cannot be revoked.",
        reason: result.reason || "authorization_not_current",
        safety: { authorizationRevoked: false, taskChanged: false, taskExecution: false }
      }, 409);
    }
    return jsonResponse({
      success: true,
      authorization: {
        authorizationId: result.authorizationId,
        revokedAt: result.revokedAt
      },
      auditRecorded: true,
      safety: { ownerAuthenticated: true, authorizationRevoked: true, taskChanged: false, taskExecution: false }
    });
  } catch {
    return jsonResponse({
      error: "Manual resume authorization revocation is currently unavailable.",
      reason: "authorization_revocation_failed",
      safety: { authorizationRevoked: false, taskChanged: false, taskExecution: false }
    }, 503);
  }
}
