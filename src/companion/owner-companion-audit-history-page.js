import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";

const PAGE_PATH = "/api/companion/owner/audit-history";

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
<title>Owner Companion Audit History | Virtual Characters Studio</title>
<style>
:root{color-scheme:dark;--bg:#090a10;--panel:#141522;--line:#303044;--gold:#d9bd83;--muted:#a2a5b7;--text:#f4f1e9;--green:#83d6ad;--amber:#e9c27c;--red:#ff858b;--violet:#b6a8ed}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 12% 0%,#30243d 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(1080px,calc(100% - 28px));margin:0 auto;padding:34px 0 64px}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:18px;flex-wrap:wrap;margin-bottom:22px}
.eyebrow{font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:var(--gold);font-weight:750}
h1{font:500 clamp(29px,5vw,43px)/1.12 Georgia,serif;margin:8px 0;color:#fff}
h2{font-size:17px;color:#f2e7d1;margin:0 0 10px}
.subtitle{margin:0;color:var(--muted);max-width:680px}
.updated{font-size:12px;color:var(--muted)}
.panel{background:linear-gradient(145deg,rgba(25,26,41,.97),rgba(15,16,25,.97));border:1px solid var(--line);border-radius:16px;padding:20px;margin:16px 0;box-shadow:0 18px 48px rgba(0,0,0,.18)}
.notice{border-left:3px solid var(--gold);background:#211e20;padding:13px 15px;border-radius:8px;color:#e9dfcc}
.notice strong{color:#fff}
.summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:16px 0}
.metric{background:#1b1c2b;border:1px solid var(--line);border-radius:12px;padding:14px}
.metric span{display:block;color:var(--muted);font-size:12px}
.metric strong{display:block;font-size:25px;margin-top:5px;color:#fff;font-variant-numeric:tabular-nums}
.toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin:16px 0}
select,button,.link{font:inherit;border-radius:9px;border:1px solid var(--line);padding:10px 13px;background:#1b1c2b;color:var(--text)}
select{min-width:180px}
button{cursor:pointer}
button:disabled{opacity:.4;cursor:not-allowed}
.primary{border-color:#806b45;background:#302a22;color:#f2dfb9}
.link{display:inline-block;text-decoration:none;font-size:13px}
.events{display:grid;gap:12px}
.event{border:1px solid var(--line);border-radius:13px;padding:16px;background:rgba(24,25,39,.9);min-width:0}
.eventtop{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}
.event h3{font-size:15px;margin:0;color:#fff}
.time{font-size:12px;color:var(--muted);font-variant-numeric:tabular-nums}
.meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}
.pill{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:99px;padding:3px 9px;font-size:11px;color:var(--muted)}
.allowed,.approved,.executed{color:var(--green);border-color:#315b4c}
.denied,.rejected,.failed,.revoked{color:var(--red);border-color:#69363d}
.pending{color:var(--amber);border-color:#685333}
.key{display:block;color:#888da3;font:11px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;margin-top:11px}
.empty{padding:22px;border:1px dashed var(--line);border-radius:10px;color:var(--muted);text-align:center}
.pagination{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-top:16px}
.pagertext{font-size:12px;color:var(--muted)}
footer{text-align:center;color:#777b8e;font-size:11px;margin-top:25px}
@media(max-width:700px){main{padding-top:23px}.summary{grid-template-columns:1fr 1fr}.panel{padding:16px}.toolbar select,.toolbar button{width:100%}}
</style>
</head>
<body>
<main>
<header>
 <div><div class="eyebrow">Virtual Characters Studio · Owner Console</div><h1>Audit History</h1><p class="subtitle">A protected record of Owner Companion permission and operation events.</p></div>
 <div class="updated" id="updated">Waiting for secure audit data…</div>
</header>
<section class="panel">
 <div class="notice"><strong>Read-only audit view.</strong> Events are immutable. This dashboard cannot change permissions, execute actions, or edit or delete audit records. Sensitive targets and payloads are intentionally omitted.</div>
 <div class="summary">
  <div class="metric"><span>Events on this page</span><strong id="count">—</strong></div>
  <div class="metric"><span>Allowed / completed</span><strong id="successful">—</strong></div>
  <div class="metric"><span>Denied / failed</span><strong id="blocked">—</strong></div>
 </div>
 <div class="toolbar">
  <button class="primary" id="refresh" type="button">Refresh latest</button>
  <a class="link" href="/api/companion/owner/settings">Permission settings</a>
 </div>
 <div id="message" class="empty" role="status" aria-live="polite">Loading the protected audit history…</div>
</section>
<section class="panel">
 <div class="eventtop"><h2>Event stream</h2><span class="time" id="pageinfo">Page 1</span></div>
 <div class="toolbar" aria-label="Filter current page">
  <select id="typeFilter" aria-label="Filter by event type">
   <option value="">All event types</option>
   <option value="permission_changed">Permission changed</option>
   <option value="permission_revoked">Permission revoked</option>
   <option value="approval_requested">Approval requested</option>
   <option value="approval_decided">Approval decided</option>
   <option value="action_attempted">Action attempted</option>
  </select>
  <select id="outcomeFilter" aria-label="Filter by outcome">
   <option value="">All outcomes</option>
   <option value="allowed">Allowed</option><option value="denied">Denied</option>
   <option value="approved">Approved</option><option value="rejected">Rejected</option>
   <option value="executed">Executed</option><option value="failed">Failed</option>
   <option value="revoked">Revoked</option>
  </select>
 </div>
 <div class="pagertext" id="filterNote">Filters apply to the currently loaded page.</div>
 <div class="events" id="events" aria-live="polite"></div>
 <div class="pagination">
  <span class="pagertext" id="paginationStatus">—</span>
  <div class="toolbar">
   <button id="previous" type="button" disabled>Previous page</button>
   <button id="next" type="button" disabled>Next page</button>
  </div>
 </div>
</section>
<footer>Owner authentication required · Read-only · Append-only audit records · Sensitive payloads omitted</footer>
</main>
<script>
const eventsNode=document.getElementById("events");
const message=document.getElementById("message");
const limit=20;
let currentEvents=[];
let cursorStack=[null];
let pageIndex=0;
let loading=false;
function node(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=String(text);
 return element;
}
function label(value){
 return String(value||"").replaceAll("_"," ").replace(/\b\w/g,c=>c.toUpperCase());
}
function renderEvents(){
 const type=document.getElementById("typeFilter").value;
 const outcome=document.getElementById("outcomeFilter").value;
 const filtered=currentEvents.filter(item=>(!type||item.eventType===type)&&(!outcome||item.outcome===outcome));
 eventsNode.replaceChildren();
 for(const item of filtered){
  const card=node("article","event");
  const top=node("div","eventtop");
  top.append(node("h3","",label(item.eventType)),node("span","time",new Date(item.createdAt).toLocaleString("en-US",{dateStyle:"medium",timeStyle:"medium",timeZone:"UTC"})+" UTC"));
  card.append(top);
  const tags=node("div","meta");
  tags.append(node("span","pill",label(item.outcome)));
  if(item.capability)tags.append(node("span","pill",item.capability));
  if(item.previousEnabled!==null||item.newEnabled!==null){
   tags.append(node("span","pill","Grant: "+(item.previousEnabled===null?"—":item.previousEnabled?"On":"Off")+" → "+(item.newEnabled===null?"—":item.newEnabled?"On":"Off")));
  }
  if(item.actor)tags.append(node("span","pill","Actor: "+item.actor));
  card.append(tags);
  if(item.sourceRoute)card.append(node("code","key","Source: "+item.sourceRoute));
  if(item.correlationId)card.append(node("code","key","Reference: "+item.correlationId));
  eventsNode.append(card);
 }
 document.getElementById("count").textContent=String(currentEvents.length);
 document.getElementById("successful").textContent=String(currentEvents.filter(e=>["allowed","approved","executed"].includes(e.outcome)).length);
 document.getElementById("blocked").textContent=String(currentEvents.filter(e=>["denied","rejected","failed","revoked"].includes(e.outcome)).length);
 if(filtered.length===0){
  eventsNode.append(node("div","empty",currentEvents.length===0?"No audit events have been recorded yet. This is expected on a new installation.":"No events on this page match the selected filters."));
 }
 document.getElementById("pageinfo").textContent="Page "+(pageIndex+1);
 document.getElementById("previous").disabled=loading||pageIndex===0;
 document.getElementById("next").disabled=loading||!window.auditHasMore;
 document.getElementById("paginationStatus").textContent=window.auditHasMore?"More events are available.":"You are viewing the latest available events.";
}
async function loadPage(cursor,reset){
 if(loading)return;
 loading=true;
 message.textContent="Loading protected audit events…";
 document.getElementById("refresh").disabled=true;
 document.getElementById("previous").disabled=true;
 document.getElementById("next").disabled=true;
 try{
  const query=new URLSearchParams({limit:String(limit)});
  if(cursor)query.set("cursor",cursor);
  const response=await fetch("/api/companion/owner/audit?"+query.toString(),{method:"GET",headers:{"Accept":"application/json"},cache:"no-store"});
  const payload=await response.json().catch(()=>({}));
  if(!response.ok||payload.success!==true||!Array.isArray(payload.events)||!payload.pagination)throw new Error(payload.error||"Unable to load audit history (HTTP "+response.status+").");
  currentEvents=payload.events;
  window.auditHasMore=payload.pagination.hasMore===true;
  document.getElementById("updated").textContent="Verified "+new Date(payload.generatedAt).toLocaleString("en-US");
  message.textContent="Authenticated read-only audit data loaded.";
  message.style.borderColor="";
  renderEvents();
 }catch(error){
  currentEvents=[];
  eventsNode.replaceChildren();
  message.textContent=error instanceof Error?error.message:"Unable to load audit history.";
  message.style.borderColor="#69363d";
  window.auditHasMore=false;
  renderEvents();
 }finally{
  loading=false;
  document.getElementById("refresh").disabled=false;
  renderEvents();
 }
}
document.getElementById("refresh").addEventListener("click",()=>{
 cursorStack=[null];pageIndex=0;loadPage(null,true);
});
document.getElementById("next").addEventListener("click",async()=>{
 if(!window.auditHasMore||loading)return;
 const query=new URLSearchParams({limit:String(limit)});
 const current=cursorStack[pageIndex];
 if(current)query.set("cursor",current);
 const response=await fetch("/api/companion/owner/audit?"+query.toString(),{method:"GET",headers:{"Accept":"application/json"},cache:"no-store"});
 const payload=await response.json().catch(()=>({}));
 if(!response.ok||payload.success!==true||!Array.isArray(payload.events)||!payload.pagination){message.textContent=payload.error||"Unable to load the next audit page.";return;}
 cursorStack.push(payload.pagination.nextCursor);
 pageIndex++;
 currentEvents=payload.events;
 window.auditHasMore=payload.pagination.hasMore===true;
 document.getElementById("updated").textContent="Verified "+new Date(payload.generatedAt).toLocaleString("en-US");
 message.textContent="Authenticated read-only audit data loaded.";
 renderEvents();
});
document.getElementById("previous").addEventListener("click",()=>{
 if(pageIndex<1||loading)return;
 pageIndex--;
 loadPage(cursorStack[pageIndex],false);
});
document.getElementById("typeFilter").addEventListener("change",renderEvents);
document.getElementById("outcomeFilter").addEventListener("change",renderEvents);
window.auditHasMore=false;
loadPage(null,true);
</script>
</body>
</html>`;
}

export async function handleOwnerCompanionAuditHistoryPageRoute(request, env, access) {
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
