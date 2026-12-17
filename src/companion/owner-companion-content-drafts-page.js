import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
    }
  });
}

function renderPage() {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#090a10">
<title>Content Drafts | Virtual Characters Studio</title>
<style>
:root{color-scheme:dark;--bg:#090a10;--panel:#151624;--line:#303044;--gold:#d9bd83;--muted:#a2a5b7;--text:#f4f1e9;--green:#83d6ad;--amber:#e9c27c;--red:#ff858b}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(ellipse at 12% 0%,#30243d 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,sans-serif}
main{width:min(1120px,calc(100% - 28px));margin:auto;padding:30px 0 60px}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;margin-bottom:20px}
.eyebrow{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);font-weight:750}
h1{font:500 clamp(29px,5vw,43px)/1.12 Georgia,serif;margin:8px 0;color:#fff}
.subtitle{margin:0;color:var(--muted);max-width:700px}
nav{display:flex;gap:14px;flex-wrap:wrap}a{color:var(--gold);text-decoration:none;font-size:13px}
.panel{background:linear-gradient(145deg,rgba(25,26,41,.97),rgba(15,16,25,.97));border:1px solid var(--line);border-radius:16px;padding:20px;margin:16px 0}
h2{font-size:17px;color:#f2e7d1;margin:0 0 12px}
.notice{border-left:3px solid var(--gold);background:#211e20;padding:12px 14px;border-radius:8px;color:#e9dfcc;margin-bottom:16px}
.notice strong{color:#fff}.notice.locked{border-color:var(--amber)}
.layout{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(300px,.9fr);gap:16px;align-items:start}
.draft-list{display:grid;gap:10px}
.draft{background:#1b1c2b;border:1px solid var(--line);border-radius:12px;padding:14px;cursor:pointer}
.draft.selected{border-color:var(--gold);box-shadow:0 0 0 1px #d9bd8340}
.draft h3{font-size:15px;margin:0 0 4px;color:#fff;overflow-wrap:anywhere}
.meta{font-size:12px;color:var(--muted);display:flex;gap:8px;flex-wrap:wrap}
.pill{border:1px solid var(--line);border-radius:99px;padding:2px 8px;font-size:11px;color:var(--green)}
.empty{padding:18px;border:1px dashed var(--line);border-radius:10px;color:var(--muted)}
label{display:block;color:#d8d3c8;font-size:12px;margin:12px 0 5px}
input,textarea{width:100%;font:inherit;color:var(--text);background:#0e0f19;border:1px solid #39394d;border-radius:9px;padding:11px}
textarea{min-height:170px;resize:vertical}
.actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:14px}
button{font:inherit;cursor:pointer;border:1px solid #66583e;border-radius:9px;padding:9px 13px;color:#f4e5c5;background:#292536}
button.primary{background:linear-gradient(135deg,#806a43,#4d3d31);border-color:#a88c5b;color:#fff}
button:disabled,input:disabled,textarea:disabled{opacity:.45;cursor:not-allowed}
#status{color:var(--muted);font-size:13px;min-height:24px;margin-top:12px}
small{color:var(--muted)}.field-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
@media(max-width:760px){main{padding-top:22px}.layout{grid-template-columns:1fr}.panel{padding:15px}.field-row{grid-template-columns:1fr}}
</style>
</head>
<body>
<main>
<header>
 <div><div class="eyebrow">Virtual Characters Studio · Owner Console</div><h1>Content Drafts</h1><p class="subtitle">Review and edit unpublished content created in VCS. This workspace cannot publish or send content.</p></div>
 <nav><a href="/api/companion/owner/overview">Owner overview</a><a href="/api/companion/owner/settings">Permissions</a><a href="/api/companion/owner/audit-history">Audit history</a></nav>
</header>
<section class="panel">
 <div class="notice locked" id="safetyNotice"><strong>Draft-only workspace.</strong> Publishing, external communication and paid services are not available here.</div>
 <div class="layout">
  <section><div class="actions" style="margin:0 0 12px"><button id="refresh" type="button">Refresh drafts</button><button id="newDraft" class="primary" type="button">New draft</button></div><div id="draftList" class="draft-list" aria-live="polite"><div class="empty">Loading drafts…</div></div></section>
  <section>
   <h2 id="editorTitle">Select a draft</h2>
   <form id="draftForm">
    <div class="field-row">
     <div><label for="characterId">Character ID</label><input id="characterId" type="number" min="1" step="1" required></div>
     <div><label for="contentType">Content type</label><input id="contentType" maxlength="80" required placeholder="short_video, post, script…"></div>
    </div>
    <label for="title">Title</label><input id="title" maxlength="240" placeholder="Draft title">
    <label for="platform">Platform</label><input id="platform" maxlength="80" placeholder="YouTube, Instagram…">
    <label for="script">Script / content</label><textarea id="script" maxlength="12000" placeholder="Write or revise the unpublished content…"></textarea>
    <div class="actions"><button id="save" class="primary" type="submit">Save draft</button><button id="clear" type="button">Clear editor</button></div>
   </form>
   <div id="status" role="status" aria-live="polite"></div>
   <small>Changes are saved only as drafts and recorded in the Owner Companion audit history. The form never accepts a publishing status or media URL.</small>
  </section>
 </div>
</section>
</main>
<script>
const list=document.getElementById("draftList");
const form=document.getElementById("draftForm");
const statusLine=document.getElementById("status");
const saveButton=document.getElementById("save");
let drafts=[];
let selectedId=null;
let canWrite=false;
function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;}
function setStatus(text,isError=false){statusLine.textContent=text;statusLine.style.color=isError?"#ff858b":"#a2a5b7";}
function setFormEnabled(enabled){for(const field of form.querySelectorAll("input,textarea,button"))field.disabled=!enabled;}
function clearEditor(){
 selectedId=null;form.reset();document.getElementById("editorTitle").textContent="New draft";
 document.getElementById("characterId").disabled=!canWrite;
 document.getElementById("contentType").disabled=!canWrite;
 document.getElementById("title").disabled=!canWrite;
 document.getElementById("platform").disabled=!canWrite;
 document.getElementById("script").disabled=!canWrite;
 saveButton.disabled=!canWrite;
 for(const card of list.querySelectorAll(".draft"))card.classList.remove("selected");
}
function selectDraft(draft){
 selectedId=draft.id;
 document.getElementById("editorTitle").textContent="Edit draft #"+draft.id;
 document.getElementById("characterId").value=String(draft.character_id);
 document.getElementById("contentType").value=draft.content_type||"";
 document.getElementById("title").value=draft.title||"";
 document.getElementById("platform").value=draft.platform||"";
 document.getElementById("script").value=draft.script||"";
 for(const card of list.querySelectorAll(".draft"))card.classList.toggle("selected",card.dataset.id===String(draft.id));
 setFormEnabled(canWrite);
}
function renderDrafts(){
 list.replaceChildren();
 if(!drafts.length){list.append(el("div","empty","No unpublished drafts found. Create your first draft using the New draft button."));return;}
 for(const draft of drafts){
  const card=el("article","draft");card.dataset.id=String(draft.id);card.tabIndex=0;card.setAttribute("role","button");
  card.append(el("h3","",draft.title||"Untitled draft #"+draft.id));
  card.append(el("div","meta",(draft.character_name||"Character #"+draft.character_id)+" · "+(draft.content_type||"Unspecified type")));
  const tags=el("div","meta");tags.style.marginTop="8px";tags.append(el("span","pill","DRAFT"),el("span","",draft.platform||"No platform"));
  card.append(tags);
  card.addEventListener("click",()=>selectDraft(draft));
  card.addEventListener("keydown",event=>{if(event.key==="Enter"||event.key===" "){event.preventDefault();selectDraft(draft);}});
  list.append(card);
 }
 if(selectedId!==null){const current=drafts.find(d=>d.id===selectedId);if(current)selectDraft(current);else clearEditor();}
}
async function loadPermissions(){
 const response=await fetch("/api/companion/owner/permissions",{headers:{Accept:"application/json"},cache:"no-store"});
 const body=await response.json().catch(()=>({}));
 if(!response.ok||body.success!==true)throw new Error(body.error||"Permission status could not be verified.");
 const grant=body.permissions.find(item=>item.capability==="content_draft_write");
 canWrite=body.safety.permissionWritesEnabled===true&&grant?.enabled===true;
 document.getElementById("safetyNotice").textContent=canWrite
  ?"Draft-only workspace. Draft creation and editing are enabled by your owner permission. Publishing, external communication and paid services remain unavailable."
  :"Read-only draft workspace. Enable the content_draft_write permission in Owner Companion Settings to create or edit drafts. Publishing is never available here.";
}
async function loadDrafts(){
 list.replaceChildren(el("div","empty","Loading drafts…"));
 const response=await fetch("/api/companion/owner/content",{headers:{Accept:"application/json"},cache:"no-store"});
 const body=await response.json().catch(()=>({}));
 if(!response.ok||body.success!==true)throw new Error(body.error||"Drafts could not be loaded.");
 drafts=body.drafts;
 renderDrafts();
}
document.getElementById("refresh").addEventListener("click",async()=>{try{await loadDrafts();setStatus("Draft list refreshed.");}catch(error){setStatus(error.message,true);}});
document.getElementById("newDraft").addEventListener("click",()=>{clearEditor();setStatus(canWrite?"Create a new unpublished draft.":"Draft editing is locked until the owner enables the permission.",!canWrite);});
document.getElementById("clear").addEventListener("click",()=>{clearEditor();setStatus("Editor cleared.");});
form.addEventListener("submit",async event=>{
 event.preventDefault();
 if(!canWrite)return;
 const payload={
  character_id:Number(document.getElementById("characterId").value),
  content_type:document.getElementById("contentType").value.trim(),
  title:document.getElementById("title").value,
  platform:document.getElementById("platform").value,
  script:document.getElementById("script").value
 };
 saveButton.disabled=true;setStatus("Saving draft and audit event…");
 try{
  const url=selectedId===null?"/api/companion/owner/content":"/api/companion/owner/content/"+selectedId;
  const response=await fetch(url,{method:selectedId===null?"POST":"PATCH",headers:{"Content-Type":"application/json","Accept":"application/json"},cache:"no-store",body:JSON.stringify(payload)});
  const body=await response.json().catch(()=>({}));
  if(!response.ok||body.success!==true)throw new Error(body.error||"Draft save failed (HTTP "+response.status+").");
  const savedId=body.content.id;selectedId=savedId;
  await loadDrafts();setStatus("Draft #"+savedId+" saved. Audit event recorded.");
 }catch(error){setStatus(error.message,true);}
 finally{saveButton.disabled=!canWrite;}
});
async function initialize(){
 try{await loadPermissions();await loadDrafts();clearEditor();setStatus(canWrite?"Draft workspace ready.":"Drafts are visible in read-only mode.");}
 catch(error){list.replaceChildren(el("div","empty",error.message));setStatus(error.message,true);setFormEnabled(false);}
}
initialize();
</script>
</body>
</html>`;
}

export async function handleOwnerCompanionContentDraftsPageRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/companion/owner/content-drafts") return null;
  if (request.method !== "GET") return htmlResponse("Method not allowed.", 405);
  const resolution = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
  if (!resolution.ok) {
    return htmlResponse(
      resolution.status === 503 ? "Owner authentication is not configured." : "Unauthorized.",
      resolution.status
    );
  }
  return htmlResponse(renderPage());
}
