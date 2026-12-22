
import { listProviders } from "./ai/provider-registry.js";
import {
  registerAdapter,
  hasAdapter
} from "./ai/adapter-registry.js";
import { mockAdapter } from "./ai/adapters/mock-adapter.js";
import { cloudflareAdapter } from "./ai/adapters/cloudflare-adapter.js";
import { generateWithAI } from "./ai/ai-service.js";
import { prepareCharacterCreation } from "./characters/character-identity-service.js";
import { handleCharacterIdentityReferenceRoute } from "./characters/character-identity-reference-route.js";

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
      c.id, c.project_id, c.name, c.character_type,
      c.description, c.status, c.created_at,
      p.personality, p.backstory, p.appearance,
      p.voice_description, p.language, p.target_audience
    FROM characters c
    LEFT JOIN character_profiles p ON p.character_id = c.id
    WHERE c.id = ?
  `).bind(id).first();
}

async function listCharacters(db) {
  const result = await db.prepare(`
    SELECT
      c.id, c.project_id, c.name, c.character_type,
      c.description, c.status, c.created_at,
      p.personality, p.backstory, p.appearance,
      p.voice_description, p.language, p.target_audience
    FROM characters c
    LEFT JOIN character_profiles p ON p.character_id = c.id
    ORDER BY c.id DESC
  `).all();

  return result.results || [];
}

function validateProfile(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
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

function studioPage() {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#111827">
<title>Virtual Characters Studio</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:20px;background:#111827;color:#f9fafb;font-family:Arial,sans-serif}
main{max-width:650px;margin:auto}
h1{font-size:25px;margin-bottom:8px}
.sub{color:#9ca3af;margin-bottom:25px}
.panel{background:#1f2937;padding:18px;border-radius:14px;margin-bottom:18px}
label{display:block;margin:15px 0 7px;font-size:14px;color:#d1d5db}
input,textarea,select{width:100%;padding:13px;border:1px solid #374151;border-radius:8px;background:#111827;color:white;font-size:15px}
textarea{min-height:75px;resize:vertical}
button{width:100%;padding:15px;margin-top:18px;border:0;border-radius:9px;background:#2563eb;color:white;font-size:16px;font-weight:bold}
button:disabled{opacity:.5}
#result{white-space:pre-wrap;line-height:1.8;margin-top:15px}
.character{padding:13px;margin-top:10px;background:#111827;border-radius:9px}
.character-language{font-size:13px;color:#93c5fd;margin:7px 0 0}
.small{font-size:12px;color:#9ca3af}
</style>
</head>
<body>
<main>
<h1>Virtual Characters Studio</h1>
<p class="sub">مرکز ساخت و مدیریت کاراکترهای هوش مصنوعی</p>

<section class="panel">
<h3>کلید امنیتی</h3>
<label>ADMIN_API_TOKEN</label>
<input id="token" type="password" autocomplete="off" placeholder="رمز امنیتی خودت را وارد کن">
<p class="small">رمز فقط برای درخواست فعلی استفاده می‌شود و ذخیره نخواهد شد.</p>
</section>

<section class="panel">
<h3>ساخت کاراکتر جدید</h3>

<label>نام کاراکتر</label>
<input id="name" value="Ragnar" placeholder="نام کاراکتر">

<label>نوع کاراکتر</label>
<input id="type" value="AI storyteller" placeholder="مثلاً AI storyteller">

<label>توضیحات</label>
<textarea id="description" placeholder="توضیح کوتاه درباره کاراکتر">Original virtual character for fantasy and sci-fi storytelling.</textarea>

<label>شخصیت و رفتار</label>
<textarea id="personality">Bold, curious, strategic and intelligent.</textarea>

<label>داستان پیشینه</label>
<textarea id="backstory">An original virtual storyteller exploring fictional worlds and extraordinary adventures.</textarea>

<label>ظاهر</label>
<textarea id="appearance">Viking-inspired fantasy style, distinctive appearance.</textarea>

<label>توصیف صدا</label>
<textarea id="voice">Deep, calm and cinematic narrator voice.</textarea>

<label>زبان اصلی</label>
<input id="language" value="English">

<label>مخاطبان هدف</label>
<input id="audience" value="Sci-fi and fantasy audience">

<label>وضعیت</label>
<select id="status">
<option value="draft">پیش‌نویس</option>
<option value="active">فعال</option>
<option value="paused">متوقف</option>
</select>

<button id="createButton" onclick="createCharacter()">ساخت کاراکتر</button>
<div id="result"></div>
</section>

<section class="panel">
<h3>کاراکترهای ثبت‌شده</h3>
<button onclick="loadCharacters()">بارگذاری فهرست کاراکترها</button>
<div id="characters"></div>
</section>
</main>

<script>
function getToken(){
 return document.getElementById("token").value.trim();
}

async function createCharacter(){
 const token=getToken();
 const result=document.getElementById("result");
 const button=document.getElementById("createButton");

 if(!token){
  result.textContent="ابتدا رمز امنیتی را وارد کن.";
  return;
 }

 const body={
  project_id:1,
  name:document.getElementById("name").value.trim(),
  character_type:document.getElementById("type").value.trim(),
  description:document.getElementById("description").value.trim(),
  status:document.getElementById("status").value,
  profile:{
   personality:document.getElementById("personality").value,
   backstory:document.getElementById("backstory").value,
   appearance:document.getElementById("appearance").value,
   voice_description:document.getElementById("voice").value,
   language:document.getElementById("language").value,
   target_audience:document.getElementById("audience").value
  }
 };

 button.disabled=true;
 result.textContent="در حال ساخت کاراکتر...";

 try{
  const response=await fetch("/api/characters",{
   method:"POST",
   headers:{
    "Authorization":"Bearer "+token,
    "Content-Type":"application/json"
   },
   body:JSON.stringify(body)
  });

  const data=await response.json();

  if(!response.ok){
   result.textContent="خطا: "+(data.error||"Creation failed");
   return;
  }

  result.textContent="✅ کاراکتر با موفقیت ساخته شد. شناسه: "+data.character.id;
  await loadCharacters();
 }catch(error){
  result.textContent="خطا در اتصال به سرور.";
 }finally{
  button.disabled=false;
 }
}

async function loadCharacters(){
 const container=document.getElementById("characters");
 const token=getToken();

 container.textContent="در حال دریافت اطلاعات...";

 try{
  const headers=token?{"Authorization":"Bearer "+token}:{};
  const response=await fetch("/api/characters",{headers});
  const data=await response.json();

  if(!response.ok){
   container.textContent="خطا در دریافت فهرست.";
   return;
  }

  if(!data.characters.length){
   container.textContent="هنوز کاراکتری ثبت نشده است.";
   return;
  }

  container.innerHTML="";

  data.characters.forEach(character=>{
   const item=document.createElement("div");
   item.className="character";

   const title=document.createElement("strong");
   title.textContent=character.name;

   const details=document.createElement("p");
   details.textContent="شناسه: "+character.id+" | وضعیت: "+character.status;

   const language=document.createElement("p");
   language.className="character-language";
   language.textContent="🌐 "+(
    typeof character.language === "string" && character.language.trim()
     ? character.language.trim()
     : "Not set"
   );

   item.append(title,details,language);
   container.appendChild(item);
  });
 }catch(error){
  container.textContent="خطا در اتصال.";
 }
}
</script>
</body>
</html>`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method;
    const path = url.pathname;

    try {
    const identityReferenceResponse =
      await handleCharacterIdentityReferenceRoute(request, env);

    if (identityReferenceResponse) {
      return identityReferenceResponse;
    }
      if (path === "/") {
        return Response.json({
          name: "Virtual Characters Studio",
          status: "online",
          version: "0.4.0"
        });
      }

      if (path === "/health") {
        return Response.json({
          status: "healthy",
          timestamp: new Date().toISOString()
        });
      }

      // CHARACTER STUDIO PAGE
      if (path === "/character-studio" && method === "GET") {
        return new Response(studioPage(), {
          headers: {
            "Content-Type": "text/html; charset=UTF-8",
            "Cache-Control": "no-store"
          }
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
        if (method !== "GET") {
          return errorResponse("Method not allowed.", 405);
        }

        const authError = await authorize(request, env);
        if (authError) return authError;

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
        const authError = await authorize(request, env);
        if (authError) return authError;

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
          if (body[field] !== undefined && !isText(body[field])) {
            return errorResponse(`${field} must be a string or null.`);
          }
        }

        let prepared;

        try {
          prepared = prepareCharacterCreation(body);
        } catch (error) {
          return errorResponse(error.message);
        }

        const characterData = prepared.character;
        const profileData = prepared.profile;

        const project = await env.DB
          .prepare("SELECT id FROM projects WHERE id = ?")
          .bind(projectId)
          .first();

        if (!project) {
          return errorResponse("Project not found.", 404);
        }

        const inserted = await env.DB.prepare(`
          INSERT INTO characters (
            project_id, name, character_type, description, status
          )
          VALUES (?, ?, ?, ?, ?)
        `).bind(
          projectId,
          characterData.name,
          characterData.character_type,
          characterData.description,
          characterData.status
        ).run();

        const characterId = inserted.meta?.last_row_id;

        if (!characterId) {
          return errorResponse("Character creation failed.", 500);
        }

        if (body.profile) {
          try {
            await env.DB.prepare(`
              INSERT INTO character_profiles (
                character_id, personality, backstory, appearance,
                voice_description, language, target_audience
              )
              VALUES (?, ?, ?, ?, ?, ?, ?)
            `).bind(
              characterId,
              profileData.personality,
              profileData.backstory,
              profileData.appearance,
              profileData.voice_description,
              profileData.language,
              profileData.target_audience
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

        if (method === "GET") {
          const authError = await authorize(request, env);
          if (authError) return authError;

          const character = await getCharacter(env.DB, id);

          if (!character) {
            return errorResponse("Character not found.", 404);
          }

          return Response.json({ success: true, character });
        }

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
            if (!Object.prototype.hasOwnProperty.call(body, field)) continue;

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

              const profileValues = suppliedFields.map(field => profile[field]);

              await env.DB.prepare(`
                INSERT INTO character_profiles (
                  character_id, ${columns}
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
        if (method !== "POST") {
          return errorResponse("Method not allowed.", 405);
        }

        const authError = await authorize(request, env);
        if (authError) return authError;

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
        if (method !== "POST") {
          return errorResponse("Method not allowed.", 405);
        }

        const authError = await authorize(request, env);
        if (authError) return authError;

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
        if (method !== "POST") {
          return errorResponse("Method not allowed.", 405);
        }

        const authError = await authorize(request, env);
        if (authError) return authError;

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
