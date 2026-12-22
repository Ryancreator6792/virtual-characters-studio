import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const CAPABILITY = "project_metadata_write";
const ROUTE_PREFIX = "/api/companion/owner/projects/";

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

function parseProjectId(pathname) {
  const match = pathname.match(/^\/api\/companion\/owner\/projects\/([1-9][0-9]*)$/);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

function validateBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (!keys.length || keys.some(key => !["name", "description"].includes(key))) return null;

  const updates = {};
  if (Object.hasOwn(body, "name")) {
    if (typeof body.name !== "string" || !body.name.trim() || body.name.trim().length > 120) return null;
    updates.name = body.name.trim();
  }
  if (Object.hasOwn(body, "description")) {
    if (body.description !== null && typeof body.description !== "string") return null;
    if (typeof body.description === "string" && body.description.length > 2000) return null;
    updates.description = body.description;
  }
  return updates;
}

async function authenticateOwner(env, access) {
  return resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
}

export async function handleOwnerCompanionProjectMetadataRoute(request, env, access) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ROUTE_PREFIX)) return null;

  if (request.method !== "PATCH") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const principal = await authenticateOwner(env, access);
  if (!principal.ok) {
    return jsonResponse({
      error: principal.status === 503 ? "Owner authentication is not configured." : "Unauthorized."
    }, principal.status);
  }

  if (env?.OWNER_COMPANION_PERMISSION_WRITES_ENABLED !== "true") {
    return jsonResponse({ error: "Permission-controlled writes are not enabled." }, 503);
  }
  if (!env?.DB || typeof env.DB.prepare !== "function" || typeof env.DB.batch !== "function") {
    return jsonResponse({ error: "Project storage is unavailable." }, 503);
  }

  const projectId = parseProjectId(url.pathname);
  if (!projectId) return jsonResponse({ error: "Invalid project ID." }, 400);

  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 4096) return jsonResponse({ error: "Request body is too large." }, 413);

  let raw;
  let body;
  try {
    raw = await request.text();
    if (raw.length > 4096) return jsonResponse({ error: "Request body is too large." }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }
  const updates = validateBody(body);
  if (!updates) {
    return jsonResponse({ error: "Provide only a valid name and/or description." }, 400);
  }

  let grant;
  let project;
  try {
    grant = await env.DB.prepare(`
      SELECT enabled FROM owner_companion_permission_grants
      WHERE owner_id = 'owner' AND capability = ?
    `).bind(CAPABILITY).first();
    if (!grant || grant.enabled !== 1) {
      return jsonResponse({ error: "Project metadata permission is not granted." }, 403);
    }
    project = await env.DB.prepare(
      "SELECT id, name, description FROM projects WHERE id = ?"
    ).bind(projectId).first();
  } catch {
    return jsonResponse({ error: "Project storage is unavailable." }, 503);
  }
  if (!project) return jsonResponse({ error: "Project not found." }, 404);

  const columns = Object.keys(updates);
  const assignments = columns.map(column => column + " = ?").join(", ");
  const values = columns.map(column => updates[column]);
  const nextName = Object.hasOwn(updates, "name") ? updates.name : project.name;
  const nextDescription = Object.hasOwn(updates, "description")
    ? updates.description
    : project.description;

  const eventId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const summary = JSON.stringify({ fields: columns });
  const updateStatement = env.DB.prepare(
    "UPDATE projects SET " + assignments + " WHERE id = ?"
  ).bind(...values, projectId);
  const auditStatement = env.DB.prepare(`
    INSERT INTO owner_companion_audit_log (
      event_id, actor_id, event_type, capability, target_type, target_id,
      parameter_summary_json, outcome, correlation_id, source_route, created_at
    )
    SELECT ?, 'owner', 'action_attempted', ?, 'project', ?, ?, 'executed', ?, ?, ?
    WHERE EXISTS (
      SELECT 1 FROM projects
      WHERE id = ? AND name = ? AND description IS ?
    )
  `).bind(
    eventId, CAPABILITY, String(projectId), summary, eventId,
    ROUTE_PREFIX + projectId, timestamp, projectId, nextName, nextDescription
  );
  const auditGuardStatement = env.DB.prepare(`
    INSERT INTO owner_companion_audit_log (
      event_id, actor_id, event_type, outcome, created_at
    )
    SELECT NULL, 'owner', 'action_attempted', 'failed', ?
    WHERE NOT EXISTS (
      SELECT 1 FROM owner_companion_audit_log WHERE event_id = ?
    )
  `).bind(timestamp, eventId);

  try {
    const results = await env.DB.batch([
      updateStatement,
      auditStatement,
      auditGuardStatement
    ]);
    if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) {
      return jsonResponse({ error: "Project update was not committed." }, 409);
    }
  } catch {
    return jsonResponse({ error: "Project update and audit were not committed." }, 503);
  }

  return jsonResponse({
    success: true,
    project: {
      id: projectId,
      name: nextName,
      description: nextDescription
    },
    audit: {
      eventId,
      outcome: "executed",
      recorded: true
    },
    safety: {
      ownerAuthenticated: true,
      permissionGranted: true,
      permissionKey: CAPABILITY,
      auditRecordedAtomically: true,
      publishing: false,
      paidServices: false
    }
  });
}
