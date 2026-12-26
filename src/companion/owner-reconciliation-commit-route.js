import { commitOwnerReconciliationForOwner } from "../agents/owner-reconciliation-commit-coordinator.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PATH = "/api/companion/owner/reconciliation/commit";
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

/**
 * Owner-only reconciliation mutation boundary.
 *
 * The coordinator independently verifies identity, evidence, approval and
 * lease state, then atomically resolves one effect. This route never resumes
 * tasks, creates dispatch work, publishes Queue messages, or invokes providers.
 */
export async function handleOwnerReconciliationCommitRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== ROUTE_PATH) return null;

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

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  if (request.headers.get("Origin") !== url.origin) {
    return jsonResponse({ error: "A same-origin request is required." }, 403);
  }
  const contentType = request.headers.get("Content-Type") || "";
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType)) {
    return jsonResponse({ error: "Content-Type must be application/json." }, 415);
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
  if (!env?.DB || typeof env.DB.prepare !== "function" || typeof env.DB.batch !== "function") {
    return jsonResponse({ error: "Reconciliation storage is unavailable." }, 503);
  }

  try {
    const result = await commitOwnerReconciliationForOwner({
      access,
      expectedEmail: env.OWNER_ACCESS_EMAIL,
      db: env.DB,
      taskId: parsed.body.taskId,
      effectId: parsed.body.effectId,
      approvalId: parsed.body.approvalId,
      resolution: parsed.body.resolution
    });

    if (!result.committed) {
      const status = result.reason === "reconciliation_storage_unavailable" ? 503 :
        result.reason === "verified_owner_required" ? 403 : 409;
      return jsonResponse({
        error: "The approval or current recovery evidence does not permit this reconciliation.",
        safety: {
          mutationPerformed: false,
          taskResumed: false,
          retryScheduled: false,
          queuePublished: false,
          providerInvoked: false
        }
      }, status);
    }

    return jsonResponse({
      success: true,
      commit: {
        taskId: result.taskId,
        effectId: result.effectId,
        resolution: result.resolution,
        state: result.state,
        reconciliationEventId: result.reconciliationEventId,
        committedAt: result.committedAt,
        replayed: result.replayed
      },
      safety: {
        ownerAuthenticated: true,
        approvalConsumed: true,
        taskResumed: false,
        retryScheduled: false,
        queuePublished: false,
        providerInvoked: false
      }
    });
  } catch {
    return jsonResponse({
      error: "Reconciliation commit is currently unavailable.",
      safety: {
        taskResumed: false,
        retryScheduled: false,
        queuePublished: false,
        providerInvoked: false
      }
    }, 503);
  }
}
