function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#090a10">
<title>Owner Operations | Virtual Characters Studio</title>
<style>
:root{color-scheme:dark;--bg:#090a10;--panel:#12131d;--panel2:#171925;--line:#292b3b;--gold:#d9bd83;--muted:#9da2b5;--text:#f4f1e9;--green:#78d6ad;--amber:#e9c27c;--red:#ff858b;--violet:#a99be8}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(ellipse at 15% 0%,#29203a 0,transparent 38%),var(--bg);color:var(--text);font:15px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{width:min(1180px,calc(100% - 32px));margin:0 auto;padding:38px 0 70px}
header{display:flex;align-items:flex-end;justify-content:space-between;gap:18px;margin-bottom:26px;flex-wrap:wrap}
.eyebrow{color:var(--gold);letter-spacing:.2em;text-transform:uppercase;font-size:11px;font-weight:700}
h1{font-size:clamp(28px,4vw,42px);line-height:1.12;margin:8px 0;color:#fff;font-family:Georgia,serif;font-weight:500}
.subtitle{color:var(--muted);margin:0;max-width:650px}
.timestamp{color:var(--muted);font-size:12px}
.panel{background:linear-gradient(145deg,rgba(24,26,39,.96),rgba(16,17,26,.96));border:1px solid var(--line);border-radius:16px;padding:20px;margin:16px 0;box-shadow:0 16px 45px rgba(0,0,0,.16)}
h2{font-size:17px;margin:0 0 14px;color:#f4ead6;font-weight:650}
h3{font-size:15px;margin:0 0 8px}
p{margin:8px 0;color:var(--muted)}
.auth{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:end}
label{display:block;font-size:12px;color:var(--muted);margin-bottom:7px}
input,button{font:inherit;border-radius:10px;padding:13px 15px}
input{width:100%;background:#0c0d15;color:var(--text);border:1px solid #3a3b4a;outline:none}
input:focus{border-color:var(--gold)}
button{border:1px solid #e1c994;background:linear-gradient(120deg,#d9bd83,#b9965d);color:#17120a;font-weight:750;cursor:pointer;min-width:160px}
button:disabled{opacity:.55;cursor:wait}
.small{font-size:12px;color:var(--muted)}
#message{margin-top:10px;color:var(--amber);overflow-wrap:anywhere}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px}
.metric{padding:16px;border-radius:12px;background:var(--panel2);border:1px solid var(--line);min-height:94px}
.metric span{display:block;color:var(--muted);font-size:12px}
.metric strong{display:block;font-size:27px;line-height:1.2;margin-top:9px;color:#fff;font-variant-numeric:tabular-nums}
.columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
.item{padding:13px 0;border-bottom:1px solid var(--line);display:flex;justify-content:space-between;gap:14px;align-items:flex-start}
.item:last-child{border:0}
.item strong{font-weight:650}
.meta{font-size:12px;color:var(--muted);display:block;margin-top:3px}
.pill{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:99px;padding:3px 9px;font-size:11px;white-space:nowrap;color:var(--muted)}
.link{display:inline-block;color:var(--gold);font-size:12px;text-decoration:none;border-bottom:1px solid #806b45;padding-bottom:1px}.link:hover{color:#fff}
.good{color:var(--green);border-color:#315b4c}
.warn{color:var(--amber);border-color:#685333}
.bad{color:var(--red);border-color:#69363d}
.neutral{color:var(--violet)}
.empty{padding:14px;border:1px dashed var(--line);border-radius:10px;color:var(--muted);font-size:13px}
.hidden{display:none}
footer{color:#72778a;font-size:11px;text-align:center;margin-top:26px}
@media(max-width:700px){main{width:min(100% - 22px,1180px);padding-top:24px}.auth{grid-template-columns:1fr}.auth button{width:100%}.columns{grid-template-columns:1fr}.panel{padding:16px}}
</style>
</head>
<body>
<main>
<header>
  <div>
    <div class="eyebrow">Virtual Characters Studio · Administration</div>
    <h1>Owner Operations</h1>
    <p class="subtitle">A read-only command view of your agents, workflows, platform health and AI budget.</p>
  </div>
  <div class="timestamp" id="updatedAt">Not yet refreshed</div>
</header>

<section class="panel">
  <div class="auth">
    <div>
      <label for="token">ADMIN_API_TOKEN</label>
      <input id="token" type="password" autocomplete="off" spellcheck="false" placeholder="Enter your admin token">
    </div>
    <button id="refresh" type="button">Refresh dashboard</button>
  </div>
  <p class="small">The token is used only for the current page session. It is not saved to browser storage.</p>
  <div id="message" role="status" aria-live="polite"></div>
</section>

<section id="dashboard" class="hidden">
  <div class="grid">
    <div class="metric"><span>System status</span><strong id="systemStatus">—</strong></div>
    <div class="metric"><span>Registered agents</span><strong id="agentTotal">—</strong></div>
    <div class="metric"><span>Enabled agents</span><strong id="agentEnabled">—</strong></div>
    <div class="metric"><span>Total tasks</span><strong id="taskTotal">—</strong></div>
    <div class="metric"><span>Queued tasks</span><strong id="queuedTotal">—</strong></div>
    <div class="metric"><span>Stale tasks</span><strong id="staleTotal">—</strong></div>
    <div class="metric"><span>Open findings</span><strong id="findingTotal">—</strong></div>
  </div>

  <section class="panel">
    <h2>Platform Health</h2>
    <div id="healthChecks"></div>
  </section>

  <div class="columns">
    <section class="panel">
      <h2>Agent Registry</h2>
      <div id="agents"></div>
    </section>
    <section class="panel">
      <h2>Task Queue</h2>
      <div id="queue"></div>
    </section>
  </div>

  <section class="panel">
    <h2>AI Budget Overview</h2>
    <p class="small">Committed usage combines completed costs and active reservations. Values are reported in USD.</p>
    <div id="budgets"></div>
  </section>

  <section class="panel">
    <h2>Incidents & Findings</h2>
    <div id="findings"></div>
  </section>
</section>

<footer>Owner-only operational data · Read-only dashboard · No task execution or budget mutations</footer>
</main>

<script>
const button=document.getElementById("refresh");
const tokenInput=document.getElementById("token");
const message=document.getElementById("message");
const dashboard=document.getElementById("dashboard");

function safe(value){
 return String(value??"").replace(/[&<>"']/g,char=>({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
 })[char]);
}
function number(value){
 const n=Number(value);
 return Number.isFinite(n)?n.toLocaleString("en-US"):"—";
}
function money(value){
 const n=Number(value);
 return Number.isFinite(n)?"$"+n.toFixed(4):"—";
}
function statusClass(value){
 if(value==="healthy"||value==="available"||value==="enabled")return "good";
 if(value==="degraded"||value==="warning"||value==="unavailable")return "warn";
 if(value==="unhealthy"||value==="critical"||value==="failed"||value==="disabled")return "bad";
 return "neutral";
}
function empty(messageText){
 return '<div class="empty">'+safe(messageText)+'</div>';
}
function renderHealth(report){
 const checks=report?.checks||[];
 document.getElementById("healthChecks").innerHTML=checks.length?checks.map(item=>
  '<div class="item"><div><strong>'+safe(item.name)+'</strong><span class="meta">'+safe(item.checkedAt||"")+'</span></div><span class="pill '+statusClass(item.status)+'">'+safe(item.status)+'</span></div>'
 ).join(""):empty("No health checks were returned.");
}
function renderAgents(report){
 const agents=report?.operations?.agentRegistry?.agents||[];
 document.getElementById("agents").innerHTML=agents.length?agents.map(agent=>
  '<div class="item"><div><strong>'+safe(agent.name)+'</strong><span class="meta">'+safe(agent.department)+' · '+safe(agent.autonomy)+' · '+number(agent.capabilityCount)+' capabilities</span></div><span class="pill '+statusClass(agent.enabled?"enabled":"disabled")+'">'+(agent.enabled?"Enabled":"Disabled")+'</span></div>'
 ).join(""):empty("Agent registry data is unavailable.");
}
function renderQueue(report,queueSection){
 const summary=report?.operations?.taskQueue||{};
 const queued=(summary.byStatus||[]).find(item=>item.status==="queued");
 const tasks=queueSection?.data?.tasks||[];
 const rows=tasks.map(task=>{
  const taskId=Number(task.taskId);
  const historyLink=Number.isSafeInteger(taskId)&&taskId>0
   ? '<a class="link" href="/api/companion/owner/manual-resume-history?taskId='+encodeURIComponent(String(taskId))+'">Resume history</a>'
   : '';
  return '<div class="item"><div><strong>#'+number(task.taskId)+' · '+safe(task.taskType)+'</strong><span class="meta">'+safe(task.agentId)+' · '+safe(task.createdAt||"")+'</span><span class="meta">'+historyLink+'</span></div><span class="pill neutral">Priority '+number(task.priority)+'</span></div>';
 }).join("");
 const summaryRows=(summary.byStatus||[]).map(item=>
  '<div class="item"><strong>'+safe(item.status)+'</strong><span class="pill">'+number(item.taskCount)+'</span></div>'
 ).join("");
 document.getElementById("queue").innerHTML=
  '<div class="small">Status breakdown</div>'+(summaryRows||empty("No task status data."))+
  '<div class="small" style="margin-top:16px">Prioritized queued tasks</div>'+(rows||empty("No queued tasks were returned."));
 document.getElementById("queuedTotal").textContent=number(queued?.taskCount||0);
 document.getElementById("taskTotal").textContent=number(summary.totalTasks||0);
 document.getElementById("staleTotal").textContent=number(summary.staleTasks||0);
}
function renderBudgets(section){
 const budgets=section?.data?.budgets||[];
 document.getElementById("budgets").innerHTML=budgets.length?budgets.map(item=>
  '<div class="item"><div><strong>'+safe(item.scope_type)+' · '+safe(item.scope_id)+'</strong><span class="meta">'+(item.enabled?"Enabled":"Disabled")+' · Daily limit '+money(item.daily_limit_usd)+' · Monthly limit '+money(item.monthly_limit_usd)+'</span><span class="meta">Daily committed '+money(item.daily_committed_usd)+' · Monthly committed '+money(item.monthly_committed_usd)+'</span></div><span class="pill '+statusClass(item.enabled?"enabled":"disabled")+'">'+(item.enabled?"Active":"Disabled")+'</span></div>'
 ).join(""):empty("Budget data is unavailable or no budgets are configured.");
}
function renderFindings(report){
 const findings=report?.findings||[];
 document.getElementById("findingTotal").textContent=number(findings.length);
 document.getElementById("findings").innerHTML=findings.length?findings.map(item=>
  '<div class="item"><div><strong>'+safe(item.title)+'</strong><span class="meta">'+safe(item.source)+' · '+safe(item.detectedAt||"")+'</span><span class="meta">'+safe(item.description)+'</span></div><span class="pill '+statusClass(item.severity)+'">'+safe(item.severity)+'</span></div>'
 ).join(""):empty("No current findings were reported.");
}
function render(payload){
 const observer=payload.sections?.observer;
 const queue=payload.sections?.queue;
 const budget=payload.sections?.budget;
 const report=observer?.data||null;
 dashboard.classList.remove("hidden");
 document.getElementById("systemStatus").textContent=report?.systemStatus||"Unknown";
 document.getElementById("agentTotal").textContent=number(report?.operations?.agentRegistry?.total);
 document.getElementById("agentEnabled").textContent=number(report?.operations?.agentRegistry?.enabled);
 renderHealth(report);
 renderAgents(report);
 renderQueue(report,queue);
 renderBudgets(budget);
 renderFindings(report);
 const partial=[observer,queue,budget].filter(section=>section?.status!=="available").length;
 message.textContent=partial?"Some sections could not be verified. Check the affected section and refresh.":"All available operational sources loaded successfully.";
 document.getElementById("updatedAt").textContent="Updated "+new Date(payload.generatedAt).toLocaleString("en-US");
}
async function refreshDashboard(){
 const token=tokenInput.value.trim();
 if(!token){message.textContent="Enter ADMIN_API_TOKEN to continue.";return;}
 button.disabled=true;
 message.textContent="Loading verified operational data…";
 try{
  const response=await fetch("/api/admin/owner-operations",{
   method:"GET",
   headers:{"Authorization":"Bearer "+token,"Accept":"application/json"},
   cache:"no-store"
  });
  const payload=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(payload.error||"Request failed with HTTP "+response.status+".");
  render(payload);
 }catch(error){
  message.textContent=error instanceof Error?error.message:"Dashboard request failed.";
 }finally{
  button.disabled=false;
 }
}
button.addEventListener("click",refreshDashboard);
tokenInput.addEventListener("keydown",event=>{
 if(event.key==="Enter")refreshDashboard();
});
</script>
</body>
</html>`;
}

export async function handleOwnerOperationsDashboardPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/owner-operations") {
    return null;
  }

  if (request.method !== "GET") {
    return htmlResponse("Method not allowed.", 405);
  }

  return htmlResponse(renderDashboard());
}
