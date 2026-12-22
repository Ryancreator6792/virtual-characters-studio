import {
  OWNER_COMPANION_PERMISSION_DEFINITIONS,
  OWNER_COMPANION_PERMISSION_SCHEMA_VERSION
} from "./owner-permission-contracts.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";
import { handleOwnerCompanionSettingsPageRoute } from "./owner-companion-settings-page.js";

const PERMISSION_ROWS_SQL = `
  SELECT capability, enabled, revision, updated_at
  FROM owner_companion_permission_grants
  WHERE owner_id = 'owner'
`;
const CURRENT_GRANT_SQL = `
  SELECT enabled, revision
  FROM owner_companion_permission_grants
  WHERE owner_id = 'owner' AND capability = ?
`;
const UPSERT_GRANT_SQL = `
  INSERT INTO owner_companion_permission_grants (
    owner_id, capability, enabled, revision, updated_by, updated_at
  ) VALUES ('owner', ?, ?, 1, 'owner', ?)
  ON CONFLICT(owner_id, capability) DO UPDATE SET
    enabled = excluded.enabled,
    revision = owner_companion_permission_grants.revision + 1,
    updated_by = 'owner',
    updated_at = excluded.updated_at
  WHERE owner_companion_permission_grants.revision = ?
`;
const ASSERT_AUDIT_SQL = `
  INSERT INTO owner_companion_audit_log (
    event_id, actor_id, event_type, outcome, created_at
  )
  SELECT NULL, 'owner', 'action_attempted', 'failed', ?
  WHERE NOT EXISTS (
    SELECT 1 FROM owner_companion_audit_log WHERE event_id = ?
  )
`;
const INSERT_AUDIT_SQL = `
  INSERT INTO owner_companion_audit_log (
    event_id, actor_id, event_type, capability,
    previous_enabled, new_enabled, outcome,
    correlation_id, source_route, created_at
  )
  SELECT ?, 'owner', ?, ?, ?, ?, ?, ?, ?, ?
  WHERE EXISTS (
    SELECT 1 FROM owner_companion_permission_grants
    WHERE owner_id = 'owner' AND capability = ?
      AND revision = ? AND updated_at = ?
  )
`;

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
function findDefinition(capability) {
  return OWNER_COMPANION_PERMISSION_DEFINITIONS.find(item => item.key === capability);
}
function validateStoredRows(rows) {
  if (!Array.isArray(rows)) return false;
  const seen = new Set();
  for (const row of rows) {
    if (
      !findDefinition(row?.capability) ||
      (row.enabled !== 0 && row.enabled !== 1) ||
      !Number.isInteger(row.revision) || row.revision < 1 ||
      typeof row.updated_at !== "string" || seen.has(row.capability)
    ) return false;
    seen.add(row.capability);
  }
  return true;
}
function serializePermissions(rows) {
  const byCapability = new Map(rows.map(row => [row.capability, row]));
  return OWNER_COMPANION_PERMISSION_DEFINITIONS.map(definition => {
    const row = byCapability.get(definition.key);
    return {
      capability: definition.key,
      label: definition.label,
      description: definition.description,
      risk: definition.risk,
      approval: definition.approval,
      enabled: row ? row.enabled === 1 : false,
      revision: row ? row.revision : 0,
      updatedAt: row ? row.updated_at : null
    };
  });
}
async function authenticateOwner(env, access) {
  return resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
}
async function handleRead(env, access) {
  const resolution = await authenticateOwner(env, access);
  if (!resolution.ok) {
    return jsonResponse({
      error: resolution.status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, resolution.status);
  }
  if (!env?.DB || typeof env.DB.prepare !== "function") {
    return jsonResponse({ error: "Permission storage is unavailable." }, 503);
  }
  let rows;
  try {
    rows = (await env.DB.prepare(PERMISSION_ROWS_SQL).all())?.results;
  } catch {
    return jsonResponse({ error: "Permission storage is unavailable." }, 503);
  }
  if (!validateStoredRows(rows)) {
    return jsonResponse({ error: "Permission storage contains invalid data." }, 503);
  }
  return jsonResponse({
    success: true,
    schemaVersion: OWNER_COMPANION_PERMISSION_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    permissions: serializePermissions(rows),
    safety: {
      readOnly: true,
      databaseWrites: false,
      permissionChanges: false,
      permissionWritesEnabled: env?.OWNER_COMPANION_PERMISSION_WRITES_ENABLED === "true",
      actionExecution: false
    }
  });
}
async function handleWrite(request, env, access) {
  const resolution = await authenticateOwner(env, access);
  if (!resolution.ok) {
    return jsonResponse({
      error: resolution.status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, resolution.status);
  }

  // Deliberately off in production until a separate owner-approved rollout.
  if (env?.OWNER_COMPANION_PERMISSION_WRITES_ENABLED !== "true") {
    return jsonResponse({ error: "Permission changes are not enabled." }, 503);
  }
  if (
    !env?.DB || typeof env.DB.prepare !== "function" ||
    typeof env.DB.batch !== "function"
  ) {
    return jsonResponse({ error: "Permission storage is unavailable." }, 503);
  }

  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 2048) {
    return jsonResponse({ error: "Request body is too large." }, 413);
  }
  let body;
  try {
    const raw = await request.text();
    if (raw.length > 2048) return jsonResponse({ error: "Request body is too large." }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }
  if (
    !body || typeof body !== "object" || Array.isArray(body) ||
    Object.keys(body).some(key => !["capability", "enabled", "expectedRevision"].includes(key)) ||
    typeof body.capability !== "string" || typeof body.enabled !== "boolean" ||
    !Number.isSafeInteger(body.expectedRevision) ||
    body.expectedRevision < 0 || body.expectedRevision >= Number.MAX_SAFE_INTEGER
  ) {
    return jsonResponse({
      error: "Expected capability, boolean enabled, and non-negative expectedRevision."
    }, 400);
  }
  if (!findDefinition(body.capability)) {
    return jsonResponse({ error: "Unknown permission capability." }, 400);
  }

  let current;
  try {
    current = await env.DB.prepare(CURRENT_GRANT_SQL).bind(body.capability).first();
  } catch {
    return jsonResponse({ error: "Permission storage is unavailable." }, 503);
  }
  const currentRevision = current ? current.revision : 0;
  if (
    (current && current.enabled !== 0 && current.enabled !== 1) ||
    !Number.isInteger(currentRevision) ||
    currentRevision !== body.expectedRevision
  ) {
    return jsonResponse({
      error: "Permission revision conflict.",
      expectedRevision: body.expectedRevision,
      currentRevision: Number.isInteger(currentRevision) ? currentRevision : null
    }, 409);
  }

  const previousEnabled = current ? current.enabled : 0;
  const eventId = crypto.randomUUID();
  const correlationId = eventId;
  const baseTime = new Date().toISOString();
  const randomFraction = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000)
    .padStart(6, "0");
  const timestamp = baseTime.replace("Z", randomFraction + "Z");
  const nextRevision = body.expectedRevision + 1;
  const eventType = body.enabled ? "permission_changed" : "permission_revoked";
  const outcome = body.enabled ? "allowed" : "revoked";

  try {
    const grantStatement = env.DB.prepare(UPSERT_GRANT_SQL).bind(
      body.capability, body.enabled ? 1 : 0, timestamp, body.expectedRevision
    );
    const auditStatement = env.DB.prepare(INSERT_AUDIT_SQL).bind(
      eventId, eventType, body.capability, previousEnabled,
      body.enabled ? 1 : 0, outcome, correlationId,
      "/api/companion/owner/permissions", baseTime,
      body.capability, nextRevision, timestamp
    );
    const auditGuardStatement = env.DB.prepare(ASSERT_AUDIT_SQL).bind(baseTime, eventId);
    // A missing audit row must raise a NOT NULL constraint error so D1 rolls
    // the entire batch back instead of committing an unaudited permission change.
    const results = await env.DB.batch([grantStatement, auditStatement, auditGuardStatement]);
    if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) {
      return jsonResponse({
        error: "Permission revision conflict.",
        expectedRevision: body.expectedRevision
      }, 409);
    }
  } catch {
    return jsonResponse({ error: "Permission change was not committed." }, 503);
  }

  return jsonResponse({
    success: true,
    permission: {
      capability: body.capability,
      enabled: body.enabled,
      revision: nextRevision,
      updatedAt: timestamp
    },
    audit: { eventId, eventType, outcome, recorded: true },
    safety: {
      ownerAuthenticated: true,
      permissionChanged: true,
      actionExecution: false,
      paidServices: false,
      publishing: false
    }
  });
}

export async function handleOwnerCompanionPermissionsRoute(request, env, access) {
  const url = new URL(request.url);
  const settingsPage = await handleOwnerCompanionSettingsPageRoute(request, env, access);
  if (settingsPage) return settingsPage;
  if (url.pathname !== "/api/companion/owner/permissions") return null;
  if (request.method === "GET") return handleRead(env, access);
  if (request.method === "PUT") return handleWrite(request, env, access);
  return jsonResponse({ error: "Method not allowed." }, 405);
}
