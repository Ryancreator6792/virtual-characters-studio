import {
  OWNER_COMPANION_PERMISSION_DEFINITIONS,
  OWNER_COMPANION_PERMISSION_SCHEMA_VERSION
} from "./owner-permission-contracts.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const PERMISSION_ROWS_SQL = `
  SELECT capability, enabled, revision, updated_at
  FROM owner_companion_permission_grants
  WHERE owner_id = 'owner'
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

/**
 * Read the persisted Owner Companion permission state.
 *
 * Missing rows are represented as disabled. This endpoint is deliberately
 * read-only: it never inserts defaults, changes grants, or writes audit data.
 */
export async function handleOwnerCompanionPermissionsRoute(
  request,
  env,
  access
) {
  const url = new URL(request.url);

  if (url.pathname !== "/api/companion/owner/permissions") {
    return null;
  }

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
    return jsonResponse({
      error: "Permission storage is unavailable."
    }, 503);
  }

  let rows;
  try {
    const result = await env.DB.prepare(PERMISSION_ROWS_SQL).all();
    rows = result?.results;
  } catch {
    return jsonResponse({
      error: "Permission storage is unavailable."
    }, 503);
  }

  if (!Array.isArray(rows)) {
    return jsonResponse({
      error: "Permission storage is unavailable."
    }, 503);
  }

  const grantsByCapability = new Map();

  for (const row of rows) {
    const knownCapability = OWNER_COMPANION_PERMISSION_DEFINITIONS.some(
      definition => definition.key === row?.capability
    );

    if (
      !knownCapability ||
      (row.enabled !== 0 && row.enabled !== 1) ||
      !Number.isInteger(row.revision) ||
      row.revision < 1 ||
      typeof row.updated_at !== "string" ||
      grantsByCapability.has(row.capability)
    ) {
      return jsonResponse({
        error: "Permission storage contains invalid data."
      }, 503);
    }

    grantsByCapability.set(row.capability, row);
  }

  const permissions = OWNER_COMPANION_PERMISSION_DEFINITIONS.map(
    definition => {
      const row = grantsByCapability.get(definition.key);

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
    }
  );

  return jsonResponse({
    success: true,
    schemaVersion: OWNER_COMPANION_PERMISSION_SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    permissions,
    safety: {
      readOnly: true,
      databaseWrites: false,
      permissionChanges: false,
      actionExecution: false
    }
  });
}
