import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const PAGE_PATH = "/api/companion/owner/recovery-workspace";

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
<title>Durable Recovery Workspace | Virtual Characters Studio</title>
<style>
:root{color-scheme:dark;--bg:#090a10;--panel:#141522;--line:#303044;--gold:#d9bd83;--muted:#a2a5b7;--text:#f4f1e9;--green:#83d6ad;--amber:#e9c27c;--red:#ff858b}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 12% 0%,#30243d 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(1080px,calc(100% - 28px));margin:0 auto;padding:32px 0 60px}
header{margin-bottom:20px}.eyebrow{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);font-weight:750}
h1{font:500 clamp(27px,5vw,42px)/1.12 Georgia,serif;margin:8px 0;color:#fff}h2{font-size:17px;color:#f2e7d1;margin:0 0 12px}
.subtitle{margin:0;color:var(--muted);max-width:760px}
.panel{background:linear-gradient(145deg,rgba(25,26,41,.97),rgba(15,16,25,.97));border:1px solid var(--line);border-radius:16px;padding:20px;margin:16px 0}
.notice{border-left:3px solid var(--gold);background:#211e20;padding:13px 15px;border-radius:8px;color:#e9dfcc}.notice strong{color:#fff}
.toolbar{display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin:16px 0}
label{display:grid;gap:6px;color:var(--muted);font-size:12px;flex:1;min-width:180px}
input,button{font:inherit;border-radius:9px;border:1px solid var(--line);padding:11px 13px;background:#1b1c2b;color:var(--text)}
button{cursor:pointer;border-color:#806b45;background:#302a22;color:#f2dfb9;min-width:135px}button:disabled{opacity:.45;cursor:wait}
.status{padding:12px 14px;border:1px dashed var(--line);border-radius:10px;color:var(--muted);overflow-wrap:anywhere}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;margin:14px 0}
.metric,.candidate,.detail{background:#1b1c2b;border:1px solid var(--line);border-radius:11px;padding:13px;min-width:0}
.metric span,.detail span{display:block;color:var(--muted);font-size:11px}.metric strong,.detail strong{display:block;font-size:14px;margin-top:5px;color:#fff;overflow-wrap:anywhere}
.candidates{display:grid;gap:10px}.candidate-top{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}.candidate h3{font-size:14px;margin:0;color:#fff}
.meta{font-size:11px;color:var(--muted);margin-top:4px;overflow-wrap:anywhere}
.pill{display:inline-flex;border:1px solid var(--line);border-radius:99px;padding:3px 9px;font-size:11px;color:var(--muted)}
.good{color:var(--green)!important}.warn{color:var(--amber)!important}.bad{color:var(--red)!important}
.actions{display:flex;gap:14px;flex-wrap:wrap;margin-top:10px}
a{color:var(--gold);font-size:12px;text-decoration:none;border-bottom:1px solid #806b45;padding-bottom:1px}a:hover{color:#fff}
.details{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:9px}
.hidden{display:none}footer{text-align:center;color:#777b8e;font-size:11px;margin-top:22px}
@media(max-width:650px){main{padding-top:22px}.panel{padding:15px}.toolbar button{width:100%}}
</style>
</head>
<body>
<main>
<header><div class="eyebrow">Virtual Characters Studio · Owner Console</div><h1>Durable Recovery Workspace</h1><p class="subtitle">A consolidated, read-only view of recovery candidates, outbox delivery state, and evidence for an individual task.</p></header>
<section class="panel">
<div class="notice"><strong>Inspection only.</strong> This workspace does not resume tasks, issue or consume authorizations, mutate records, publish Queue messages, claim leases, invoke providers, or spend budgets. A recovery candidate is not permission to execute.</div>
<div class="toolbar"><label for="taskId">Task ID (optional)<input id="taskId" inputmode="numeric" autocomplete="off" placeholder="Inspect a specific task"></label><button id="inspect" type="button">Inspect task</button><button id="refresh" type="button">Refresh workspace</button></div>
<div id="message" class="status" role="status" aria-live="polite">Loading owner-authenticated recovery data…</div>
</section>
<section class="panel">
<h2>Recovery candidates</h2>
<div id="recoveryMeta" class="meta">Not yet observed</div>
<div class="grid">
<div class="metric"><span>Candidates returned</span><strong id="candidateCount">—</strong></div>
<div class="metric"><span>More candidates</span><strong id="candidateMore">—</strong></div>
<div class="metric"><span>Dispatch events</span><strong id="dispatchCount">—</strong></div>
</div>
<div id="candidates" class="candidates"></div>
</section>
<section class="panel">
<h2>Outbox delivery overview</h2>
<div id="dispatchMeta" class="meta">Not yet observed</div>
<div id="dispatchCounts" class="grid"></div>
<div id="dispatchItems" class="candidates"></div>
</section>
<section id="inspection" class="panel hidden" aria-live="polite">
<h2 id="inspectionTitle">Task recovery inspection</h2>
<div id="inspectionMeta" class="meta"></div>
<div id="inspectionDetails" class="details"></div>
<div id="inspectionLinks" class="actions"></div>
</section>
<footer>Cloudflare Access owner authentication required · GET-only data sources · No execution authority</footer>
</main>
<script>
const byId=id=>document.getElementById(id);
function node(tag,className,text){const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=String(text);return item;}
function validId(value){return /^[1-9][0-9]{0,15}$/.test(value)&&Number.isSafeInteger(Number(value));}
function stamp(value){const parsed=Date.parse(value);return Number.isFinite(parsed)?new Date(parsed).toISOString().replace("T"," ").replace(".000Z"," UTC"):"Unavailable";}
function addDetail(parent,label,value){const card=node("div","detail");card.append(node("span","",label),node("strong","",value===null||value===undefined||value===""?"—":value));parent.append(card);}
function link(parent,label,url){const item=node("a","",label);item.href=url;parent.append(item);}
function renderCandidates(section){
 const data=section?.data;
 byId("candidates").replaceChildren();
 if(section?.status!=="available"||!data){byId("recoveryMeta").textContent="Recovery candidate source unavailable; no candidate state is inferred.";byId("candidateCount").textContent="Unavailable";byId("candidateMore").textContent="—";byId("candidates").append(node("div","status","Recovery candidate data is unavailable."));return;}
 byId("recoveryMeta").textContent="Source: "+(Array.isArray(data.source)?data.source.join(", "):"unknown")+" · Observed: "+stamp(data.observedAt);
 byId("candidateCount").textContent=String(data.count??0);byId("candidateMore").textContent=data.hasMore===true?"Yes":"No";
 const items=Array.isArray(data.candidates)?data.candidates:[];
 if(!items.length){byId("candidates").append(node("div","status","No recovery candidates were returned by the bounded scan."));return;}
 for(const item of items){
  const card=node("article","candidate");const top=node("div","candidate-top");
  top.append(node("h3","","Task #"+item.taskId+" · "+item.agentId),node("span","pill",item.reason||"unknown"));
  card.append(top,node("div","meta","Status: "+item.status+" · Recovery: "+item.recoveryState+" · Priority: "+item.priority),node("div","meta","Due: "+stamp(item.dueAt)+" · Created: "+stamp(item.createdAt)));
  const actions=node("div","actions");const inspect=node("a","","Inspect evidence");inspect.href="#inspection";inspect.addEventListener("click",event=>{event.preventDefault();byId("taskId").value=String(item.taskId);inspectTask(String(item.taskId));});actions.append(inspect);
  link(actions,"Policy preflight","/api/companion/owner/manual-resume-preflight?taskId="+encodeURIComponent(String(item.taskId)));
  link(actions,"Authorization history","/api/companion/owner/manual-resume-history?taskId="+encodeURIComponent(String(item.taskId)));
  card.append(actions);byId("candidates").append(card);
 }
}
function renderDispatch(section){
 byId("dispatchCounts").replaceChildren();byId("dispatchItems").replaceChildren();
 const data=section?.data;
 if(section?.status!=="available"||!data){byId("dispatchMeta").textContent="Outbox source unavailable; delivery counts are not assumed.";byId("dispatchCount").textContent="Unavailable";byId("dispatchItems").append(node("div","status","Outbox delivery data is unavailable."));return;}
 byId("dispatchMeta").textContent="Source: "+(data.source||"unknown")+" · Observed: "+stamp(data.observedAt);
 byId("dispatchCount").textContent=String(data.totalCount??0);
 for(const [key,value] of Object.entries(data.counts||{}))addDetail(byId("dispatchCounts"),key,value);
 const items=Array.isArray(data.items)?data.items:[];
 if(!items.length){byId("dispatchItems").append(node("div","status","No outbox records were returned."));return;}
 for(const item of items){
  const card=node("article","candidate");card.append(node("h3","","Task #"+item.taskId+" · "+item.task?.taskType),node("div","meta","Delivery: "+item.deliveryState+" · Attempts: "+item.attemptCount),node("div","meta","Available: "+stamp(item.availableAt)+" · Delivered: "+stamp(item.deliveredAt)));
  const actions=node("div","actions");link(actions,"Inspect evidence","/api/companion/owner/recovery-workspace?taskId="+encodeURIComponent(String(item.taskId)));card.append(actions);byId("dispatchItems").append(card);
 }
}
async function inspectTask(id){
 if(!validId(id)){byId("message").textContent="Enter a valid positive task ID.";return;}
 byId("inspectionPanel").classList.remove("hidden");byId("inspectionTitle").textContent="Task #"+id+" · Recovery inspection";byId("inspectionMeta").textContent="Loading current evidence…";byId("inspectionDetails").replaceChildren();byId("inspectionLinks").replaceChildren();
 try{
  const response=await fetch("/api/companion/owner/recovery-inspections/"+encodeURIComponent(id),{method:"GET",headers:{Accept:"application/json"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.success!==true||!payload.inspection||!payload.safety)throw new Error(payload.error||"Recovery inspection unavailable (HTTP "+response.status+").");
  const report=payload.inspection;const task=report.task||{};const policy=report.executionPolicy||{};const evidence=report.evidence||{};
  byId("inspectionMeta").textContent="Observed: "+stamp(report.observedAt)+" · Classification: "+(report.classification||"unknown");
  const target=byId("inspectionDetails");
  addDetail(target,"Task status",task.status);addDetail(target,"Recovery state",task.recoveryState);addDetail(target,"Attempts",task.attempts);addDetail(target,"Agent role",task.agentRole);addDetail(target,"Task type",task.taskType);
  addDetail(target,"Policy registry",policy.registryVersion);addDetail(target,"Resume policy",policy.resumePolicyVersion);addDetail(target,"Evidence verified",evidence.verified===true?"Yes":"No");addDetail(target,"Effects inspected",evidence.effectCount);addDetail(target,"Unknown effects",evidence.unknownEffectCount);addDetail(target,"Active reconciliation lease",report.reconciliationLease?.active===true?"Yes":"No");addDetail(target,"Budget reservation source",report.budgetReservations?.status);
  for(const [key,value] of Object.entries(report.sections||{})){addDetail(target,key+" source",value?.source||"Unavailable");addDetail(target,key+" status",value?.status||"Unavailable");addDetail(target,key+" observed",value?.observedAt?stamp(value.observedAt):"Unavailable");}
  const actions=byId("inspectionLinks");link(actions,"Policy preflight","/api/companion/owner/manual-resume-preflight?taskId="+encodeURIComponent(id));link(actions,"Authorization history","/api/companion/owner/manual-resume-history?taskId="+encodeURIComponent(id));
  byId("message").textContent="Read-only recovery evidence loaded. It is not a resume authorization or execution decision.";
 }catch(error){byId("inspectionMeta").textContent=error instanceof Error?error.message:"Recovery inspection unavailable.";byId("inspectionDetails").replaceChildren();}
}
async function refreshWorkspace(){
 const button=byId("refresh");button.disabled=true;byId("message").textContent="Loading independently statused recovery and outbox sources…";
 try{
  const response=await fetch("/api/companion/owner/overview",{method:"GET",headers:{Accept:"application/json"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.success!==true||!payload.sections)throw new Error(payload.error||"Unable to load owner overview (HTTP "+response.status+").");
  renderCandidates(payload.sections.recoveryCandidates);renderDispatch(payload.sections.manualResumeDispatch);
  const available=[payload.sections.recoveryCandidates,payload.sections.manualResumeDispatch].filter(section=>section?.status==="available").length;
  byId("message").textContent=available===2?"Both operational sources loaded. Each section retains its own source and observation time.":"Partial data: one or more operational sources are unavailable; unavailable values are not treated as zero.";
 }catch(error){byId("message").textContent=error instanceof Error?error.message:"Recovery workspace unavailable.";}
 finally{button.disabled=false;}
}
byId("refresh").addEventListener("click",refreshWorkspace);
byId("inspect").addEventListener("click",()=>inspectTask(byId("taskId").value.trim()));
byId("taskId").addEventListener("keydown",event=>{if(event.key==="Enter")inspectTask(byId("taskId").value.trim());});
const requested=new URLSearchParams(window.location.search).get("taskId");
if(requested!==null){if(validId(requested))byId("taskId").value=requested;else byId("message").textContent="The supplied task ID is invalid.";}
refreshWorkspace().then(()=>{if(requested!==null){if(validId(requested))inspectTask(requested);else byId("message").textContent="The supplied task ID is invalid.";}});
</script>
</body>
</html>`;
}

export async function handleOwnerRecoveryWorkspacePageRoute(request, env, access) {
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
