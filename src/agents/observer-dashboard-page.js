
import {
  localizeObserverDashboardHtml
} from "../i18n/observer-dashboard-page.js";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>System Observer | Virtual Characters Studio</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#0b1020;color:#edf2ff;font-family:Arial,sans-serif;padding:22px}
main{max-width:1100px;margin:auto}
h1{font-size:25px;margin-bottom:8px}
p{color:#aab6d3;line-height:1.8}
.panel{background:#151e33;border:1px solid #293653;border-radius:14px;padding:18px;margin:16px 0}
input,button{width:100%;padding:14px;border-radius:9px;font-size:15px}
input{background:#0b1020;color:white;border:1px solid #344362;margin:10px 0}
button{background:#4778ed;color:white;border:0;font-weight:bold;cursor:pointer}
button:disabled{opacity:.5;cursor:wait}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px}
.metric{background:#10182b;border:1px solid #293653;border-radius:12px;padding:16px}
.metric strong{display:block;font-size:25px;margin-top:10px}
.muted{color:#9eaccb;font-size:13px}
.status{font-weight:bold}
.good{color:#48d597}
.warn{color:#f4bd59}
.bad{color:#ff737d}
.item{padding:12px 0;border-bottom:1px solid #293653;overflow-wrap:anywhere}
.item:last-child{border:0}
.task-card{background:#10182b;border:1px solid #293653;border-radius:10px;padding:14px;margin:10px 0}
.task-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin-top:12px}
.task-field{background:#151e33;padding:10px;border-radius:8px}
.task-field span{display:block;color:#9eaccb;font-size:12px;margin-bottom:5px}
.task-field strong{overflow-wrap:anywhere;font-size:14px}
.performance-card{background:#10182b;border:1px solid #293653;border-radius:12px;padding:15px;margin:12px 0}
.performance-card h3{margin:0 0 12px;font-size:17px}
.performance-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:9px}
.performance-field{background:#151e33;padding:10px;border-radius:8px}
.performance-field span{display:block;color:#9eaccb;font-size:12px;margin-bottom:6px}
.performance-field strong{font-size:16px;overflow-wrap:anywhere}
.ranking-card{background:#10182b;border:1px solid #344362;border-radius:12px;padding:16px;margin:12px 0}
.ranking-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.ranking-title{font-size:17px;font-weight:bold;overflow-wrap:anywhere}
.rank-number{font-size:20px;font-weight:bold;color:#8eb5ff}
.score{font-size:25px;font-weight:bold}
.review-reason{color:#f4bd59;font-size:13px;padding:5px 0}
.ranking-status{display:inline-block;border:1px solid #344362;border-radius:20px;padding:5px 10px;font-size:12px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;direction:ltr;text-align:left;background:#080d19;padding:14px;border-radius:10px;max-height:420px;overflow:auto}
#result{margin-top:16px}
.hidden{display:none}
</style>
</head>
<body>
<main>
<h1>مرکز پایش ایجنت‌ها</h1>
<p>گزارش زنده و فقط‌خواندنی سیستم Virtual Characters Studio</p>

<section class="panel">
<label for="token">توکن مدیر (ADMIN_API_TOKEN)</label>
<input id="token" type="password" autocomplete="off"
placeholder="توکن امنیتی را وارد کن">
<button id="refresh" type="button">دریافت گزارش سیستم</button>
<p class="muted">توکن در مرورگر ذخیره نمی‌شود و فقط برای درخواست فعلی استفاده می‌شود.</p>
<div id="message" aria-live="polite"></div>
</section>

<section id="overview" class="hidden">
<div class="grid">
<div class="metric">وضعیت سیستم<strong id="systemStatus">—</strong></div>
<div class="metric">کل ایجنت‌ها<strong id="agentTotal">—</strong></div>
<div class="metric">ایجنت‌های فعال<strong id="agentEnabled">—</strong></div>
<div class="metric">کل وظایف<strong id="taskTotal">—</strong></div>
<div class="metric">وظایف تکرارشده<strong id="taskRetries">—</strong></div>
<div class="metric">وظایف معطل‌مانده<strong id="staleTaskTotal">—</strong></div>
<div class="metric">هشدارها<strong id="warningTotal">—</strong></div>
</div>

<section class="panel">
<h2>وضعیت ایجنت‌ها</h2>
<div id="agents"></div>
</section>

<section class="panel">
<h2>صف وظایف</h2>
<div id="tasks"></div>
</section>

<section class="panel">
<h2>جزئیات وظایف معطل‌مانده</h2>
<p class="muted">
وظیفه در صف بیش از ۲۴ ساعت یا وظیفه در حال اجرا بیش از ۳۰ دقیقه،
در این بخش نمایش داده می‌شود. این گزارش فقط‌خواندنی است.
</p>
<div id="staleTasks"></div>
</section>

<section class="panel">
<h2>کارنامه عملکرد ایجنت‌ها</h2>
<p class="muted">
آمار تجمیعی وظایف، نرخ موفقیت، نرخ شکست و میانگین زمان انجام کار.
این بخش فقط گزارش می‌دهد و هیچ وظیفه‌ای را اجرا یا تغییر نمی‌دهد.
</p>

<div class="grid">
<div class="metric">کل وظایف ثبت‌شده<strong id="performanceTotal">—</strong></div>
<div class="metric">وظایف موفق<strong id="performanceCompleted">—</strong></div>
<div class="metric">وظایف ناموفق<strong id="performanceFailed">—</strong></div>
<div class="metric">نرخ موفقیت کل<strong id="performanceSuccessRate">—</strong></div>
<div class="metric">نرخ شکست کل<strong id="performanceFailureRate">—</strong></div>
<div class="metric">وظایف در صف<strong id="performanceQueued">—</strong></div>
<div class="metric">وظایف در حال اجرا<strong id="performanceProcessing">—</strong></div>
<div class="metric">تعداد ایجنت‌های دارای سابقه<strong id="performanceAgentCount">—</strong></div>
</div>

<div id="performanceAgents"></div>
</section>

<section class="panel">
<h2>رتبه‌بندی و ارزیابی ایجنت‌ها</h2>
<p class="muted">
رتبه‌بندی بر پایه نرخ موفقیت، تلاش مجدد و وظایف معطل‌مانده محاسبه می‌شود.
حداقل ۵ وظیفه تکمیل‌شده یا ناموفق برای دریافت رتبه لازم است.
این ارزیابی فقط‌خواندنی است و هیچ سطح دسترسی یا تنظیمی را تغییر نمی‌دهد.
</p>

<div class="grid">
<div class="metric">کل ایجنت‌های شناسایی‌شده<strong id="totalEvaluationAgentCount">—</strong></div>
<div class="metric">ایجنت‌های ارزیابی‌شده<strong id="evaluatedAgentCount">—</strong></div>
<div class="metric">ایجنت‌های خارج از محدوده ارزیابی<strong id="notEvaluatedAgentCount">—</strong></div>
<div class="metric">ایجنت‌های برتر<strong id="topPerformerCount">—</strong></div>
<div class="metric">ایجنت‌های عادی<strong id="solidAgentCount">—</strong></div>
<div class="metric">نیازمند بازبینی<strong id="reviewAgentCount">—</strong></div>
<div class="metric">داده ناکافی<strong id="insufficientAgentCount">—</strong></div>
</div>

<div id="agentRankings"></div>
</section>

<section class="panel">
<h2>بررسی‌های سلامت</h2>
<div id="checks"></div>
</section>

<section class="panel">
<h2>یافته‌ها و هشدارها</h2>
<div id="findings"></div>
</section>

<section class="panel">
<h2>گزارش خام</h2>
<pre id="raw"></pre>
</section>
</section>
</main>

<script>
const button = document.getElementById("refresh");
const tokenInput = document.getElementById("token");
const message = document.getElementById("message");

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[char]);
}

function statusClass(status) {
  if (status === "healthy" || status === "top_performer") return "good";
  if (
    status === "degraded" ||
    status === "warning" ||
    status === "queued" ||
    status === "solid" ||
    status === "insufficient_data"
  ) return "warn";

  if (
    status === "unhealthy" ||
    status === "critical" ||
    status === "failed" ||
    status === "needs_review"
  ) return "bad";

  return "muted";
}

function statusLabel(status) {
  const labels = {
    top_performer: "ایجنت برتر",
    solid: "عملکرد قابل قبول",
    needs_review: "نیازمند بازبینی",
    insufficient_data: "داده ناکافی"
  };

  return labels[status] || status || "نامشخص";
}

function renderItems(target, items, formatter) {
  const element = document.getElementById(target);

  if (!Array.isArray(items) || items.length === 0) {
    element.innerHTML = '<p class="muted">موردی برای نمایش وجود ندارد.</p>';
    return;
  }

  element.innerHTML = items.map(item =>
    '<div class="item">' + formatter(item) + '</div>'
  ).join("");
}

function formatNumber(value) {
  const number = Number(value);

  if (!Number.isFinite(number)) {
    return "—";
  }

  return number.toLocaleString("fa-IR");
}

function formatRate(value) {
  if (value === null || value === undefined) {
    return "داده کافی نیست";
  }

  const number = Number(value);

  if (!Number.isFinite(number)) {
    return "داده کافی نیست";
  }

  return number.toLocaleString("fa-IR") + "٪";
}

function formatDuration(value) {
  if (value === null || value === undefined) {
    return "داده کافی نیست";
  }

  const seconds = Number(value);

  if (!Number.isFinite(seconds) || seconds < 0) {
    return "نامشخص";
  }

  if (seconds < 60) {
    return formatNumber(Math.round(seconds)) + " ثانیه";
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);

  return formatNumber(minutes) + " دقیقه و " +
    formatNumber(remainingSeconds) + " ثانیه";
}

function formatTimestamp(value) {
  if (!value) return "ثبت نشده";

  const date = new Date(
    String(value).replace(" ", "T") +
    (String(value).endsWith("Z") ? "" : "Z")
  );

  if (Number.isNaN(date.getTime())) {
    return safe(value);
  }

  return safe(date.toLocaleString("fa-IR", {
    dateStyle: "medium",
    timeStyle: "short"
  }));
}

function renderStaleTasks(items) {
  const element = document.getElementById("staleTasks");

  if (!Array.isArray(items) || items.length === 0) {
    element.innerHTML =
      '<p class="good">در حال حاضر جزئیات وظیفه معطل‌مانده‌ای برای نمایش وجود ندارد.</p>';
    return;
  }

  element.innerHTML = items.map(task => {
    const status = safe(task.status);
    const statusColor = statusClass(task.status);

    return '<div class="task-card">' +
      '<strong>وظیفه شماره ' + safe(task.taskId) + '</strong>' +
      '<span class="status ' + statusColor + '"> — ' + status + '</span>' +
      '<div class="task-grid">' +

      '<div class="task-field">' +
      '<span>شناسه ایجنت</span>' +
      '<strong>' + safe(task.agentId || "نامشخص") + '</strong>' +
      '</div>' +

      '<div class="task-field">' +
      '<span>نوع وظیفه</span>' +
      '<strong>' + safe(task.taskType || "نامشخص") + '</strong>' +
      '</div>' +

      '<div class="task-field">' +
      '<span>زمان ایجاد</span>' +
      '<strong>' + formatTimestamp(task.createdAt) + '</strong>' +
      '</div>' +

      '<div class="task-field">' +
      '<span>زمان آغاز اجرا</span>' +
      '<strong>' + formatTimestamp(task.startedAt) + '</strong>' +
      '</div>' +

      '<div class="task-field">' +
      '<span>از چه زمانی معطل است</span>' +
      '<strong>' + formatTimestamp(task.staleSince) + '</strong>' +
      '</div>' +

      '</div>' +
      '</div>';
  }).join("");
}

function renderAgentPerformance(performance) {
  const element = document.getElementById("performanceAgents");

  if (!performance || !Array.isArray(performance.agents)) {
    element.innerHTML =
      '<p class="muted">اطلاعات عملکرد ایجنت‌ها در دسترس نیست.</p>';
    return;
  }

  if (performance.agents.length === 0) {
    element.innerHTML =
      '<p class="muted">هنوز سابقه‌ای برای نمایش عملکرد ایجنت‌ها ثبت نشده است.</p>';
    return;
  }

  element.innerHTML = performance.agents.map(agent => {
    return '<div class="performance-card">' +
      '<h3>' + safe(agent.agentId || "ایجنت نامشخص") + '</h3>' +
      '<div class="performance-grid">' +

      '<div class="performance-field">' +
      '<span>کل وظایف</span>' +
      '<strong>' + formatNumber(agent.totalTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>وظایف موفق</span>' +
      '<strong class="good">' + formatNumber(agent.completedTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>وظایف ناموفق</span>' +
      '<strong class="bad">' + formatNumber(agent.failedTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>نرخ موفقیت</span>' +
      '<strong>' + formatRate(agent.successRate) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>نرخ شکست</span>' +
      '<strong>' + formatRate(agent.failureRate) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>وظایف تکرارشده</span>' +
      '<strong>' + formatNumber(agent.retriedTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>وظایف معطل‌مانده</span>' +
      '<strong>' + formatNumber(agent.staleTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>میانگین زمان انجام</span>' +
      '<strong>' + formatDuration(agent.averageDurationSeconds) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>وظایف در صف</span>' +
      '<strong>' + formatNumber(agent.queuedTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>وظایف در حال اجرا</span>' +
      '<strong>' + formatNumber(agent.processingTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>آخرین وظیفه ثبت‌شده</span>' +
      '<strong>' + formatTimestamp(agent.latestCreatedAt) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>آخرین وظیفه تکمیل‌شده</span>' +
      '<strong>' + formatTimestamp(agent.latestCompletedAt) + '</strong>' +
      '</div>' +

      '</div>' +
      '</div>';
  }).join("");
}

function renderPerformanceSummary(performance) {
  const totals = performance?.totals || {};

  document.getElementById("performanceTotal").textContent =
    formatNumber(totals.totalTasks);

  document.getElementById("performanceCompleted").textContent =
    formatNumber(totals.completedTasks);

  document.getElementById("performanceFailed").textContent =
    formatNumber(totals.failedTasks);

  document.getElementById("performanceSuccessRate").textContent =
    formatRate(totals.successRate);

  document.getElementById("performanceFailureRate").textContent =
    formatRate(totals.failureRate);

  document.getElementById("performanceQueued").textContent =
    formatNumber(totals.queuedTasks);

  document.getElementById("performanceProcessing").textContent =
    formatNumber(totals.processingTasks);

  document.getElementById("performanceAgentCount").textContent =
    formatNumber(performance?.agentCount);

  renderAgentPerformance(performance);
}

function renderAgentRankings(evaluation) {
  const element = document.getElementById("agentRankings");

  if (!evaluation || !Array.isArray(evaluation.rankings)) {
    element.innerHTML =
      '<p class="muted">اطلاعات رتبه‌بندی در دسترس نیست.</p>';
    return;
  }

  const summary = evaluation.summary || {};

  document.getElementById("totalEvaluationAgentCount").textContent =
    formatNumber(summary.totalAgents);

  document.getElementById("evaluatedAgentCount").textContent =
    formatNumber(summary.evaluatedAgents);

  document.getElementById("notEvaluatedAgentCount").textContent =
    formatNumber(summary.notEvaluatedAgents);

  document.getElementById("topPerformerCount").textContent =
    formatNumber(summary.topPerformers);

  document.getElementById("solidAgentCount").textContent =
    formatNumber(summary.solidAgents);

  document.getElementById("reviewAgentCount").textContent =
    formatNumber(summary.agentsNeedingReview);

  document.getElementById("insufficientAgentCount").textContent =
    formatNumber(summary.insufficientDataAgents);

  if (evaluation.rankings.length === 0) {
    element.innerHTML =
      '<p class="muted">هنوز داده‌ای برای رتبه‌بندی ایجنت‌ها وجود ندارد.</p>';
    return;
  }

  element.innerHTML = evaluation.rankings.map(agent => {
    const rank = agent.rank === null
      ? "بدون رتبه"
      : "رتبه " + formatNumber(agent.rank);

    const score = agent.score === null
      ? "—"
      : formatRate(agent.score);

    const reasons = Array.isArray(agent.reviewReasons)
      ? agent.reviewReasons
      : [];

    const reasonsHtml = reasons.length > 0
      ? reasons.map(reason =>
          '<div class="review-reason">• ' + safe(reason) + '</div>'
        ).join("")
      : '<div class="muted">دلیل بازبینی ثبت نشده است.</div>';

    return '<div class="ranking-card">' +
      '<div class="ranking-head">' +
      '<div>' +
      '<div class="rank-number">' + rank + '</div>' +
      '<div class="ranking-title">' + safe(agent.agentId) + '</div>' +
      '</div>' +
      '<div>' +
      '<div class="score">' + score + '</div>' +
      '<span class="ranking-status ' +
      statusClass(agent.status) + '">' +
      safe(statusLabel(agent.status)) +
      '</span>' +
      '</div>' +
      '</div>' +

      '<div class="performance-grid">' +

      '<div class="performance-field">' +
      '<span>کل وظایف</span>' +
      '<strong>' + formatNumber(agent.totalTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>وظایف تکمیل‌شده یا ناموفق</span>' +
      '<strong>' + formatNumber(agent.resolvedTasks) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>نرخ موفقیت</span>' +
      '<strong>' + formatRate(agent.successRate) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>نرخ شکست</span>' +
      '<strong>' + formatRate(agent.failureRate) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>نرخ تلاش مجدد</span>' +
      '<strong>' + formatRate(agent.retryRate) + '</strong>' +
      '</div>' +

      '<div class="performance-field">' +
      '<span>نرخ وظایف معطل‌مانده</span>' +
      '<strong>' + formatRate(agent.staleRate) + '</strong>' +
      '</div>' +

      '</div>' +

      '<div style="margin-top:12px">' +
      '<strong>دلیل و وضعیت ارزیابی</strong>' +
      reasonsHtml +
      '</div>' +
      '</div>';
  }).join("");
}

async function loadReport() {
  const token = tokenInput.value.trim();

  if (!token) {
    message.textContent = "ابتدا توکن مدیر را وارد کن.";
    return;
  }

  button.disabled = true;
  message.textContent = "در حال دریافت گزارش امن...";
  document.getElementById("overview").classList.add("hidden");

  try {
    const response = await fetch("/api/system/observer", {
      method: "GET",
      headers: { "Authorization": "Bearer " + token },
      cache: "no-store"
    });

    const body = await response.json();

    if (!response.ok || body.success !== true) {
      throw new Error(
        response.status === 401
          ? "توکن مدیر معتبر نیست."
          : "دریافت گزارش ناموفق بود. HTTP " + response.status
      );
    }

    const report = body.report || {};
    const operations = report.operations || {};
    const agents = operations.agentRegistry || {};
    const tasks = operations.taskQueue || {};
    const performance = operations.agentPerformance || null;
    const evaluation = operations.agentEvaluation || null;

    document.getElementById("systemStatus").textContent =
      report.systemStatus || "unknown";

    document.getElementById("systemStatus").className =
      "status " + statusClass(report.systemStatus);

    document.getElementById("agentTotal").textContent =
      agents.total ?? 0;

    document.getElementById("agentEnabled").textContent =
      agents.enabled ?? 0;

    document.getElementById("taskTotal").textContent =
      tasks.totalTasks ?? 0;

    document.getElementById("taskRetries").textContent =
      tasks.retriedTasks ?? 0;

    document.getElementById("staleTaskTotal").textContent =
      tasks.staleTasks ?? 0;

    document.getElementById("warningTotal").textContent =
      report.summary?.warnings ?? 0;

    renderItems("agents", agents.agents, agent =>
      '<strong>' + safe(agent.name) + '</strong>' +
      '<div class="muted">' + safe(agent.id) + '</div>' +
      '<div>بخش: ' + safe(agent.department || "نامشخص") + '</div>' +
      '<div>سطح اختیار: ' + safe(agent.autonomy) + '</div>' +
      '<div>قابلیت‌ها: ' + safe(agent.capabilityCount) + '</div>' +
      '<div class="' + (agent.enabled ? "good" : "warn") + '">' +
      (agent.enabled ? "فعال" : "غیرفعال") + '</div>'
    );

    renderItems("tasks", tasks.byStatus, item =>
      '<strong>' + safe(item.status) + '</strong>' +
      '<div>تعداد: ' + safe(item.taskCount) + '</div>' +
      '<div class="muted">تلاش مجدد: ' + safe(item.retriedTasks) + '</div>' +
      '<div class="muted">وظایف معطل‌مانده: ' + safe(item.staleTasks) + '</div>'
    );

    renderStaleTasks(tasks.staleTaskDetails);
    renderPerformanceSummary(performance);
    renderAgentRankings(evaluation);

    renderItems("checks", report.checks, item =>
      '<strong>' + safe(item.name) + '</strong>' +
      '<span class="status ' + statusClass(item.status) + '">' +
      ' — ' + safe(item.status) + '</span>'
    );

    renderItems("findings", report.findings, item =>
      '<strong>' + safe(item.title) + '</strong>' +
      '<div class="status ' + statusClass(item.severity) + '">' +
      safe(item.severity) + '</div>' +
      '<p>' + safe(item.description) + '</p>'
    );

    document.getElementById("raw").textContent =
      JSON.stringify(report, null, 2);

    document.getElementById("overview").classList.remove("hidden");
    message.textContent = "گزارش با موفقیت دریافت شد.";
    message.className = "good";
  } catch (error) {
    message.textContent = error.message || "خطای ناشناخته";
    message.className = "bad";
  } finally {
    button.disabled = false;
  }
}

button.addEventListener("click", loadReport);
</script>
</body>
</html>`;
}

export async function handleObserverDashboardPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/system-observer") {
    return null;
  }

  if (request.method !== "GET") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: { "Cache-Control": "no-store" }
    });
  }

  return new Response(
    localizeObserverDashboardHtml(renderDashboard()),
    {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=UTF-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer"
      }
    }
  );
}
