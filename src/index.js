
import { listProviders } from "./ai/provider-registry.js";
import {
  registerAdapter,
  hasAdapter
} from "./ai/adapter-registry.js";
import { mockAdapter } from "./ai/adapters/mock-adapter.js";
import { cloudflareAdapter } from "./ai/adapters/cloudflare-adapter.js";
import { generateWithAI } from "./ai/ai-service.js";

if (!hasAdapter("mock")) registerAdapter("mock", mockAdapter);
if (!hasAdapter("cloudflare")) registerAdapter("cloudflare", cloudflareAdapter);

const PROFILE_FIELDS = [
  "personality",
  "backstory",
  "appearance",
  "voice_description",
  "language",
  "target_audience"
];

const CHARACTER_FIELDS = [
  "name",
  "character_type",
  "description",
  "status"
];

function errorResponse(message, status = 400) {
  return Response.json({ error: message }, { status });
}

async function readBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function isText(value) {
  return value === null || typeof value === "string";
}

async function authorize(request, env) {
  if (!env.ADMIN_API_TOKEN) {
    return errorResponse("Admin API token is not configured.", 503);
  }

  if (
    request.headers.get("Authorization") !==
    `Bearer ${env.ADMIN_API_TOKEN}`
  ) {
    return errorResponse("Unauthorized.", 401);
  }

  return null;
}

async function getCharacter(db, id) {
  return db.prepare(`
    SELECT
      c.id,
      c.project_id,
      c.name,
      c.character_type,
      c.description,
      c.status,
      c.created_at,
      p.personality,
      p.backstory,
      p.appearance,
      p.voice_description,
      p.language,
      p.target_audience
    FROM characters c
    LEFT JOIN character_profiles p
      ON p.character_id = c.id
    WHERE c.id = ?
  `).bind(id).first();
}

async function listCharacters(db) {
  const result = await db.prepare(`
    SELECT
      c.id,
      c.project_id,
      c.name,
      c.character_type,
      c.description,
      c.status,
      c.created_at,
      p.personality,
      p.backstory,
      p.appearance,
      p.voice_description,
      p.language,
      p.target_audience
    FROM characters c
    LEFT JOIN character_profiles p
      ON p.character_id = c.id
    ORDER BY c.id DESC
  `).all();

  return result.results || [];
}

function validateProfile(profile) {
  if (
    !profile ||
    typeof profile !== "object" ||
    Array.isArray(profile)
  ) {
    return "profile must be a JSON object.";
  }

  for (const field of PROFILE_FIELDS) {
    if (
      Object.prototype.hasOwnProperty.call(profile, field) &&
      !isText(profile[field])
    ) {
      return `profile.${field} must be a string or null.`;
    }
  }

  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method;
    const path = url.pathname;

    try {
      if (path === "/") {
        return Response.json({
          name: "Virtual Characters Studio",
          status: "online",
          version: "0.3.0"
        });
      }

      if (path === "/health") {
        return Response.json({
          status: "healthy",
          timestamp: new Date().toISOString()
        });
      }

      // ADMIN SECRET TEST PAGE
      if (path === "/admin-token-test" && method === "GET") {
        return new Response(`<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Secret Test</title>
<style>
body{font-family:Arial;background:#111827;color:white;padding:30px}
input,button{width:100%;padding:14px;margin-top:14px;box-sizing:border-box;border-radius:8px}
button{background:#2563eb;color:white;border:0;font-size:16px}
</style>
</head>
<body>
<h2>تست کلید امنیتی</h2>
<input id="token" type="password" placeholder="رمز ADMIN_API_TOKEN">
<button onclick="testToken()">تست Secret</button>
<p id="result"></p>
<script>
async function testToken(){
 const token=document.getElementById("token").value;
 const result=document.getElementById("result");
 result.textContent="در حال بررسی...";
 try{
  const response=await fetch("/api/admin/token-check",{
   method:"POST",
   headers:{
    "Authorization":"Bearer "+token,
    "Content-Type":"application/json"
   },
   body:"{}"
  });
  const data=await response.json();
  result.textContent=response.ok
   ?"✅ Secret درست تنظیم شده است."
   :"❌ Secret تأیید نشد: "+data.error;
 }catch(e){
  result.textContent="خطا در اتصال";
 }
}
</script>
</body>
</html>`, {
          headers: {
            "Content-Type": "text/html; charset=UTF-8",
            "Cache-Control": "no-store"
          }
        });
      }

      // VERIFY ADMIN SECRET
      if (path === "/api/admin/token-check" && method === "POST") {
        const authError = await authorize(request, env);
        if (authError) return authError;

        return Response.json({
          success: true,
          message: "Secret is valid."
        });
      }

      if (path === "/api/db-check") {
        const result = await env.DB
          .prepare("SELECT COUNT(*) AS total FROM projects")
          .first();

        return Response.json({
          database: "connected",
          projects_count: result.total
        });
      }

      // LIST CHARACTERS
      if (path === "/api/characters" && method === "GET") {
        const characters = await listCharacters(env.DB);

        return Response.json({
          success: true,
          total: characters.length,
          characters
        });
      }

      // CREATE CHARACTER
      if (path === "/api/characters" && method === "POST") {
        const authError = await authorize(request, env);
        if (authError) return authError;

        const body = await readBody(request);

        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return errorResponse("Invalid JSON body.");
        }

        const projectId = Number(body.project_id);

        if (!Number.isSafeInteger(projectId) || projectId <= 0) {
          return errorResponse("Valid project_id is required.");
        }

        if (typeof body.name !== "string" || !body.name.trim()) {
          return errorResponse("Character name is required.");
        }

        for (const field of ["character_type", "description"]) {
          if (
            body[field] !== undefined &&
            !isText(body[field])
          ) {
            return errorResponse(`${field} must be a string or null.`);
          }
        }

        const status = body.status ?? "draft";

        if (!["draft", "active", "paused", "archived"].includes(status)) {
          return errorResponse("Invalid character status.");
        }

        if (body.profile !== undefined && body.profile !== null) {
          const profileError = validateProfile(body.profile);
          if (profileError) return errorResponse(profileError);
        }

        const project = await env.DB
          .prepare("SELECT id FROM projects WHERE id = ?")
          .bind(projectId)
          .first();

        if (!project) {
          return errorResponse("Project not found.", 404);
        }

        const inserted = await env.DB.prepare(`
          INSERT INTO characters (
            project_id,
            name,
            character_type,
            description,
            status
          )
          VALUES (?, ?, ?, ?, ?)
        `).bind(
          projectId,
          body.name.trim(),
          body.character_type ?? null,
          body.description ?? null,
          status
        ).run();

        const characterId = inserted.meta?.last_row_id;

        if (!characterId) {
          return errorResponse("Character creation failed.", 500);
        }

        if (body.profile) {
          try {
            await env.DB.prepare(`
              INSERT INTO character_profiles (
                character_id,
                personality,
                backstory,
                appearance,
                voice_description,
                language,
                target_audience
              )
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `).bind(
              characterId,
              body.profile.personality ?? null,
              body.profile.backstory ?? null,
              body.profile.appearance ?? null,
              body.profile.voice_description ?? null,
              body.profile.language ?? null,
              body.profile.target_audience ?? null
            ).run();
          } catch (error) {
            await env.DB.prepare(
              "DELETE FROM characters WHERE id = ?"
            ).bind(characterId).run();

            throw error;
          }
        }

        return Response.json({
          success: true,
          character: await getCharacter(env.DB, characterId)
        }, { status: 201 });
      }

      // CHARACTER BY ID
      const match = path.match(/^\/api\/characters\/(\d+)$/);

      if (match) {
        const id = Number(match[1]);

        if (!Number.isSafeInteger(id) || id <= 0) {
          return errorResponse("Invalid character ID.");
        }

        // GET CHARACTER
        if (method === "GET") {
          const character = await getCharacter(env.DB, id);

          if (!character) {
            return errorResponse("Character not found.", 404);
          }

          return Response.json({
            success: true,
            character
          });
        }

        // UPDATE CHARACTER
        if (method === "PATCH") {
          const authError = await authorize(request, env);
          if (authError) return authError;

          const body = await readBody(request);

          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return errorResponse("Invalid JSON body.");
          }

          const current = await getCharacter(env.DB, id);

          if (!current) {
            return errorResponse("Character not found.", 404);
          }

          const updates = [];
          const values = [];

          for (const field of CHARACTER_FIELDS) {
            if (!Object.prototype.hasOwnProperty.call(body, field)) {
              continue;
            }

            if (!isText(body[field])) {
              return errorResponse(`${field} must be a string or null.`);
            }

            if (
              field === "name" &&
              (typeof body.name !== "string" || !body.name.trim())
            ) {
              return errorResponse("Name cannot be empty.");
            }

            if (
              field === "status" &&
              !["draft", "active", "paused", "archived"].includes(body.status)
            ) {
              return errorResponse("Invalid character status.");
            }

            updates.push(`${field} = ?`);
            values.push(field === "name" ? body.name.trim() : body[field]);
          }

          if (updates.length) {
            values.push(id);

            await env.DB.prepare(`
              UPDATE characters
              SET ${updates.join(", ")}
              WHERE id = ?
            `).bind(...values).run();
          }

          // PARTIAL PROFILE UPDATE
          if (body.profile !== undefined) {
            const profileError = validateProfile(body.profile);
            if (profileError) return errorResponse(profileError);

            const profile = body.profile;
            const suppliedFields = PROFILE_FIELDS.filter(field =>
              Object.prototype.hasOwnProperty.call(profile, field)
            );

            if (suppliedFields.length > 0) {
              const columns = suppliedFields.join(", ");
              const placeholders = suppliedFields.map(() => "?").join(", ");

              const updateClause = suppliedFields
                .map(field => `${field} = excluded.${field}`)
                .join(", ");

              const profileValues = suppliedFields.map(
                field => profile[field]
              );

              await env.DB.prepare(`
                INSERT INTO character_profiles (
                  character_id,
                  ${columns}
                )
                VALUES (?, ${placeholders})
                ON CONFLICT(character_id) DO UPDATE SET
                  ${updateClause}
              `).bind(id, ...profileValues).run();
            }
          }

          return Response.json({
            success: true,
            character: await getCharacter(env.DB, id)
          });
        }

        // ARCHIVE CHARACTER
        if (method === "DELETE") {
          const authError = await authorize(request, env);
          if (authError) return authError;

          const current = await getCharacter(env.DB, id);

          if (!current) {
            return errorResponse("Character not found.", 404);
          }

          await env.DB.prepare(`
            UPDATE characters
            SET status = 'archived'
            WHERE id = ?
          `).bind(id).run();

          return Response.json({
            success: true,
            archived: true,
            character_id: id
          });
        }
      }

      // AI PROVIDERS
      if (path === "/api/ai/providers") {
        const providers = listProviders();

        return Response.json({
          providers,
          total: providers.length
        });
      }

      // MOCK AI TEST
      if (path === "/api/ai/mock-test") {
        const result = await generateWithAI({
          provider: "mock",
          task: "system_test",
          input: {
            message: "Test the complete AI execution pipeline."
          }
        }, { env });

        return Response.json({
          test: "successful",
          result
        });
      }

      // AI FAILURE TEST
      if (path === "/api/ai/failure-test") {
        try {
          await generateWithAI({
            provider: "mock",
            task: "failure_test",
            input: {
              message: "Test AI failure logging."
            }
          }, {
            env,
            forceFailure: true
          });

          return Response.json({
            test: "failed",
            message: "Expected failure was not triggered."
          });
        } catch (error) {
          return Response.json({
            test: "successful",
            failure_simulated: true,
            error: error.message
          }, { status: 500 });
        }
      }

      // CLOUDFLARE AI TEST
      if (path === "/api/ai/cloudflare-test") {
        const result = await generateWithAI({
          provider: "cloudflare",
          task: "system_test",
          input: {
            message: "Reply with: Virtual Characters Studio AI is working."
          }
        }, { env });

        return Response.json({
          test: "successful",
          result
        });
      }

      return errorResponse("Not found.", 404);

    } catch (error) {
      return Response.json({
        error: "Internal server error.",
        message: error.message
      }, { status: 500 });
    }
  }
};
