import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const CAPABILITY = "content_draft_write";
const COLLECTION_PATH = "/api/companion/owner/content";
const FIELD_LIMITS = Object.freeze({
  content_type: 80,
  title: 240,
  script: 12000,
  platform: 80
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

function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validateFields(body, allowed, required = []) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (!keys.length || keys.some(key => !allowed.includes(key))) return null;
  const result = {};
  for (const field of keys) {
    const value = body[field];
    if (field === "character_id") {
      if (!Number.isSafeInteger(value) || value <= 0) return null;
      result[field] = value;
      continue;
    }
    if (value !== null && typeof value !== "string") return null;
    if (typeof value === "string" && value.length > FIELD_LIMITS[field]) return null;
    if (typeof value === "string" && !value.trim() && required.includes(field)) return null;
    result[field] = value;
  }
  if (required.some(field => !Object.hasOwn(result, field) || result[field] === null)) return null;
  return result;
}

async function ownerIsAuthorized(env, access) {
  return resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
}

async function readJson(request, limit = 16384) {
  const declared = Number(request.headers.get("Content-Length") || 0);
  if (declared > limit) return { error: "Request body is too large.", status: 413 };
  try {
    const raw = await request.text();
    if (raw.length > limit) return { error: "Request body is too large.", status: 413 };
    return { body: JSON.parse(raw) };
  } catch {
    return { error: "Invalid JSON body.", status: 400 };
  }
}

function auditGuard(DB, timestamp, eventId) {
  return DB.prepare(`
    INSERT INTO owner_companion_audit_log (
      event_id, actor_id, event_type, outcome, created_at
    )
    SELECT NULL, 'owner', 'action_attempted', 'failed', ?
    WHERE NOT EXISTS (
      SELECT 1 FROM owner_companion_audit_log WHERE event_id = ?
    )
  `).bind(timestamp, eventId);
}

export async function handleOwnerCompanionContentDraftRoute(request, env, access) {
  const url = new URL(request.url);
  const isCollection = url.pathname === COLLECTION_PATH;
  const itemMatch = url.pathname.match(/^\/api\/companion\/owner\/content\/([1-9][0-9]*)$/);
  if (!isCollection && !itemMatch && !url.pathname.startsWith(COLLECTION_PATH + "/")) return null;

  const isDraftListRead = isCollection && request.method === "GET";
  const expectedMethod = isCollection ? "POST" : "PATCH";
  if (!isDraftListRead && request.method !== expectedMethod) {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  const principal = await ownerIsAuthorized(env, access);
  if (!principal.ok) {
    return jsonResponse({
      error: principal.status === 503 ? "Owner authentication is not configured." : "Unauthorized."
    }, principal.status);
  }

  const DB = env?.DB;
  if (isDraftListRead) {
    if (!DB || typeof DB.prepare !== "function") {
      return jsonResponse({ error: "Content storage is unavailable." }, 503);
    }
    try {
      const result = await DB.prepare(`
        SELECT
          content.id,
          content.character_id,
          characters.name AS character_name,
          content.content_type,
          content.title,
          content.script,
          content.platform,
          content.status,
          content.created_at
        FROM content
        LEFT JOIN characters ON characters.id = content.character_id
        WHERE content.status = 'draft'
        ORDER BY content.created_at DESC, content.id DESC
        LIMIT 100
      `).all();
      if (!Array.isArray(result?.results)) {
        return jsonResponse({ error: "Content storage returned an invalid response." }, 503);
      }
      return jsonResponse({
        success: true,
        drafts: result.results,
        limit: 100,
        safety: {
          ownerAuthenticated: true,
          readOnly: true,
          draftOnly: true,
          publishing: false,
          paidServices: false
        }
      });
    } catch {
      return jsonResponse({ error: "Draft content could not be loaded." }, 503);
    }
  }

  if (env?.OWNER_COMPANION_PERMISSION_WRITES_ENABLED !== "true") {
    return jsonResponse({ error: "Permission-controlled writes are not enabled." }, 503);
  }
  if (!DB || typeof DB.prepare !== "function" || typeof DB.batch !== "function") {
    return jsonResponse({ error: "Content storage is unavailable." }, 503);
  }

  const parsed = await readJson(request);
  if (parsed.error) return jsonResponse({ error: parsed.error }, parsed.status);

  const eventId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const summaryFields = [];
  let statements;
  let targetId;

  try {
    const grant = await DB.prepare(`
      SELECT enabled FROM owner_companion_permission_grants
      WHERE owner_id = 'owner' AND capability = ?
    `).bind(CAPABILITY).first();
    if (!grant || grant.enabled !== 1) {
      return jsonResponse({ error: "Content draft permission is not granted." }, 403);
    }

    if (isCollection) {
      const updates = validateFields(
        parsed.body,
        ["character_id", "content_type", "title", "script", "platform"],
        ["content_type"]
      );
      if (!updates) {
        return jsonResponse({ error: "Provide valid draft fields; content_type is required." }, 400);
      }
      const characterId = positiveId(updates.character_id);
      if (!characterId) return jsonResponse({ error: "A valid character_id is required." }, 400);
      const character = await DB.prepare("SELECT id FROM characters WHERE id = ?")
        .bind(characterId).first();
      if (!character) return jsonResponse({ error: "Character not found." }, 404);

      const contentType = updates.content_type.trim();
      const title = Object.hasOwn(updates, "title") ? updates.title : null;
      const script = Object.hasOwn(updates, "script") ? updates.script : null;
      const platform = Object.hasOwn(updates, "platform") ? updates.platform : null;
      summaryFields.push("content_type", ...Object.keys(updates).filter(k => k !== "character_id"));
      statements = [
        DB.prepare(`
          INSERT INTO content (character_id, content_type, title, script, platform, status)
          VALUES (?, ?, ?, ?, ?, 'draft')
        `).bind(characterId, contentType, title, script, platform),
        DB.prepare(`
          INSERT INTO owner_companion_audit_log (
            event_id, actor_id, event_type, capability, target_type, target_id,
            parameter_summary_json, outcome, correlation_id, source_route, created_at
          )
          SELECT ?, 'owner', 'action_attempted', ?, 'content',
            CAST(last_insert_rowid() AS TEXT), ?, 'executed', ?, ?, ?
          WHERE EXISTS (
            SELECT 1 FROM content
            WHERE id = last_insert_rowid() AND status = 'draft'
              AND character_id = ? AND content_type = ?
          )
          AND EXISTS (
            SELECT 1 FROM owner_companion_permission_grants
            WHERE owner_id = 'owner' AND capability = ? AND enabled = 1
          )
        `).bind(
          eventId, CAPABILITY, JSON.stringify({ fields: [...new Set(summaryFields)] }),
          eventId, COLLECTION_PATH, timestamp, characterId, contentType, CAPABILITY
        ),
        auditGuard(DB, timestamp, eventId)
      ];
    } else {
      const contentId = positiveId(itemMatch?.[1]);
      if (!contentId) return jsonResponse({ error: "Invalid content ID." }, 400);
      const updates = validateFields(
        parsed.body,
        ["content_type", "title", "script", "platform"]
      );
      if (!updates) return jsonResponse({ error: "Provide one or more valid draft fields only." }, 400);
      summaryFields.push(...Object.keys(updates));
      const existing = await DB.prepare(
        "SELECT id, status FROM content WHERE id = ?"
      ).bind(contentId).first();
      if (!existing) return jsonResponse({ error: "Content not found." }, 404);
      if (existing.status !== "draft") {
        return jsonResponse({ error: "Only draft content can be edited." }, 409);
      }
      const fields = Object.keys(updates);
      const assignments = fields.map(field => field + " = ?").join(", ");
      const values = fields.map(field => updates[field]);
      statements = [
        DB.prepare(
          "UPDATE content SET " + assignments + " WHERE id = ? AND status = 'draft'"
        ).bind(...values, contentId),
        DB.prepare(`
          INSERT INTO owner_companion_audit_log (
            event_id, actor_id, event_type, capability, target_type, target_id,
            parameter_summary_json, outcome, correlation_id, source_route, created_at
          )
          SELECT ?, 'owner', 'action_attempted', ?, 'content', ?, ?, 'executed', ?, ?, ?
          WHERE EXISTS (
            SELECT 1 FROM content WHERE id = ? AND status = 'draft'
          )
          AND EXISTS (
            SELECT 1 FROM owner_companion_permission_grants
            WHERE owner_id = 'owner' AND capability = ? AND enabled = 1
          )
        `).bind(
          eventId, CAPABILITY, String(contentId),
          JSON.stringify({ fields: summaryFields }), eventId,
          COLLECTION_PATH + "/" + contentId, timestamp, contentId, CAPABILITY
        ),
        auditGuard(DB, timestamp, eventId)
      ];
      targetId = contentId;
    }

    const results = await DB.batch(statements);
    if (results?.[0]?.meta?.changes !== 1 || results?.[1]?.meta?.changes !== 1) {
      return jsonResponse({ error: "Content draft and audit were not committed." }, 409);
    }
    if (isCollection) targetId = results?.[0]?.meta?.last_row_id;
    if (!positiveId(targetId)) {
      return jsonResponse({ error: "Content draft ID could not be verified." }, 503);
    }
  } catch {
    return jsonResponse({ error: "Content draft and audit were not committed." }, 503);
  }

  return jsonResponse({
    success: true,
    content: { id: targetId, status: "draft" },
    audit: { eventId, outcome: "executed", recorded: true },
    safety: {
      ownerAuthenticated: true,
      permissionGranted: true,
      permissionKey: CAPABILITY,
      auditRecordedAtomically: true,
      draftOnly: true,
      publishing: false,
      paidServices: false
    }
  }, isCollection ? 201 : 200);
}
