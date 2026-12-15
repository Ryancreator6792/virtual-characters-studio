import { OWNER_COMPANION_PERMISSION_DEFINITIONS } from "./owner-permission-contracts.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const AUDIT_PATH = "/api/companion/owner/audit";
const AUDIT_EVENTS_SQL = [
  "SELECT event_id, actor_id, event_type, capability, previous_enabled, new_enabled, outcome, correlation_id, source_route, created_at",
  "FROM owner_companion_audit_log",
  "ORDER BY created_at DESC, event_id DESC",
  "LIMIT ?"
].join(" ");
const AUDIT_EVENTS_BEFORE_SQL = [
  "SELECT event_id, actor_id, event_type, capability, previous_enabled, new_enabled, outcome, correlation_id, source_route, created_at",
  "FROM owner_companion_audit_log",
  "WHERE created_at < ? OR (created_at = ? AND event_id < ?)",
  "ORDER BY created_at DESC, event_id DESC",
  "LIMIT ?"
].join(" ");
const EVENT_TYPES = new Set([
  "permission_changed", "permission_revoked", "approval_requested",
  "approval_decided", "action_attempted"
]);
const OUTCOMES = new Set([
  "allowed", "denied", "approved", "rejected", "executed", "failed", "revoked"
]);
const CAPABILITIES = new Set(
  OWNER_COMPANION_PERMISSION_DEFINITIONS.map(item => item.key)
);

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

function encodeCursor(value) {
  return btoa(JSON.stringify(value))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function decodeCursor(value) {
  if (
    typeof value !== "string" || value.length < 8 || value.length > 512 ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) return null;
  try {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
    const parsed = JSON.parse(atob(padded));
    if (
      !parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.keys(parsed).length !== 2 ||
      typeof parsed.createdAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(parsed.createdAt) ||
      typeof parsed.eventId !== "string" ||
      parsed.eventId.length < 16 || parsed.eventId.length > 128
    ) return null;
    return parsed;
  } catch {
    return null;
  }
}

function validNullableEnabled(value) {
  return value === null || value === 0 || value === 1;
}

function validateAuditRows(rows) {
  if (!Array.isArray(rows)) return false;
  return rows.every(row =>
    row &&
    typeof row.event_id === "string" &&
    row.event_id.length >= 16 && row.event_id.length <= 128 &&
    row.actor_id === "owner" &&
    EVENT_TYPES.has(row.event_type) &&
    (row.capability === null || CAPABILITIES.has(row.capability)) &&
    validNullableEnabled(row.previous_enabled) &&
    validNullableEnabled(row.new_enabled) &&
    OUTCOMES.has(row.outcome) &&
    (row.correlation_id === null || (
      typeof row.correlation_id === "string" && row.correlation_id.length <= 128
    )) &&
    (row.source_route === null || (
      typeof row.source_route === "string" && row.source_route.length <= 256
    )) &&
    typeof row.created_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(row.created_at)
  );
}

function serializeAuditEvent(row) {
  return {
    eventId: row.event_id,
    actor: row.actor_id,
    eventType: row.event_type,
    capability: row.capability,
    previousEnabled: row.previous_enabled === null ? null : row.previous_enabled === 1,
    newEnabled: row.new_enabled === null ? null : row.new_enabled === 1,
    outcome: row.outcome,
    correlationId: row.correlation_id,
    sourceRoute: row.source_route,
    createdAt: row.created_at
  };
}

export async function handleOwnerCompanionAuditRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== AUDIT_PATH) return null;
  if (request.method !== "GET") {
    return jsonResponse({ error: "Method not allowed." }, 405);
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

  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({ error: "Audit storage is unavailable." }, 503);
  }

  if (url.searchParams.getAll("limit").length > 1 ||
      url.searchParams.getAll("cursor").length > 1) {
    return jsonResponse({ error: "Invalid pagination parameters." }, 400);
  }

  const rawLimit = url.searchParams.get("limit");
  let limit = 20;
  if (rawLimit !== null) {
    if (!/^\d{1,2}$/.test(rawLimit)) {
      return jsonResponse({ error: "Limit must be an integer from 1 to 50." }, 400);
    }
    limit = Number(rawLimit);
    if (limit < 1 || limit > 50) {
      return jsonResponse({ error: "Limit must be an integer from 1 to 50." }, 400);
    }
  }

  const rawCursor = url.searchParams.get("cursor");
  const cursor = rawCursor === null ? null : decodeCursor(rawCursor);
  if (rawCursor !== null && !cursor) {
    return jsonResponse({ error: "Invalid audit cursor." }, 400);
  }

  let rows;
  try {
    const statement = cursor
      ? env.DB.prepare(AUDIT_EVENTS_BEFORE_SQL).bind(
          cursor.createdAt, cursor.createdAt, cursor.eventId, limit + 1
        )
      : env.DB.prepare(AUDIT_EVENTS_SQL).bind(limit + 1);
    rows = (await statement.all())?.results;
  } catch {
    return jsonResponse({ error: "Audit storage is unavailable." }, 503);
  }

  if (!validateAuditRows(rows)) {
    return jsonResponse({ error: "Audit storage contains invalid data." }, 503);
  }

  const hasMore = rows.length > limit;
  const pageRows = rows.slice(0, limit);
  const last = pageRows[pageRows.length - 1];
  return jsonResponse({
    success: true,
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    events: pageRows.map(serializeAuditEvent),
    pagination: {
      limit,
      hasMore,
      nextCursor: hasMore && last
        ? encodeCursor({ createdAt: last.created_at, eventId: last.event_id })
        : null
    },
    safety: {
      ownerAuthenticated: true,
      readOnly: true,
      databaseWrites: false,
      auditMutation: false,
      actionExecution: false,
      sensitivePayloadsOmitted: true
    }
  });
}
