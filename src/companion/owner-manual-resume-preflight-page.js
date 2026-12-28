import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const PAGE_PATH = "/api/companion/owner/manual-resume-preflight";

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
<title>Manual Resume Policy Preflight | Virtual Characters Studio</title>
<style>
:root{color-scheme:dark;--bg:#090a10;--panel:#141522;--line:#303044;--gold:#d9bd83;--muted:#a2a5b7;--text:#f4f1e9;--green:#83d6ad;--amber:#e9c27c;--red:#ff858b}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 12% 0%,#30243d 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(920px,calc(100% - 28px));margin:0 auto;padding:32px 0 60px}
header{margin-bottom:20px}.eyebrow{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);font-weight:750}
h1{font:500 clamp(27px,5vw,42px)/1.12 Georgia,serif;margin:8px 0;color:#fff}h2{font-size:17px;color:#f2e7d1;margin:0 0 12px}
.subtitle{margin:0;color:var(--muted);max-width:720px}
.panel{background:linear-gradient(145deg,rgba(25,26,41,.97),rgba(15,16,25,.97));border:1px solid var(--line);border-radius:16px;padding:20px;margin:16px 0}
.notice{border-left:3px solid var(--gold);background:#211e20;padding:13px 15px;border-radius:8px;color:#e9dfcc}.notice strong{color:#fff}
.toolbar{display:flex;gap:10px;align-items:end;flex-wrap:wrap;margin:17px 0}
label{display:grid;gap:6px;color:var(--muted);font-size:12px;flex:1;min-width:180px}
input,button{font:inherit;border-radius:9px;border:1px solid var(--line);padding:11px 13px;background:#1b1c2b;color:var(--text)}
button{cursor:pointer;border-color:#806b45;background:#302a22;color:#f2dfb9;min-width:140px}button:disabled{opacity:.45;cursor:not-allowed}
.status{padding:13px 15px;border:1px dashed var(--line);border-radius:10px;color:var(--muted);overflow-wrap:anywhere}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px;margin:16px 0}
.metric{background:#1b1c2b;border:1px solid var(--line);border-radius:12px;padding:13px;min-width:0}.metric span{display:block;color:var(--muted);font-size:12px}.metric strong{display:block;font-size:16px;margin-top:5px;color:#fff;overflow-wrap:anywhere}
.good{color:var(--green)!important}.warn{color:var(--amber)!important}.bad{color:var(--red)!important}
.details{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:9px}
.detail{background:#1b1c2b;border-radius:9px;padding:11px;min-width:0}.detail span{display:block;color:var(--muted);font-size:11px}.detail strong{display:block;font-size:12px;overflow-wrap:anywhere}
.hidden{display:none}footer{text-align:center;color:#777b8e;font-size:11px;margin-top:22px}
@media(max-width:650px){main{padding-top:22px}.panel{padding:15px}.toolbar button{width:100%}}
</style>
</head>
<body>
<main>
<header><div class="eyebrow">Virtual Characters Studio · Owner Console</div><h1>Manual Resume Policy Preflight</h1><p class="subtitle">Inspect whether the current task snapshot passes the versioned, deny-by-default continuation policy.</p></header>
<section class="panel">
<div class="notice"><strong>Read-only policy assessment.</strong> A positive result is only a policy candidate. It does not authorize, resume, dispatch, claim a lease, execute a task, invoke a provider, or spend a budget. A separate owner authorization and atomic commit remain mandatory.</div>
<div class="toolbar"><label for="taskId">Task ID<input id="taskId" inputmode="numeric" autocomplete="off" placeholder="Enter a positive task ID"></label><button id="inspect" type="button">Inspect policy</button><a id="historyLink" href="#" hidden style="color:#d9bd83;font-size:12px">View authorization history</a></div>
<div id="message" class="status" role="status" aria-live="polite">Enter a task ID to inspect its current policy status.</div>
</section>
<section id="result" class="panel hidden" aria-live="polite">
<h2 id="decisionTitle">Policy result</h2>
<div class="grid">
<div class="metric"><span>Policy eligibility</span><strong id="eligible">—</strong></div>
<div class="metric"><span>Task type</span><strong id="taskType">—</strong></div>
<div class="metric"><span>Agent role</span><strong id="agentRole">—</strong></div>
<div class="metric"><span>Attempts</span><strong id="attempts">—</strong></div>
<div class="metric"><span>Effects inspected</span><strong id="effects">—</strong></div>
<div class="metric"><span>Authorization</span><strong id="authorization">—</strong></div>
</div>
<div class="details">
<div class="detail"><span>Policy decision reason</span><strong id="reason">—</strong></div>
<div class="detail"><span>Observed at</span><strong id="observedAt">—</strong></div>
<div class="detail"><span>Registry version</span><strong id="registryVersion">—</strong></div>
<div class="detail"><span>Resume policy version</span><strong id="policyVersion">—</strong></div>
<div class="detail"><span>Checkpoint</span><strong id="checkpoint">—</strong></div>
<div class="detail"><span>Snapshot fingerprint</span><strong id="fingerprint">—</strong></div>
</div>
</section>
<section class="panel">
<h2>Enforced safety boundary</h2>
<div class="details" id="safety"></div>
</section>
<footer>Cloudflare Access owner authentication required · GET-only preflight · No authorization or execution authority</footer>
</main>
<script>
const byId=id=>document.getElementById(id);
const labels={ownerAuthenticated:"Owner authenticated",readOnly:"Read-only",databaseWrites:"Database writes",authorizationIssued:"Authorization issued",authorizationConsumed:"Authorization consumed",taskMutation:"Task mutation",dispatchIntentCreated:"Dispatch intent created",queuePublished:"Queue published",taskExecution:"Task execution",providerInvocation:"Provider invocation"};
function node(tag,className,text){const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined)item.textContent=String(text);return item;}
function set(id,value){byId(id).textContent=value===null||value===undefined||value===""?"—":String(value);}
function timestamp(value){const parsed=Date.parse(value);return Number.isFinite(parsed)?new Date(parsed).toISOString().replace("T"," ").replace(".000Z"," UTC"):"Unavailable";}
function render(payload){
 const item=payload.preflight;
 byId("result").classList.remove("hidden");
 set("decisionTitle","Task #"+item.taskId+" · Current policy snapshot");
 set("eligible",item.policyEligible?"Policy candidate":"Not eligible");
 byId("eligible").className=item.policyEligible?"good":"warn";
 set("taskType",item.taskType);set("agentRole",item.agentRole);
 set("attempts",item.attempts+" / "+item.maxAttempts);set("effects",item.effectCount);
 set("authorization",item.resumeAuthorized?"Authorized":"Not authorized");
 set("reason",item.reason);set("observedAt",timestamp(item.observedAt));
 set("registryVersion",item.policyProvenance?.registryVersion);
 set("policyVersion",item.policyProvenance?.resumePolicyVersion);
 set("checkpoint",item.checkpoint?.present?"Present · "+(item.checkpoint.valid?"valid":"invalid"):"Absent");
 set("fingerprint",item.snapshotFingerprint?.version||"Unavailable · digest withheld");
 const safety=byId("safety");safety.replaceChildren();
 for(const [key,label] of Object.entries(labels)){
  const value=payload.safety?.[key];
  const card=node("div","detail");card.append(node("span","",label),node("strong",value===true?"good":value===false?"warn":"",value===true?"Yes":value===false?"No": "Unverified"));safety.append(card);
 }
}
async function inspect(){
 const id=byId("taskId").value.trim();
 if(!/^[1-9][0-9]{0,15}$/.test(id)||!Number.isSafeInteger(Number(id))){byId("message").textContent="Enter a valid positive task ID.";byId("result").classList.add("hidden");return;}
 byId("inspect").disabled=true;byId("message").textContent="Loading owner-authenticated policy inspection…";byId("result").classList.add("hidden");
 try{
  const response=await fetch("/api/companion/owner/manual-resume-preflights/"+encodeURIComponent(id),{method:"GET",headers:{Accept:"application/json"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.success!==true||!payload.preflight||!payload.safety)throw new Error(payload.error||"Unable to inspect policy (HTTP "+response.status+").");
  render(payload);byId("message").textContent="Current read-only policy result loaded. It is not authorization or execution permission.";
 }catch(error){byId("message").textContent=error instanceof Error?error.message:"Policy inspection unavailable.";}
 finally{byId("inspect").disabled=false;}
}
function updateHistoryLink(){\n const id=byId("taskId").value.trim();\n const valid=/^[1-9][0-9]{0,15}$/.test(id)&&Number.isSafeInteger(Number(id));\n const link=byId("historyLink");\n link.hidden=!valid;\n if(valid)link.href="/api/companion/owner/manual-resume-history?taskId="+encodeURIComponent(id);\n}\nbyId("taskId").addEventListener("input",updateHistoryLink);\nbyId("inspect").addEventListener("click",inspect);
byId("taskId").addEventListener("keydown",event=>{if(event.key==="Enter")inspect();});
const requested=new URLSearchParams(window.location.search).get("taskId");
if(requested!==null){if(/^[1-9][0-9]{0,15}$/.test(requested)&&Number.isSafeInteger(Number(requested))){byId("taskId").value=requested;updateHistoryLink();inspect();}else{updateHistoryLink();byId("message").textContent="The supplied task ID is invalid.";}}\nelse{updateHistoryLink();}
</script>
</body>
</html>`;
}

export async function handleOwnerManualResumePreflightPageRoute(request, env, access) {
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
