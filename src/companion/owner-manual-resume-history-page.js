import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const PAGE_PATH = "/api/companion/owner/manual-resume-history";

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
<title>Manual Resume Authorization History | Virtual Characters Studio</title>
<style>
:root{color-scheme:dark;--bg:#090a10;--panel:#141522;--line:#303044;--gold:#d9bd83;--muted:#a2a5b7;--text:#f4f1e9;--green:#83d6ad;--amber:#e9c27c;--red:#ff858b}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 12% 0%,#30243d 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(980px,calc(100% - 28px));margin:0 auto;padding:32px 0 60px}
header{margin-bottom:20px}.eyebrow{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);font-weight:750}
h1{font:500 clamp(27px,5vw,42px)/1.12 Georgia,serif;margin:8px 0;color:#fff}h2{font-size:17px;color:#f2e7d1;margin:0}
.subtitle{margin:0;color:var(--muted);max-width:700px}
.panel{background:linear-gradient(145deg,rgba(25,26,41,.97),rgba(15,16,25,.97));border:1px solid var(--line);border-radius:16px;padding:20px;margin:16px 0}
.notice{border-left:3px solid var(--gold);background:#211e20;padding:13px 15px;border-radius:8px;color:#e9dfcc}.notice strong{color:#fff}
.toolbar{display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin:17px 0}
label{display:grid;gap:6px;color:var(--muted);font-size:12px;flex:1;min-width:180px}
input,button{font:inherit;border-radius:9px;border:1px solid var(--line);padding:11px 13px;background:#1b1c2b;color:var(--text)}
button{cursor:pointer;border-color:#806b45;background:#302a22;color:#f2dfb9;min-width:120px}
button:disabled{opacity:.45;cursor:not-allowed}
.status{padding:13px 15px;border:1px dashed var(--line);border-radius:10px;color:var(--muted);overflow-wrap:anywhere}
.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin:16px 0}
.metric{background:#1b1c2b;border:1px solid var(--line);border-radius:12px;padding:13px}.metric span{display:block;color:var(--muted);font-size:12px}.metric strong{display:block;font-size:23px;margin-top:4px;color:#fff;font-variant-numeric:tabular-nums}
.records{display:grid;gap:12px;margin-top:15px}
.record{border:1px solid var(--line);border-radius:13px;padding:16px;background:rgba(24,25,39,.9);min-width:0}
.recordtop{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.record h3{font-size:15px;margin:0;color:#fff;text-transform:capitalize}
.pill{display:inline-flex;border:1px solid var(--line);border-radius:99px;padding:3px 9px;font-size:11px;color:var(--muted)}
.active{color:var(--green);border-color:#315b4c}.expired,.revoked{color:var(--red);border-color:#69363d}.consumed{color:var(--amber);border-color:#685333}
.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin-top:13px}
.field{background:#1b1c2b;border-radius:8px;padding:10px;min-width:0}.field span{display:block;color:var(--muted);font-size:11px}.field strong{display:block;font-size:12px;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.timeline{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}.event{font-size:11px;color:#d8d4e5;border-left:2px solid #806b45;padding:2px 8px}
footer{text-align:center;color:#777b8e;font-size:11px;margin-top:22px}
@media(max-width:650px){main{padding-top:22px}.panel{padding:15px}.summary{grid-template-columns:1fr 1fr}.toolbar button{width:100%}}
</style>
</head>
<body>
<main>
<header><div class="eyebrow">Virtual Characters Studio · Owner Console</div><h1>Manual Resume Authorization History</h1><p class="subtitle">Inspect the immutable authorization lifecycle for one task. This view reports authorization records only; it does not resume or execute tasks.</p></header>
<section class="panel">
<div class="notice"><strong>Read-only owner view.</strong> This page cannot issue, consume, or revoke authorizations, mutate tasks, dispatch Queue messages, invoke providers, or change budgets.</div>
<div class="toolbar">
<label for="taskId">Task ID<input id="taskId" inputmode="numeric" autocomplete="off" placeholder="Enter a positive task ID"></label>
<button id="load" type="button">Load history</button>
<a id="preflightLink" href="#" hidden style="color:#d9bd83;font-size:12px">Inspect current policy preflight</a>
</div>
<div id="message" class="status" role="status" aria-live="polite">Enter a task ID to inspect its authorization history.</div>
<div class="summary">
<div class="metric"><span>Authorizations shown</span><strong id="count">—</strong></div>
<div class="metric"><span>Active</span><strong id="active">—</strong></div>
<div class="metric"><span>Consumed / revoked / expired</span><strong id="terminal">—</strong></div>
</div>
<div class="recordtop"><h2>Lifecycle records</h2><span id="observed" class="pill">Not yet observed</span></div>
<div id="records" class="records" aria-live="polite"></div>
</section>
<footer>Cloudflare Access owner authentication required · GET-only inspection · No sensitive identifiers or fingerprints displayed</footer>
</main>
<script>
const byId=id=>document.getElementById(id);
const recordsNode=byId("records");
function element(tag,className,text){
 const item=document.createElement(tag);
 if(className)item.className=className;
 if(text!==undefined)item.textContent=String(text);
 return item;
}
function timestamp(value){
 if(!value)return "—";
 const parsed=Date.parse(value);
 return Number.isFinite(parsed)?new Date(parsed).toISOString().replace("T"," ").replace(".000Z"," UTC"): "Unavailable";
}
function render(payload){
 recordsNode.replaceChildren();
 const items=Array.isArray(payload.authorizations)?payload.authorizations:[];
 byId("count").textContent=String(items.length);
 byId("active").textContent=String(items.filter(item=>item.lifecycle==="active").length);
 byId("terminal").textContent=String(items.filter(item=>["consumed","revoked","expired"].includes(item.lifecycle)).length);
 for(const item of items){
  const card=element("article","record");
  const top=element("div","recordtop");
  top.append(element("h3","",item.lifecycle||"unknown"),element("span","pill "+(item.lifecycle||""),item.lifecycle||"unknown"));
  card.append(top);
  const fields=element("div","fields");
  for(const [label,value] of [
   ["Issued",timestamp(item.issuedAt)],
   ["Expires",timestamp(item.expiresAt)],
   ["Revoked",timestamp(item.revokedAt)],
   ["Consumed",timestamp(item.consumedAt)]
  ]){
   const field=element("div","field");
   field.append(element("span","",label),element("strong","",value));
   fields.append(field);
  }
  card.append(fields);
  const timeline=element("div","timeline");
  for(const event of Array.isArray(item.events)?item.events:[]){
   timeline.append(element("span","event",String(event.type||"event")+" · "+timestamp(event.at)));
  }
  card.append(timeline);
  recordsNode.append(card);
 }
 if(items.length===0)recordsNode.append(element("div","status","No authorization records were returned for this task."));
 if(payload.hasMore===true)byId("message").textContent="The first 20 records are shown. Additional records exist; the endpoint intentionally bounds each inspection page.";
}
async function loadHistory(){
 const taskId=byId("taskId").value.trim();
 if(!/^[1-9][0-9]{0,14}$/.test(taskId)||!Number.isSafeInteger(Number(taskId))){
  byId("message").textContent="Enter a valid positive task ID.";
  recordsNode.replaceChildren();
  return;
 }
 byId("load").disabled=true;
 byId("message").textContent="Loading owner-authenticated lifecycle history…";
 recordsNode.replaceChildren();
 try{
  const response=await fetch("/api/companion/owner/manual-resume-authorization-inspections/"+encodeURIComponent(taskId),{method:"GET",headers:{Accept:"application/json"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.status!=="available"||!Array.isArray(payload.authorizations))throw new Error(payload.status==="unavailable"?"Lifecycle evidence is unavailable or inconsistent.":"Unable to load history (HTTP "+response.status+").");
  render(payload);
  byId("observed").textContent="Observed "+timestamp(payload.observedAt);
  byId("message").textContent=payload.hasMore===true?"The first 20 records are shown. Additional records exist; the endpoint intentionally bounds each inspection page.":"Authenticated, read-only lifecycle data loaded. Source: "+String(payload.source||"owner authorization store")+".";
 }catch(error){
  byId("count").textContent="—";byId("active").textContent="—";byId("terminal").textContent="—";
  byId("observed").textContent="Unavailable";
  byId("message").textContent=error instanceof Error?error.message:"Unable to load lifecycle history.";
  recordsNode.replaceChildren();
 }finally{byId("load").disabled=false;}
}
function updatePreflightLink(){
 const taskId=byId("taskId").value.trim();
 const link=byId("preflightLink");
 const valid=/^[1-9][0-9]{0,14}$/.test(taskId)&&Number.isSafeInteger(Number(taskId));
 link.hidden=!valid;
 if(valid)link.href="/api/companion/owner/manual-resume-preflight?taskId="+encodeURIComponent(taskId);
}
byId("load").addEventListener("click",loadHistory);
byId("taskId").addEventListener("input",updatePreflightLink);
byId("taskId").addEventListener("keydown",event=>{if(event.key==="Enter")loadHistory();});
const requestedTaskId=new URLSearchParams(window.location.search).get("taskId");
if(requestedTaskId!==null){
 if(/^[1-9][0-9]{0,14}$/.test(requestedTaskId)&&Number.isSafeInteger(Number(requestedTaskId))){
  byId("taskId").value=requestedTaskId;
  updatePreflightLink();
  loadHistory();
 }else{
  byId("message").textContent="The supplied task ID is invalid.";
 }
}
</script>
</body>
</html>`;
}

export async function handleOwnerManualResumeHistoryPageRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== PAGE_PATH) return null;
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
