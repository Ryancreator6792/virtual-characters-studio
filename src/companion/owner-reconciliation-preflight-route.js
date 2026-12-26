import { inspectOwnerReconciliationPreflight } from "../agents/owner-reconciliation-preflight.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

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

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

const INPUT_FIELDS = new Set(["taskId", "effectId", "approvalId", "resolution"]);

export async function handleOwnerReconciliationPreflightRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/companion/owner/reconciliation/preflight") return null;
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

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

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({ error: "Operations database is unavailable." }, 503);
  }

  const body = await readJson(request);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "A valid JSON object is required." }, 400);
  }
  if (Object.keys(body).some(key => !INPUT_FIELDS.has(key)) ||
      Object.keys(body).length !== INPUT_FIELDS.size ||
      ![...INPUT_FIELDS].every(key => Object.prototype.hasOwnProperty.call(body, key))) {
    return jsonResponse({ error: "Only taskId, effectId, approvalId, and resolution are accepted." }, 400);
  }

  try {
    const result = await inspectOwnerReconciliationPreflight({
      access,
      expectedEmail: env.OWNER_ACCESS_EMAIL,
      db: env.DB,
      taskId: body.taskId,
      effectId: body.effectId,
      approvalId: body.approvalId,
      resolution: body.resolution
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
