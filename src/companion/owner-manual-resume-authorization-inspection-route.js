import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PREFIX = "/api/companion/owner/manual-resume-authorization-inspections/";
const MAX_AUTHORIZATIONS = 20;
const MAX_ROWS = 101;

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

/**
 * Owner-only, read-only lifecycle history for manual-resume authorization
 * receipts. It exposes bounded timestamps and event types only; identifiers,
 * digests, task payloads, evidence, and credentials remain private.
 */
export async function handleOwnerManualResumeAuthorizationInspectionRoute(request, env, access) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ROUTE_PREFIX)) return null;

  const taskIdText = url.pathname.slice(ROUTE_PREFIX.length);
  if (!/^[1-9][0-9]{0,14}$/.test(taskIdText)) {
    return jsonResponse({ error: "A positive task ID is required." }, 400);
  }
  const taskId = Number(taskIdText);
  if (!Number.isSafeInteger(taskId)) {
    return jsonResponse({ error: "A positive task ID is required." }, 400);
  }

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

  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }
  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({
      error: "Manual resume authorization history is unavailable.",
      status: "unavailable"
    }, 503);
  }

  const observedAt = new Date().toISOString();
  try {
    const result = await env.DB.prepare(`
      SELECT
        a.authorization_id,
        a.issued_at,
        a.expires_at,
        a.revoked_at,
        a.consumed_at,
        h.event_type,
        h.event_at
      FROM owner_manual_resume_authorizations a
      LEFT JOIN owner_manual_resume_authorization_audit h
        ON h.authorization_id = a.authorization_id
      WHERE a.owner_id = 'owner' AND a.task_id = ?
      ORDER BY a.issued_at DESC, h.event_at ASC
      LIMIT ?
    `).bind(taskId, MAX_ROWS).all();

    if (!Array.isArray(result?.results)) {
      throw new Error("Authorization history query returned an invalid result.");
    }

    const byAuthorization = new Map();
    for (const row of result.results) {
      if (!row || typeof row.authorization_id !== "string" ||
          typeof row.issued_at !== "string" || !Number.isFinite(Date.parse(row.issued_at)) ||
          typeof row.expires_at !== "string" || !Number.isFinite(Date.parse(row.expires_at)) ||
          (row.revoked_at !== null && row.revoked_at !== undefined &&
            (typeof row.revoked_at !== "string" || !Number.isFinite(Date.parse(row.revoked_at)))) ||
          (row.consumed_at !== null && row.consumed_at !== undefined &&
            (typeof row.consumed_at !== "string" || !Number.isFinite(Date.parse(row.consumed_at)))) ||
          (row.event_type !== null && row.event_type !== undefined &&
            !["issued", "revoked", "consumed"].includes(row.event_type)) ||
          (row.event_at !== null && row.event_at !== undefined &&
            (typeof row.event_at !== "string" || !Number.isFinite(Date.parse(row.event_at))))) {
        throw new Error("Authorization history contains malformed data.");
      }
      let item = byAuthorization.get(row.authorization_id);
      if (!item) {
        item = {
          issuedAt: row.issued_at,
          expiresAt: row.expires_at,
          revokedAt: row.revoked_at ?? null,
          consumedAt: row.consumed_at ?? null,
          events: []
        };
        byAuthorization.set(row.authorization_id, item);
      }
      if (row.event_type && row.event_at) {
        item.events.push({ type: row.event_type, at: row.event_at });
      }
    }

    const records = [...byAuthorization.values()];
    const hasMore = records.length > MAX_AUTHORIZATIONS;
    const now = Date.parse(observedAt);
    const authorizations = records.slice(0, MAX_AUTHORIZATIONS).map(item => ({
      lifecycle: item.consumedAt ? "consumed" :
        item.revokedAt ? "revoked" :
        Date.parse(item.expiresAt) <= now ? "expired" : "active",
      issuedAt: item.issuedAt,
      expiresAt: item.expiresAt,
      revokedAt: item.revokedAt,
      consumedAt: item.consumedAt,
      events: item.events
    }));

    return jsonResponse({
      status: "available",
      taskId,
      observedAt,
      source: "owner_manual_resume_authorizations",
      authorizations,
      hasMore,
      safety: {
        ownerAuthenticated: true,
        readOnly: true,
        taskMutated: false,
        authorizationIssued: false,
        authorizationConsumed: false,
        authorizationRevoked: false,
        queuePublished: false,
        taskExecution: false,
        providerInvocation: false
      }
    });
  } catch {
    return jsonResponse({
      status: "unavailable",
      taskId,
      observedAt,
      source: "owner_manual_resume_authorizations",
      authorizations: [],
      hasMore: false,
      safety: {
        ownerAuthenticated: true,
        readOnly: true,
        taskMutated: false,
        authorizationIssued: false,
        authorizationConsumed: false,
        authorizationRevoked: false,
        queuePublished: false,
        taskExecution: false,
        providerInvocation: false
      }
    }, 503);
  }
}
