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
<title>Owner Companion Settings | Virtual Characters Studio</title>
<style>
:root{color-scheme:dark;--bg:#090a10;--panel:#141522;--line:#303044;--gold:#d9bd83;--muted:#a2a5b7;--text:#f4f1e9;--green:#83d6ad;--amber:#e9c27c;--red:#ff858b;--violet:#b6a8ed}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 12% 0%,#30243d 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(1080px,calc(100% - 28px));margin:0 auto;padding:34px 0 64px}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:18px;flex-wrap:wrap;margin-bottom:22px}
.eyebrow{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);font-weight:750}
h1{font:500 clamp(29px,5vw,43px)/1.12 Georgia,serif;margin:8px 0;color:#fff}
.subtitle{margin:0;color:var(--muted);max-width:680px}
.updated{font-size:12px;color:var(--muted)}
.panel{background:linear-gradient(145deg,rgba(25,26,41,.97),rgba(15,16,25,.97));border:1px solid var(--line);border-radius:16px;padding:20px;margin:16px 0;box-shadow:0 18px 48px rgba(0,0,0,.18)}
h2{font-size:17px;color:#f2e7d1;margin:0 0 10px}
.notice{border-left:3px solid var(--gold);background:#211e20;padding:13px 15px;border-radius:8px;color:#e9dfcc}
.notice strong{color:#fff}
.notice.locked{border-color:var(--amber)}
.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0}
.metric{background:#1b1c2b;border:1px solid var(--line);border-radius:12px;padding:14px}
.metric span{display:block;color:var(--muted);font-size:12px}
.metric strong{display:block;font-size:25px;margin-top:5px;color:#fff;font-variant-numeric:tabular-nums}
.list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px}
.permission{background:rgba(24,25,39,.9);border:1px solid var(--line);border-radius:13px;padding:16px;min-width:0}
.permission-top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
.permission h3{font-size:15px;margin:0 0 6px;color:#fff}
.description{font-size:13px;color:var(--muted);margin:0 0 13px}
.meta{display:flex;gap:7px;flex-wrap:wrap}
.pill{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:99px;padding:3px 9px;font-size:11px;color:var(--muted)}
.low{color:var(--green);border-color:#315b4c}.medium{color:var(--amber);border-color:#685333}.high,.critical{color:var(--red);border-color:#69363d}
.state{font-size:11px;font-weight:750;white-space:nowrap;border-radius:99px;padding:4px 9px;border:1px solid #69363d;color:var(--red)}
.state.enabled{border-color:#315b4c;color:var(--green)}
.key{display:block;color:#888da3;font:11px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;margin-top:12px}
.detail{font-size:12px;color:var(--muted);margin-top:10px}
.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
button{font:inherit;cursor:pointer;border:1px solid #66583e;border-radius:9px;padding:8px 12px;color:#f4e5c5;background:#292536}
button.primary{background:linear-gradient(135deg,#806a43,#4d3d31);border-color:#a88c5b;color:#fff}
button.revoke{border-color:#69363d;color:#ffb2b6;background:#2b1c25}
button:disabled{opacity:.45;cursor:not-allowed}
.link{color:var(--gold);text-decoration:none;font-size:13px}
.toolbar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:14px}
.empty{padding:18px;border:1px dashed var(--line);border-radius:10px;color:var(--muted)}
dialog{width:min(480px,calc(100% - 28px));border:1px solid #62543d;border-radius:16px;background:#171724;color:var(--text);padding:22px;box-shadow:0 24px 80px #000a}
dialog::backdrop{background:#05050bcc;backdrop-filter:blur(4px)}
dialog h2{margin-bottom:8px}
dialog p{color:var(--muted);font-size:13px}
footer{text-align:center;color:#777b8e;font-size:11px;margin-top:25px}
@media(max-width:700px){main{padding-top:23px}.list{grid-template-columns:1fr}.summary{grid-template-columns:1fr 1fr}.panel{padding:16px}}
</style>
</head>
<body>
<main>
<header>
 <div><div class="eyebrow">Virtual Characters Studio · Owner Console</div><h1>Owner Companion Settings</h1><p class="subtitle">Review and manage the Companion's granular permission boundaries.</p></div>
 <div class="updated" id="updated">Waiting for secure status…</div>
</header>
<section class="panel">
 <div class="notice locked" id="writeNotice"><strong>Checking permission controls.</strong> Permission changes remain unavailable until the server confirms that the owner-approved write feature is enabled.</div>
 <div class="summary">
  <div class="metric"><span>Available capabilities</span><strong id="total">—</strong></div>
  <div class="metric"><span>Enabled capabilities</span><strong id="enabled">—</strong></div>
  <div class="metric"><span>Approval-gated capabilities</span><strong id="gated">—</strong></div>
 </div>
 <div id="message" class="empty" role="status" aria-live="polite">Loading permission status from the protected owner API…</div>
 <div class="toolbar"><a class="link" href="/api/companion/owner/audit-history">Open audit history</a></div>
</section>
<section class="panel">
 <h2>Permission catalog</h2>
 <div id="permissions" class="list"></div>
</section>
<section class="panel">
 <h2>Security boundaries</h2>
 <p class="description">A permission grant does not execute an operation. High-risk actions continue to require separate owner approval for each action. Paid services, publishing, security changes and production changes remain separately controlled.</p>
 <div class="meta"><span class="pill">Owner authentication required</span><span class="pill">Server-side checks required</span><span class="pill">Audit entry required for every change</span><span class="pill">No self-escalation</span></div>
</section>
<footer>Owner-only settings · Granular permissions · Append-only audit trail · No action execution</footer>
</main>
<dialog id="confirmDialog" aria-labelledby="confirmTitle">
 <h2 id="confirmTitle">Confirm permission change</h2>
 <p id="confirmDescription"></p>
 <p id="confirmRisk"></p>
 <div class="toolbar">
  <button id="cancelChange" type="button">Cancel</button>
  <button id="confirmChange" class="primary" type="button">Confirm change</button>
 </div>
</dialog>
<script>
const message=document.getElementById("message");
const list=document.getElementById("permissions");
const dialog=document.getElementById("confirmDialog");
const writeNotice=document.getElementById("writeNotice");
let permissionItems=[];
let writesEnabled=false;
let pendingChange=null;
let saving=false;
function node(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=String(text);
 return element;
}
function render(payload){
 if(!payload||payload.success!==true||!Array.isArray(payload.permissions)||!payload.safety)throw new Error("The permission API returned an invalid response.");
 permissionItems=payload.permissions;
 writesEnabled=payload.safety.permissionWritesEnabled===true;
 const enabled=permissionItems.filter(item=>item.enabled===true).length;
 const gated=permissionItems.filter(item=>item.approval==="per_action").length;
 document.getElementById("total").textContent=String(permissionItems.length);
 document.getElementById("enabled").textContent=String(enabled);
 document.getElementById("gated").textContent=String(gated);
 writeNotice.classList.toggle("locked",!writesEnabled);
 writeNotice.textContent=writesEnabled
  ?"Permission controls are available. Every change requires your confirmation and is recorded in the append-only audit log. A grant never executes an operation."
  :"Read-only safety lock. The server has confirmed that permission writes are disabled. All controls remain locked; no permission can be changed from this page.";
 list.replaceChildren();
 for(const item of permissionItems){
  const card=node("article","permission");
  const top=node("div","permission-top");
  top.append(node("h3","",item.label),node("span","state"+(item.enabled?" enabled":""),item.enabled?"Enabled":"Disabled"));
  card.append(top,node("p","description",item.description));
  const tags=node("div","meta");
  tags.append(node("span","pill "+item.risk,item.risk.toUpperCase()+" RISK"));
  tags.append(node("span","pill",item.approval==="per_action"?"Owner approval per action":"No extra approval policy"));
  card.append(tags,node("code","key",item.capability));
  card.append(node("div","detail","Revision "+item.revision+" · "+(item.updatedAt?"Last changed: "+item.updatedAt:"No saved grant; secure default is disabled.")));
  const actions=node("div","actions");
  const change=node("button",item.enabled?"revoke":"primary",item.enabled?"Revoke permission":"Enable permission");
  change.type="button";
  change.dataset.capability=item.capability;
  change.dataset.enabled=item.enabled?"false":"true";
  change.disabled=!writesEnabled||saving;
  actions.append(change);
  card.append(actions);
  list.append(card);
 }
 document.getElementById("updated").textContent="Verified "+new Date(payload.generatedAt).toLocaleString("en-US");
 message.textContent=enabled===0?"All capabilities are disabled. The Companion remains in its default-deny state.":enabled+" of "+permissionItems.length+" capabilities are enabled. Review the audit history for every change.";
}
async function load(){
 try{
  const response=await fetch("/api/companion/owner/permissions",{method:"GET",headers:{"Accept":"application/json"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(payload.error||"Unable to load permissions (HTTP "+response.status+").");
  render(payload);
 }catch(error){
  writesEnabled=false;
  permissionItems=[];
  list.replaceChildren();
  writeNotice.textContent="Safety lock active. Permission controls are unavailable because secure status could not be verified.";
  message.textContent=error instanceof Error?error.message:"Unable to load permission status.";
  message.style.borderColor="#69363d";
 }
}
function openConfirmation(item,enabled){
 pendingChange={capability:item.capability,enabled,expectedRevision:item.revision,label:item.label,risk:item.risk};
 document.getElementById("confirmDescription").textContent=(enabled?"Enable ":"Revoke ")+item.label+"?";
 document.getElementById("confirmRisk").textContent="Risk: "+item.risk.toUpperCase()+". This changes only the permission grant; it does not execute an action. "+(item.approval==="per_action"?"Every sensitive operation will still require separate owner approval.":"The change will be recorded in the immutable audit log.");
 document.getElementById("confirmChange").textContent=enabled?"Enable permission":"Revoke permission";
 dialog.showModal();
}
list.addEventListener("click",event=>{
 const button=event.target.closest("button[data-capability]");
 if(!button||!writesEnabled||saving)return;
 const item=permissionItems.find(entry=>entry.capability===button.dataset.capability);
 if(!item)return;
 openConfirmation(item,button.dataset.enabled==="true");
});
document.getElementById("cancelChange").addEventListener("click",()=>{pendingChange=null;dialog.close();});
document.getElementById("confirmChange").addEventListener("click",async()=>{
 if(!pendingChange||!writesEnabled||saving)return;
 saving=true;
 const change=pendingChange;
 document.getElementById("confirmChange").disabled=true;
 try{
  const response=await fetch("/api/companion/owner/permissions",{method:"PUT",headers:{"Accept":"application/json","Content-Type":"application/json"},cache:"no-store",body:JSON.stringify({capability:change.capability,enabled:change.enabled,expectedRevision:change.expectedRevision})});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.success!==true)throw new Error(payload.error||"Permission change failed (HTTP "+response.status+").");
  dialog.close();
  message.textContent="Permission change saved and audit event recorded. Refreshing secure status…";
  await load();
 }catch(error){
  message.textContent=error instanceof Error?error.message:"Permission change failed.";
  message.style.borderColor="#69363d";
  dialog.close();
 }finally{
  pendingChange=null;
  saving=false;
  document.getElementById("confirmChange").disabled=false;
  for(const button of list.querySelectorAll("button[data-capability]"))button.disabled=!writesEnabled;
 }
});
load();
</script>
</body>
</html>`;
}

export async function handleOwnerCompanionSettingsPageRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/companion/owner/settings") return null;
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
