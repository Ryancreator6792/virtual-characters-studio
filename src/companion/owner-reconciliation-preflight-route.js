import { inspectOwnerReconciliationPreflight } from "../agents/owner-reconciliation-preflight.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PATH = "/api/companion/owner/reconciliation/preflight";
const MAX_BODY_BYTES = 1024;
const INPUT_FIELDS = new Set(["taskId", "effectId", "approvalId", "resolution"]);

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

async function readBoundedJson(request) {
  if (!request.body) return { ok: false, status: 400 };

  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) {
        await reader.cancel();
        return { ok: false, status: 400 };
      }
      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, status: 413 };
      }
      chunks.push(value);
    }
  } catch {
    try { await reader.cancel(); } catch {}
    return { ok: false, status: 400 };
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, body: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400 };
  }
}

function validInput(body) {
  return Boolean(body && typeof body === "object" && !Array.isArray(body) &&
    Object.keys(body).length === INPUT_FIELDS.size &&
    Object.keys(body).every(key => INPUT_FIELDS.has(key)) &&
    [...INPUT_FIELDS].every(key => Object.prototype.hasOwnProperty.call(body, key)) &&
    Number.isSafeInteger(body.taskId) && body.taskId > 0 &&
    Number.isSafeInteger(body.effectId) && body.effectId > 0 &&
    typeof body.approvalId === "string" &&
    body.approvalId.trim().length > 0 && body.approvalId.length <= 128 &&
    ["applied", "not_applied"].includes(body.resolution));
}

/**
 * Owner-only, read-only reconciliation preflight.
 *
 * This route never consumes approval, acquires a lease, changes an effect,
 * resumes a task, schedules a retry, publishes Queue work, or invokes a provider.
 */
export async function handleOwnerReconciliationPreflightRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== ROUTE_PATH) return null;
  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const identity = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
  if (!identity.ok) {
    return jsonResponse({
      error: identity.status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, identity.status);
  }

  if (!validRequestOrigin(request, url)) {
    return jsonResponse({ error: "A same-origin request is required." }, 403);
  }

  const contentType = request.headers.get("Content-Type") || "";
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
  }

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({ error: "Operations database is unavailable." }, 503);
  }

  const parsed = await readBoundedJson(request);
  if (!parsed.ok) {
    return jsonResponse({
      error: parsed.status === 413 ? "Request body is too large." : "A valid JSON request is required."
    }, parsed.status);
  }
  if (!validInput(parsed.body)) {
    return jsonResponse({
      error: "Body must contain only taskId, effectId, approvalId, and resolution with valid values."
    }, 400);
  }

  try {
    const result = await inspectOwnerReconciliationPreflight({
      access,
      expectedEmail: env.OWNER_ACCESS_EMAIL,
      db: env.DB,
      taskId: parsed.body.taskId,
      effectId: parsed.body.effectId,
      approvalId: parsed.body.approvalId,
      resolution: parsed.body.resolution
    });
    return jsonResponse({
      success: true,
      preflight: result,
      safety: {
        readOnly: true,
        mutationPerformed: false,
        approvalConsumed: false,
        leaseAcquired: false,
        taskResumed: false,
        retryScheduled: false,
        providerInvoked: false,
        commitAllowed: false
      }
    });
  } catch {
    return jsonResponse({
      error: "Reconciliation preflight request is invalid or unavailable.",
      safety: { readOnly: true, mutationPerformed: false, commitAllowed: false }
    }, 400);
  }
}
