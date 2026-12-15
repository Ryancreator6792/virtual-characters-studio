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
.empty{padding:18px;border:1px dashed var(--line);border-radius:10px;color:var(--muted)}
footer{text-align:center;color:#777b8e;font-size:11px;margin-top:25px}
@media(max-width:700px){main{padding-top:23px}.list{grid-template-columns:1fr}.summary{grid-template-columns:1fr 1fr}.panel{padding:16px}}
</style>
</head>
<body>
<main>
<header>
 <div><div class="eyebrow">Virtual Characters Studio · Owner Console</div><h1>Owner Companion Settings</h1><p class="subtitle">Review the Companion's permission boundaries, risk levels and approval requirements.</p></div>
 <div class="updated" id="updated">Waiting for secure status…</div>
</header>
<section class="panel">
 <div class="notice"><strong>Read-only setup stage.</strong> This page only displays permission status. It cannot enable, disable or execute any capability. All write permissions remain off unless separately approved and securely rolled out.</div>
 <div class="summary">
  <div class="metric"><span>Available capabilities</span><strong id="total">—</strong></div>
  <div class="metric"><span>Enabled capabilities</span><strong id="enabled">—</strong></div>
  <div class="metric"><span>Approval-gated capabilities</span><strong id="gated">—</strong></div>
 </div>
 <div id="message" class="empty" role="status" aria-live="polite">Loading permission status from the protected owner API…</div>
</section>
<section class="panel">
 <h2>Permission catalog</h2>
 <div id="permissions" class="list"></div>
</section>
<section class="panel">
 <h2>Security boundaries</h2>
 <p class="description">A permission grant does not itself execute an operation. High-risk actions continue to require separate owner approval at the moment of action. Paid services, publishing, security changes and production changes remain separately controlled.</p>
 <div class="meta"><span class="pill">Owner authentication required</span><span class="pill">Server-side checks required</span><span class="pill">Audit trail required</span><span class="pill">No self-escalation</span></div>
</section>
<footer>Owner-only settings · Read-only view · No permission changes or action execution</footer>
</main>
<script>
const message=document.getElementById("message");
const list=document.getElementById("permissions");
function node(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=String(text);
 return element;
}
function render(payload){
 if(!payload||payload.success!==true||!Array.isArray(payload.permissions))throw new Error("The permission API returned an invalid response.");
 const permissions=payload.permissions;
 const enabled=permissions.filter(item=>item.enabled===true).length;
 const gated=permissions.filter(item=>item.approval==="per_action").length;
 document.getElementById("total").textContent=String(permissions.length);
 document.getElementById("enabled").textContent=String(enabled);
 document.getElementById("gated").textContent=String(gated);
 list.replaceChildren();
 for(const item of permissions){
  const card=node("article","permission");
  const top=node("div","permission-top");
  const title=node("h3","",item.label);
  const state=node("span","state"+(item.enabled?" enabled":""),item.enabled?"Enabled":"Disabled");
  top.append(title,state);
  card.append(top,node("p","description",item.description));
  const tags=node("div","meta");
  tags.append(node("span","pill "+item.risk,item.risk.toUpperCase()+" RISK"));
  tags.append(node("span","pill",item.approval==="per_action"?"Owner approval per action":"No extra approval policy"));
  card.append(tags);
  card.append(node("code","key",item.capability));
  const update=item.updatedAt?"Last changed: "+item.updatedAt:"No saved grant; secure default is disabled.";
  card.append(node("div","detail","Revision "+item.revision+" · "+update));
  list.append(card);
 }
 document.getElementById("updated").textContent="Verified "+new Date(payload.generatedAt).toLocaleString("en-US");
 message.textContent=enabled===0?"All capabilities are currently disabled. The Companion remains in its default-deny state.":"Permission status loaded. Review each capability and its approval policy.";
}
async function load(){
 try{
  const response=await fetch("/api/companion/owner/permissions",{method:"GET",headers:{"Accept":"application/json"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(payload.error||"Unable to load permissions (HTTP "+response.status+").");
  render(payload);
 }catch(error){
  message.textContent=error instanceof Error?error.message:"Unable to load permission status.";
  message.style.borderColor="#69363d";
 }
}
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
