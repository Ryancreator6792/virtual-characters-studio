import { runObserverChecks } from "../agents/observer-checks.js";
import { listAgents } from "../agents/agent-registry.js";
import { getPrioritizedAgentTaskQueue } from "../agents/agent-task-queue-store.js";
import { getAIBudgetReport } from "../ai/budget-report.js";
import { getDeadLetterAgentTaskOutboxReport } from "../agents/agent-task-outbox-dispatch-store.js";
import { createCompanionSessionContext } from "./companion-contracts.js";
import { resolveOwnerAccessPrincipal } from "./owner-access-identity.js";
import { searchOwnerCompanionKnowledge } from "./owner-companion-knowledge.js";
import { buildCompanionIncidentReports, formatCompanionIncidentReports } from "./owner-companion-incident-reports.js";

const CHAT_PATH = "/api/companion/owner/chat";
const MAX_MESSAGE_LENGTH = 2000;

function jsonResponse(data, status = 200) {
  const correlationId = crypto.randomUUID();
  return Response.json({ ...data, correlationId }, {
    status,
    headers: {
      "X-Correlation-ID": correlationId,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}

function htmlResponse() {
  const html = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark">
<title>VCS Owner Companion</title>
<style>
:root{color-scheme:dark;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;background:#0b1020;color:#edf1fb}
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:radial-gradient(circle at 80% 0,#1b2a49 0,transparent 42%),#0b1020;padding:20px}
main{max-width:900px;margin:0 auto;min-height:calc(100vh - 40px);display:flex;flex-direction:column;border:1px solid #293550;border-radius:20px;background:#111a2c;overflow:hidden;box-shadow:0 24px 80px #0006}
header{padding:22px 24px;border-bottom:1px solid #293550;background:#141f34}
h1{font-size:21px;margin:0 0 7px}header p{margin:0;color:#aab8d0;font-size:13px;line-height:1.8}
.status{display:inline-flex;align-items:center;gap:7px;margin-top:12px;color:#9ed8ba;font-size:12px}.dot{width:7px;height:7px;border-radius:50%;background:#53c58a}
#messages{flex:1;min-height:300px;max-height:65vh;overflow:auto;padding:22px;display:flex;flex-direction:column;gap:14px}
.message{max-width:88%;padding:13px 16px;border-radius:16px;line-height:1.9;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px}
.assistant{align-self:flex-start;background:#1b2941;border:1px solid #30415e}
.user{align-self:flex-end;background:#263b61;border:1px solid #3c5a88}
.meta{display:block;margin-top:8px;color:#8fa3c3;font-size:11px;direction:ltr;text-align:left}
form{padding:16px 20px 20px;border-top:1px solid #293550;background:#121c30}
textarea{width:100%;min-height:82px;resize:vertical;border:1px solid #344663;border-radius:12px;background:#0c1424;color:#f5f7fc;padding:13px;font:inherit;line-height:1.7;outline:none}
textarea:focus{border-color:#7ba8e8}button{margin-top:10px;border:0;border-radius:10px;padding:11px 22px;background:#80a9e8;color:#0b1424;font-weight:700;font-size:14px}
button:disabled{opacity:.5} .note{font-size:11px;color:#95a5bf;line-height:1.8;margin:10px 0 0}
@media(max-width:600px){body{padding:0}main{min-height:100vh;border-radius:0;border:0}#messages{max-height:none;padding:16px}.message{max-width:96%}header{padding:18px}}
</style>
</head>
<body>
<main>
<header>
<h1>VCS Owner Companion</h1>
<p>دستیار مدیریتی VCS · پاسخ‌ها بر پایه اطلاعات تأییدشده و فقط‌خواندنی پلتفرم</p>
<div class="status"><span class="dot"></span>حالت امن فعال · بدون تغییر داده یا اجرای وظیفه</div>
</header>
<section id="messages" aria-live="polite">
<div class="message assistant">سلام. من همراه مدیریتی VCS هستم. می‌توانم وضعیت سلامت، Agentها، صف وظایف و بودجه ثبت‌شده را از منابع واقعی بررسی و با ذکر منبع گزارش کنم. در این نسخه پاسخ‌ها مبتنی بر داده‌های مستقیم هستند؛ مدل مولد AI و عملیات اجرایی هنوز فعال نیستند.</div>
</section>
<form id="chatForm">
<textarea id="messageInput" maxlength="2000" required placeholder="مثلاً: وضعیت فعلی پلتفرم چطوره؟ یا صف وظایف و بودجه رو بررسی کن..." aria-label="پیام شما"></textarea>
<button id="sendButton" type="submit">ارسال پیام</button>
<p class="note">گفت‌وگو در این نسخه در مرورگر ذخیره نمی‌شود. برای اطلاعات تازه، هر پیام داده‌ها را دوباره از منابع مجاز می‌خواند. هیچ عملیات نوشتن، اجرای Agent یا سرویس پولی انجام نمی‌شود.</p>
</form>
</main>
<script>
(function(){
 const form=document.getElementById("chatForm");
 const input=document.getElementById("messageInput");
 const messages=document.getElementById("messages");
 const button=document.getElementById("sendButton");
 function addMessage(text,kind,meta){
  const item=document.createElement("div");
  item.className="message "+kind;
  item.textContent=text;
  if(meta){const small=document.createElement("small");small.className="meta";small.textContent=meta;item.appendChild(small);}
  messages.appendChild(item);messages.scrollTop=messages.scrollHeight;
 }
 form.addEventListener("submit",async function(event){
  event.preventDefault();
  const message=input.value.trim();
  if(!message)return;
  addMessage(message,"user");input.value="";button.disabled=true;button.textContent="در حال بررسی...";
  const pending=messages.lastElementChild;
  try{
   const response=await fetch("/api/companion/owner/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:message,locale:"fa"})});
   const result=await response.json();
   if(!response.ok){
    const error=new Error(result.error||"پاسخ از سرور دریافت نشد.");
    error.correlationId=result.correlationId||response.headers.get("X-Correlation-ID");
    error.status=response.status;
    throw error;
   }
   addMessage(result.answer,"assistant","منابع: "+result.evidence.map(item=>item.label+" ["+item.sourceType+"] ("+item.status+"; "+item.freshness+(item.observedAt?"; observed "+item.observedAt:"")+(item.recordCount!==null?"; records "+item.recordCount:"")+")").join(" · ")+" | پاسخ ساخته‌شده: "+result.generatedAt+" | شناسه پیگیری: "+result.correlationId);
  }catch(error){
   const correlationMeta=error.correlationId
    ? "HTTP "+(error.status||"")+" | شناسه پیگیری: "+error.correlationId
    : "شناسه پیگیری سرور دریافت نشد؛ احتمالاً درخواست به سرور نرسیده است.";
   addMessage("در دریافت پاسخ مشکلی رخ داد: "+error.message+"\nلطفاً اتصال را بررسی و دوباره تلاش کن.","assistant",correlationMeta);
  }
  finally{button.disabled=false;button.textContent="ارسال پیام";input.focus();}
 });
})();
</script>
</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY"
    }
  });
}

export function classifyOwnerQuestion(message) {
  const text = message.toLocaleLowerCase();
  if (/(dead[\s-]?letter|dead letter|قرنطینه|صف مرده)/i.test(text)) return "dead_letter";
  if (/(بودجه|هزینه|مصرف|اعتبار|budget|cost|spend)/i.test(text)) return "budget";
  if (/(صف|وظیفه|تسک|پردازش|queue|task|processing)/i.test(text)) return "queue";
  if (/(ایجنت|عامل|agent|registry)/i.test(text)) return "agents";
  if (/(مجوز|دسترسی|معماری|زبان|مراحل توسعه|فاز|دستیار|permission|authorization|architecture|locale|language|companion|roadmap)/i.test(text)) return "guidance";
  if (/(سلامت|وضعیت|گزارش|مشکل|سیستم|پلتفرم|health|status|overview|incident)/i.test(text)) return "health";
  return "guidance";
}

function money(value) {
  const number = Number(value);
  return value === null || value === undefined || value === ""
    ? "تعریف‌نشده"
    : Number.isFinite(number) ? "$" + number.toFixed(4) : "نامشخص";
}
export function buildEvidenceRecord({
  label,
  sourceId = "unspecified",
  section,
  sourceType = "operational_read",
  recordCount = null
}) {
  const available = section?.status === "available" && section.data !== null;
  const candidateTimestamp = section?.observedAt ?? section?.data?.generatedAt;
  const observedAt = typeof candidateTimestamp === "string" &&
      Number.isFinite(Date.parse(candidateTimestamp))
    ? candidateTimestamp
    : null;

  return {
    label,
    sourceId,
    sourceType,
    status: available ? "available" : "unavailable",
    observedAt,
    freshness: sourceType === "versioned_document"
      ? "versioned_document"
      : observedAt ? "fresh_at_read" : "timestamp_unavailable",
    recordCount: Number.isSafeInteger(recordCount) && recordCount >= 0
      ? recordCount
      : null
  };
}

export function buildAnswer(intent, sections, locale) {
  const fa = locale === "fa";
  const observer = sections.observer;
  const queue = sections.queue;
  const budget = sections.budget;
  const evidence = [];

  if (intent === "health") {
    evidence.push(buildEvidenceRecord({ label: "System Observer", sourceId: "system_observer", section: observer, sourceType: "runtime_observer", recordCount: Array.isArray(observer?.data?.findings) ? observer.data.findings.length : null }));
    if (!observer?.data) {
      return { answer: fa
        ? "اطلاعات سلامت از Observer در دسترس نیست؛ بنابراین نمی‌توانم وضعیت کلی را تأیید کنم. لطفاً بعداً دوباره بررسی کن."
        : "Observer health data is unavailable, so I cannot verify overall platform health. Please try again later.", evidence };
    }
    const report = observer.data;
    const checks = Array.isArray(report.checks) ? report.checks : [];
    const findings = Array.isArray(report.findings) ? report.findings : [];
    const checkLines = checks.map(item => "- " + item.name + ": " + item.status).join("\n");
    const findingLines = findings.length
      ? findings.map(item => "- [" + item.severity + "] " + item.title + ": " + item.description).join("\n")
      : (fa ? "یافته بحرانی یا هشدار ثبت‌شده‌ای در این بررسی وجود ندارد." : "No warning or critical findings were returned.");
    return { answer: (fa
      ? "گزارش وضعیت پلتفرم\nوضعیت Observer: " + report.systemStatus + "\nزمان بررسی: " + report.generatedAt + "\n\nبررسی‌ها:\n" + (checkLines || "داده‌ای ثبت نشده") + "\n\nیافته‌ها:\n" + findingLines + "\n\nاین گزارش فقط وضعیت مشاهده‌شده را نشان می‌دهد؛ هیچ اصلاح یا تغییری انجام نشده است."
      : "Platform status report\nObserver status: " + report.systemStatus + "\nChecked at: " + report.generatedAt + "\n\nChecks:\n" + (checkLines || "No check data") + "\n\nFindings:\n" + findingLines + "\n\nThis is an observation only; no changes were made."), evidence };
  }

  if (intent === "agents") {
    evidence.push(buildEvidenceRecord({ label: "System Observer / agent registry", sourceId: "system_observer.agent_registry", section: observer, sourceType: "runtime_observer", recordCount: Array.isArray(observer?.data?.operations?.agentRegistry?.agents) ? observer.data.operations.agentRegistry.agents.length : null }));
    const agents = observer?.data?.operations?.agentRegistry?.agents;
    if (!Array.isArray(agents)) return { answer: fa ? "اطلاعات فهرست Agentها در حال حاضر در دسترس نیست؛ نمی‌توانم تعداد یا وضعیت آن‌ها را تأیید کنم." : "Agent registry data is currently unavailable; I cannot verify its count or status.", evidence };
    const enabled = agents.filter(item => item.enabled).length;
    const lines = agents.map(item => "- " + item.name + ": " + (item.enabled ? "enabled" : "disabled") + " · " + item.autonomy).join("\n");
    return { answer: fa
      ? "گزارش فهرست Agentها\nتعداد ثبت‌شده: " + agents.length + "\nفعال: " + enabled + "\nغیرفعال: " + (agents.length - enabled) + "\n\n" + lines + "\n\nاین اطلاعات از Registry خوانده شده و هیچ تنظیمی تغییر نکرده است."
      : "Agent registry report\nRegistered: " + agents.length + "\nEnabled: " + enabled + "\nDisabled: " + (agents.length - enabled) + "\n\n" + lines + "\n\nRead from the registry; no settings were changed.", evidence };
  }

  if (intent === "queue") {
    evidence.push(buildEvidenceRecord({ label: "Agent task queue", sourceId: "agent_task_queue", section: queue, sourceType: "database_read", recordCount: Array.isArray(queue?.data?.tasks) ? queue.data.tasks.length : null }));
    if (!queue?.data) return { answer: fa ? "اطلاعات صف وظایف در دسترس نیست؛ وضعیت صف را نمی‌توانم تأیید کنم." : "Task queue data is unavailable; I cannot verify its status.", evidence };
    const tasks = queue.data.tasks || [];
    const lines = tasks.length ? tasks.slice(0, 10).map(task => "- #" + task.taskId + " · " + task.agentId + " · " + task.taskType + " · priority " + task.priority).join("\n") : (fa ? "در صف فعلی، وظیفه queued ثبت نشده است." : "No queued tasks were returned.");
    return { answer: fa
      ? "گزارش صف وظایف\nکل وظایف queued: " + (queue.data.totalQueuedTasks ?? queue.data.returnedTasks) + "\nدارای مقدار نقش (غیرخالی): " + (queue.data.queuedTasksWithNonemptyRole ?? queue.data.returnedTasks) + "\nفاقد مقدار نقش: " + (queue.data.unattributedQueuedTasks ?? 0) + "\nنمایش‌داده‌شده در صفحه فعلی: " + queue.data.returnedTasks + "\nاجرای خودکار: " + (queue.data.policy?.automaticExecution ? "فعال" : "غیرفعال") + "\n\n" + lines + "\n\nموارد فاقد مقدار نقش از برنامه تخصیص کنار گذاشته می‌شوند و نیازمند بررسی انسانی هستند. این endpoint فقط صف را می‌خواند؛ هیچ وظیفه‌ای اجرا یا تغییر داده نشده است."
      : "Task queue report\nTotal queued tasks: " + (queue.data.totalQueuedTasks ?? queue.data.returnedTasks) + "\nTasks with a non-empty role value: " + (queue.data.queuedTasksWithNonemptyRole ?? queue.data.returnedTasks) + "\nTasks with an empty role field: " + (queue.data.unattributedQueuedTasks ?? 0) + "\nReturned in this page: " + queue.data.returnedTasks + "\nAutomatic execution: " + (queue.data.policy?.automaticExecution ? "enabled" : "disabled") + "\n\n" + lines + "\n\nTasks with an empty role field are excluded from allocation and require human review. This endpoint only reads the queue; no task was executed or changed.", evidence };
  }

  if (intent === "dead_letter") {
    const report = sections.deadLetter?.data;
    evidence.push(buildEvidenceRecord({
      label: "Dead-letter outbox inventory",
      sourceId: "agent_task_outbox + agent_tasks",
      section: sections.deadLetter,
      sourceType: "database_read",
      recordCount: Array.isArray(report?.items) ? report.items.length : null
    }));
    if (!report || !Array.isArray(report.items)) return { answer: fa
      ? "گزارش Dead Letter در دسترس نیست؛ وضعیت موارد قرنطینه‌شده را نمی‌توانم تأیید کنم."
      : "The dead-letter inventory is unavailable; I cannot verify quarantined items.", evidence };
    const lines = report.items.slice(0, 10).map(item =>
      "- Event " + item.eventId + " · Task #" + item.taskId +
      " · " + item.eventType + " · attempts " + item.attemptCount +
      " · task=" + item.task.status + "/" + item.task.recoveryState
    ).join("\n");
    return { answer: fa
      ? "گزارش Dead Letter (فقط‌خواندنی)\nزمان مشاهده: " + report.observedAt +
        "\nتعداد موارد برگشتی: " + report.returnedItems +
        "\n\n" + (lines || "موردی در فهرست محدود فعلی برنگشت.") +
        "\n\nاین گزارش فقط شناسه رویداد، تلاش‌ها و وضعیت Task را نشان می‌دهد. Payload، کلیدهای تکرارپذیری و اطلاعات Lease نمایش داده نمی‌شوند. هیچ Task بازیابی یا اجرا نشده و هیچ Queueای منتشر نشده است."
      : "Dead-letter inventory (read-only)\nObserved at: " + report.observedAt +
        "\nReturned items: " + report.returnedItems +
        "\n\n" + (lines || "No items were returned in the bounded inventory.") +
        "\n\nThis report exposes only event identifiers, attempts, and task state. Payloads, idempotency keys, and lease data are omitted. No task was recovered or executed and no Queue message was published.", evidence };
  }

  if (intent === "budget") {
    evidence.push(buildEvidenceRecord({ label: "AI budget report", sourceId: "ai_budget_report", section: budget, sourceType: "database_read", recordCount: Array.isArray(budget?.data?.budgets) ? budget.data.budgets.length : null }));
    const budgets = budget?.data?.budgets;
    if (!Array.isArray(budgets)) return { answer: fa ? "گزارش بودجه در دسترس نیست؛ برای جلوگیری از ارائه عدد حدسی، نمی‌توانم مصرف را اعلام کنم." : "Budget report is unavailable; I will not guess usage figures.", evidence };
    const lines = budgets.map(item =>
      "- " + item.scope_type + " #" + item.scope_id +
      " · enabled=" + Boolean(item.enabled) +
      " · daily committed " + money(item.daily_committed_usd) +
      " / limit " + money(item.daily_limit_usd) +
      " · monthly committed " + money(item.monthly_committed_usd) +
      " / limit " + money(item.monthly_limit_usd)
    ).join("\n");
    return { answer: fa
      ? "گزارش بودجه AI (USD)\n" + (lines || "رکورد بودجه‌ای برنگشت.") + "\n\nاین اعداد از گزارش بودجه خوانده شده‌اند؛ هیچ سقف یا رزروی تغییر نکرده است."
      : "AI budget report (USD)\n" + (lines || "No budget records returned.") + "\n\nRead from the budget report; no limits or reservations were changed.", evidence };
  }

  evidence.push(buildEvidenceRecord({
    label: "Owner Companion read-only guidance", sourceId: "owner_companion_knowledge_index",
    section: { status: "available", data: { generatedAt: null } },
    sourceType: "versioned_document"
  }));
  return {
    answer: fa
      ? "می‌توانم با داده‌های واقعی و فقط‌خواندنی درباره این موارد گزارش بدهم:\n- وضعیت سلامت و یافته‌های Observer\n- فهرست و وضعیت Agentها\n- صف وظایف و وضعیت اجرای خودکار\n- بودجه و مصرف ثبت‌شده AI\n\nلطفاً پرسشت را درباره یکی از این بخش‌ها مشخص‌تر بنویس. برای موضوعات خارج از این منابع، هنوز پاسخ تأییدشده‌ای ندارم."
      : "I can provide grounded, read-only reports about platform health and Observer findings, the Agent registry, the task queue, and recorded AI budgets. Please narrow your question to one of those areas. I do not yet have verified answers outside these sources.",
    evidence
  };
}

export async function readEvidenceSection(loader) {
  try {
    const data = await loader();
    return { status: "available", data, observedAt: new Date().toISOString() };
  } catch {
    return { status: "unavailable", data: null, observedAt: null };
  }
}

const NOT_REQUESTED_EVIDENCE = Object.freeze({
  status: "not_requested",
  data: null,
  observedAt: null
});

export async function loadOwnerCompanionEvidence(intent, env) {
  const db = env?.DB;
  const [observer, queue, budget, deadLetter] = await Promise.all([
    intent === "health"
      ? readEvidenceSection(() => runObserverChecks({ env }))
      : intent === "agents"
        ? readEvidenceSection(() => ({
            generatedAt: new Date().toISOString(),
            operations: { agentRegistry: { agents: listAgents() } }
          }))
        : Promise.resolve(NOT_REQUESTED_EVIDENCE),
    intent === "queue"
      ? readEvidenceSection(() => getPrioritizedAgentTaskQueue({ db, limit: 20 }))
      : Promise.resolve(NOT_REQUESTED_EVIDENCE),
    intent === "budget"
      ? readEvidenceSection(() => getAIBudgetReport({ db }))
      : Promise.resolve(NOT_REQUESTED_EVIDENCE),
    intent === "dead_letter"
      ? readEvidenceSection(() => getDeadLetterAgentTaskOutboxReport({ db, limit: 20 }))
      : Promise.resolve(NOT_REQUESTED_EVIDENCE)
  ]);

  return { observer, queue, budget, deadLetter };
}

export async function handleOwnerCompanionChatRoute(request, env, access) {
  const url = new URL(request.url);
  if (url.pathname !== CHAT_PATH) return null;

  const resolution = await resolveOwnerAccessPrincipal({
    access,
    expectedEmail: env?.OWNER_ACCESS_EMAIL
  });
  if (!resolution.ok) {
    return jsonResponse({
      error: resolution.status === 503
        ? "Owner authentication is not configured."
        : "Unauthorized."
    }, resolution.status);
  }

  if (request.method === "GET") return htmlResponse();
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  let rawBody;
  try {
    rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > 12000) {
      return jsonResponse({ error: "Request body is too large." }, 413);
    }
  } catch {
    return jsonResponse({ error: "A valid JSON request is required." }, 400);
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "A valid JSON request is required." }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body) ||
      typeof body.message !== "string" || !body.message.trim() ||
      body.message.trim().length > MAX_MESSAGE_LENGTH) {
    return jsonResponse({ error: "Message must contain 1 to 2000 characters." }, 400);
  }

  const session = createCompanionSessionContext({
    principal: resolution.principal,
    mode: "owner",
    locale: typeof body.locale === "string" ? body.locale : "fa"
  });

  const intent = classifyOwnerQuestion(body.message.trim());

  // Documentation questions use only the curated, version-controlled knowledge
  // index. They do not require operational DB access or call external services.
  if (intent === "guidance") {
    const matches = searchOwnerCompanionKnowledge(body.message.trim(), {
      locale: session.locale,
      limit: 3
    });
    const fa = session.locale === "fa";
    const answer = matches.length
      ? matches.map((item, index) =>
          (index + 1) + ". " + item.title + "\n" + item.answer +
          "\nمنبع: " + item.source + " — " + item.section
        ).join("\n\n")
      : (fa
          ? "در مستندات تأییدشده‌ای که اکنون به Companion متصل شده‌اند، پاسخ قابل استنادی برای این پرسش پیدا نکردم. برای جلوگیری از حدس‌زدن، پاسخ قطعی نمی‌دهم. می‌توانی پرسش را با واژه‌های دقیق‌تر درباره معماری Companion، زبان‌ها، مجوزها، Agentها یا مراحل توسعه مطرح کنی."
          : "I could not find a supported answer in the approved documentation currently connected to Companion. I will not guess. Try a more specific question about Companion architecture, locales, permissions, Agents, or delivery phases.");
    return jsonResponse({
      success: true,
      schemaVersion: "1.0.0",
      generatedAt: new Date().toISOString(),
      locale: session.locale,
      intent: matches.length ? "knowledge" : "guidance",
      answer,
      evidence: matches.map(item => buildEvidenceRecord({
        label: item.source + " — " + item.section,
        sourceId: item.source,
        section: { status: "available", data: {} },
        sourceType: "versioned_document"
      })),
      safety: {
        ownerAuthenticated: true,
        readOnly: true,
        databaseWrites: false,
        taskExecution: false,
        aiModelCalls: false,
        paidServices: false,
        budgetChanges: false,
        externalCommunications: false,
        conversationPersisted: false
      }
    });
  }

  if (intent !== "agents" && (!env?.DB || typeof env.DB.prepare !== "function")) {
    return jsonResponse({ error: "Operations database is unavailable." }, 503);
  }

  const sections = await loadOwnerCompanionEvidence(intent, env);

  const result = buildAnswer(intent, sections, session.locale);
  const incidentReports = intent === "health" && sections.observer?.data
    ? buildCompanionIncidentReports(sections.observer.data)
    : [];
  const incidentSummary = formatCompanionIncidentReports(incidentReports, session.locale);

  return jsonResponse({
    success: true,
    schemaVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
    locale: session.locale,
    intent,
    answer: incidentSummary ? result.answer + "\n\n" + incidentSummary : result.answer,
    evidence: result.evidence,
    incidentReports,
    safety: {
      ownerAuthenticated: true,
      readOnly: true,
      databaseWrites: false,
      taskExecution: false,
      aiModelCalls: false,
      paidServices: false,
      budgetChanges: false,
      externalCommunications: false,
      queuePublication: false,
      providerCalls: false,
      conversationPersisted: false
    }
  });
}
