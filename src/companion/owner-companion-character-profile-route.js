import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const CAPABILITY = "character_profile_write";
const ROUTE_PREFIX = "/api/companion/owner/characters/";
const PROFILE_FIELDS = Object.freeze([
  "personality",
  "backstory",
  "appearance",
  "voice_description",
  "language",
  "target_audience"
]);
const FIELD_LIMITS = Object.freeze({
  personality: 4000,
  backstory: 8000,
  appearance: 4000,
  voice_description: 2000,
  language: 64,
  target_audience: 500
});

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

function parseCharacterId(pathname) {
  const match = pathname.match(new RegExp("^/api/companion/owner/characters/([1-9][0-9]*)/profile$"));
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) ? id : null;
}

function validateProfile(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (!keys.length || keys.some(key => !PROFILE_FIELDS.includes(key))) return null;

  const updates = {};
  for (const field of keys) {
    const value = body[field];
    if (value !== null && typeof value !== "string") return null;
    if (typeof value === "string" && value.length > FIELD_LIMITS[field]) return null;
    updates[field] = value;
  }
  return updates;
}

async function authenticateOwner(env, access) {
  return resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
}

export async function handleOwnerCompanionCharacterProfileRoute(request, env, access) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(ROUTE_PREFIX)) return null;

  if (request.method !== "PATCH") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const principal = await authenticateOwner(env, access);
  if (!principal.ok) {
    return jsonResponse({
      error: principal.status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, principal.status);
  }

  if (env?.OWNER_COMPANION_PERMISSION_WRITES_ENABLED !== "true") {
    return jsonResponse({ error: "Permission-controlled writes are not enabled." }, 503);
  }
  if (!env?.DB || typeof env.DB.prepare !== "function" || typeof env.DB.batch !== "function") {
    return jsonResponse({ error: "Character storage is unavailable." }, 503);
  }

  const characterId = parseCharacterId(url.pathname);
  if (!characterId) return jsonResponse({ error: "Invalid character profile route." }, 400);

  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 16384) return jsonResponse({ error: "Request body is too large." }, 413);

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 16384) return jsonResponse({ error: "Request body is too large." }, 413);
    body = JSON.parse(raw);
  } catch {
    return jsonResponse({ error: "Invalid JSON body." }, 400);
  }

  const updates = validateProfile(body);
  if (!updates) {
    return jsonResponse({ error: "Provide one or more valid character profile fields only." }, 400);
  }

  let grant;
  let current;
  try {
    grant = await env.DB.prepare(`
      SELECT enabled FROM owner_companion_permission_grants
      WHERE owner_id = 'owner' AND capability = ?
    `).bind(CAPABILITY).first();
    if (!grant || grant.enabled !== 1) {
      return jsonResponse({ error: "Character profile permission is not granted." }, 403);
    }

    current = await env.DB.prepare(`
      SELECT
        c.id,
        p.personality,
        p.backstory,
        p.appearance,
        p.voice_description,
        p.language,
        p.target_audience
      FROM characters c
      LEFT JOIN character_profiles p ON p.character_id = c.id
      WHERE c.id = ?
    `).bind(characterId).first();
  } catch {
    return jsonResponse({ error: "Character storage is unavailable." }, 503);
  }

  if (!current) return jsonResponse({ error: "Character not found." }, 404);

  const nextProfile = {};
  for (const field of PROFILE_FIELDS) {
    nextProfile[field] = Object.hasOwn(updates, field) ? updates[field] : current[field] ?? null;
  }

  const fields = Object.keys(updates);
  const columns = fields.join(", ");
  const placeholders = fields.map(() => "?").join(", ");
  const updateClause = fields.map(field => field + " = excluded." + field).join(", ");
  const profileValues = fields.map(field => updates[field]);
  const eventId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const summary = JSON.stringify({ fields });

  const upsertStatement = env.DB.prepare(`
    INSERT INTO character_profiles (character_id, ${columns})
    VALUES (?, ${placeholders})
    ON CONFLICT(character_id) DO UPDATE SET ${updateClause}
  `).bind(characterId, ...profileValues);

  const auditStatement = env.DB.prepare(`
    INSERT INTO owner_companion_audit_log (
      event_id, actor_id, event_type, capability, target_type, target_id,
      parameter_summary_json, outcome, correlation_id, source_route, created_at
    )
    SELECT ?, 'owner', 'action_attempted', ?, 'character', ?, ?, 'executed', ?, ?, ?
    WHERE EXISTS (
      SELECT 1
      FROM characters c
      LEFT JOIN character_profiles p ON p.character_id = c.id
      WHERE c.id = ?
        AND p.personality IS ?
        AND p.backstory IS ?
        AND p.appearance IS ?
        AND p.voice_description IS ?
        AND p.language IS ?
        AND p.target_audience IS ?
        AND EXISTS (
          SELECT 1 FROM owner_companion_permission_grants
          WHERE owner_id = 'owner' AND capability = ? AND enabled = 1
        )
    )
  `).bind(
    eventId, CAPABILITY, String(characterId), summary, eventId,
    ROUTE_PREFIX + characterId + "/profile", timestamp, characterId,
    ...PROFILE_FIELDS.map(field => nextProfile[field]), CAPABILITY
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
      upsertStatement,
      auditStatement,
      auditGuardStatement
    ]);
    if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) {
      return jsonResponse({ error: "Character profile update was not committed." }, 409);
    }
  } catch {
    return jsonResponse({ error: "Character profile and audit were not committed." }, 503);
  }

  return jsonResponse({
    success: true,
    character: { id: characterId, profile: nextProfile },
    audit: { eventId, outcome: "executed", recorded: true },
    safety: {
      ownerAuthenticated: true,
      permissionGranted: true,
      permissionKey: CAPABILITY,
      auditRecordedAtomically: true,
      characterStatusChanged: false,
      publishing: false,
      paidServices: false
    }
  });
}
