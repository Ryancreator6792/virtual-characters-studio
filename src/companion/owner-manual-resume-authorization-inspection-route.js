import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const ROUTE_PREFIX = "/api/companion/owner/manual-resume-authorization-inspections/";
const MAX_AUTHORIZATIONS = 20;
const LOOKAHEAD_AUTHORIZATIONS = MAX_AUTHORIZATIONS + 1;
// Migration 0017 permits at most three immutable lifecycle receipts per authorization.
const MAX_LIFECYCLE_EVENTS = 3;
const MAX_ROWS = LOOKAHEAD_AUTHORIZATIONS * MAX_LIFECYCLE_EVENTS + 1;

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

function validTimestamp(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function validateAuthorizationRows(rows, taskId) {
  if (!Array.isArray(rows) || rows.length >= MAX_ROWS) {
    throw new Error("Authorization history exceeded its complete bounded read window.");
  }

  const byAuthorization = new Map();
  for (const row of rows) {
    if (!row || typeof row.authorization_id !== "string" ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(row.authorization_id) ||
        row.owner_id !== "owner" || row.task_id !== taskId ||
        typeof row.inspection_digest !== "string" ||
        !/^[0-9a-f]{64}$/.test(row.inspection_digest) ||
        !validTimestamp(row.issued_at) || !validTimestamp(row.expires_at) ||
        Date.parse(row.expires_at) <= Date.parse(row.issued_at) ||
        (row.revoked_at !== null && row.revoked_at !== undefined &&
          (!validTimestamp(row.revoked_at) ||
            Date.parse(row.revoked_at) <= Date.parse(row.issued_at) ||
            Date.parse(row.revoked_at) >= Date.parse(row.expires_at))) ||
        (row.consumed_at !== null && row.consumed_at !== undefined &&
          (!validTimestamp(row.consumed_at) ||
            Date.parse(row.consumed_at) <= Date.parse(row.issued_at) ||
            Date.parse(row.consumed_at) >= Date.parse(row.expires_at))) ||
        (row.revoked_at != null && row.consumed_at != null)) {
      throw new Error("Authorization history contains malformed or contradictory records.");
    }

    let item = byAuthorization.get(row.authorization_id);
    if (!item) {
      item = {
        authorizationId: row.authorization_id,
        ownerId: row.owner_id,
        taskId: row.task_id,
        inspectionDigest: row.inspection_digest,
        issuedAt: row.issued_at,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at ?? null,
        consumedAt: row.consumed_at ?? null,
        events: new Map()
      };
      byAuthorization.set(row.authorization_id, item);
    } else if (
      item.ownerId !== row.owner_id ||
      item.taskId !== row.task_id ||
      item.inspectionDigest !== row.inspection_digest ||
      item.issuedAt !== row.issued_at ||
      item.expiresAt !== row.expires_at ||
      item.revokedAt !== (row.revoked_at ?? null) ||
      item.consumedAt !== (row.consumed_at ?? null)
    ) {
      throw new Error("Authorization history changed within one inspection snapshot.");
    }

    const auditFields = [
      row.audit_event_id,
      row.audit_owner_id,
      row.audit_task_id,
      row.audit_inspection_digest,
      row.event_type,
      row.event_at
    ];
    if (auditFields.every(value => value === null || value === undefined)) continue;
    if (auditFields.some(value => value === null || value === undefined) ||
        typeof row.audit_event_id !== "string" ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(row.audit_event_id) ||
        row.audit_owner_id !== item.ownerId ||
        row.audit_task_id !== item.taskId ||
        row.audit_inspection_digest !== item.inspectionDigest ||
        !["issued", "revoked", "consumed"].includes(row.event_type) ||
        !validTimestamp(row.event_at) ||
        item.events.has(row.event_type)) {
      throw new Error("Authorization audit history is malformed or duplicated.");
    }
    item.events.set(row.event_type, row.event_at);
  }

  const records = [...byAuthorization.values()];
  for (const item of records) {
    if (item.events.size > MAX_LIFECYCLE_EVENTS ||
        item.events.get("issued") !== item.issuedAt ||
        (item.revokedAt === null) !== !item.events.has("revoked") ||
        (item.consumedAt === null) !== !item.events.has("consumed") ||
        (item.revokedAt !== null && item.events.get("revoked") !== item.revokedAt) ||
        (item.consumedAt !== null && item.events.get("consumed") !== item.consumedAt)) {
      throw new Error("Authorization lifecycle receipts do not match persisted state.");
    }
  }
  return records;
}

/**
 * Owner-only, read-only lifecycle history. The query first bounds authorization
 * records, then joins their receipts. Every returned record must have a
 * complete, internally consistent immutable audit trail or the route fails
 * closed instead of presenting partial history as complete.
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
      WITH selected_authorizations AS (
        SELECT
          authorization_id,
          owner_id,
          task_id,
          inspection_digest,
          issued_at,
          expires_at,
          revoked_at,
          consumed_at
        FROM owner_manual_resume_authorizations
        WHERE owner_id = 'owner' AND task_id = ?
        ORDER BY issued_at DESC, authorization_id DESC
        LIMIT ?
      )
      SELECT
        a.authorization_id,
        a.owner_id,
        a.task_id,
        a.inspection_digest,
        a.issued_at,
        a.expires_at,
        a.revoked_at,
        a.consumed_at,
        h.event_id AS audit_event_id,
        h.owner_id AS audit_owner_id,
        h.task_id AS audit_task_id,
        h.inspection_digest AS audit_inspection_digest,
        h.event_type,
        h.event_at
      FROM selected_authorizations a
      LEFT JOIN owner_manual_resume_authorization_audit h
        ON h.authorization_id = a.authorization_id
      ORDER BY a.issued_at DESC, a.authorization_id DESC, h.event_at ASC, h.event_type ASC
      LIMIT ?
    `).bind(taskId, LOOKAHEAD_AUTHORIZATIONS, MAX_ROWS).all();

    if (!Array.isArray(result?.results)) {
      throw new Error("Authorization history query returned an invalid result.");
    }
    const records = validateAuthorizationRows(result.results, taskId);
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
      events: [...item.events.entries()]
        .sort((left, right) => Date.parse(left[1]) - Date.parse(right[1]) || left[0].localeCompare(right[0]))
        .map(([type, at]) => ({ type, at }))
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
