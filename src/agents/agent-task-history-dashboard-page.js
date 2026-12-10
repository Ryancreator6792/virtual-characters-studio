
import { localizeAgentTaskHistoryDashboardHtml } from "../i18n/agent-task-history-dashboard-page.js";


function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent Task History | Virtual Characters Studio</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:20px;background:#0b1020;color:#edf2ff;font-family:Arial,sans-serif}
main{max-width:1150px;margin:auto}
h1{font-size:25px;margin-bottom:8px}
h2{font-size:19px}
p{color:#aab6d3;line-height:1.8}
.panel{background:#151e33;border:1px solid #293653;border-radius:14px;padding:18px;margin:16px 0}
input,button,select{width:100%;padding:13px;border-radius:9px;font-size:15px}
input,select{background:#0b1020;color:white;border:1px solid #344362;margin:9px 0}
button{background:#4778ed;color:white;border:0;font-weight:bold;cursor:pointer}
button:disabled{opacity:.5;cursor:wait}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.metric{background:#10182b;border:1px solid #293653;border-radius:12px;padding:16px}
.metric strong{display:block;font-size:24px;margin-top:9px}
.muted{color:#9eaccb;font-size:13px}
.good{color:#48d597}
.warn{color:#f4bd59}
.bad{color:#ff737d}
.hidden{display:none}
#message{margin-top:12px;overflow-wrap:anywhere}
.task{background:#10182b;border:1px solid #293653;border-radius:12px;padding:16px;margin:12px 0}
.task-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.task-title{font-size:17px;font-weight:bold}
.pill{display:inline-block;border:1px solid #344362;border-radius:20px;padding:6px 11px;font-size:12px}
.task-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px;margin-top:14px}
.field{background:#151e33;padding:11px;border-radius:8px;overflow-wrap:anywhere}
.field span{display:block;color:#9eaccb;font-size:12px;margin-bottom:7px}
.field strong{font-size:14px}
.empty{text-align:center;padding:25px;color:#9eaccb}
.filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
</style>
</head>
<body>
<main>
<h1>تاریخچهٔ کارهای ایجنت‌ها</h1>
<p>
نمایش آخرین کارهای ثبت‌شده در سامانه، همراه با نام ایجنت،
گونهٔ کار، وضعیت و زمان انجام.
این صفحه فقط‌خواندنی است و هیچ کاری را اجرا یا تغییر نمی‌دهد.
</p>

<section class="panel">
<h2>دسترسی امن مدیر</h2>
<label for="token">توکن مدیر (ADMIN_API_TOKEN)</label>
<input id="token" type="password" autocomplete="off"
placeholder="توکن امنیتی را وارد کن">
<button id="refresh" type="button">دریافت تاریخچهٔ کارها</button>
<p class="muted">
توکن فقط برای درخواست کنونی استفاده می‌شود و در مرورگر ذخیره نمی‌شود.
</p>
<div id="message" aria-live="polite"></div>
</section>

<section id="dashboard" class="hidden">
<div class="grid">
<div class="metric">تعداد کارهای دریافت‌شده<strong id="total">—</strong></div>
<div class="metric">کارهای انجام‌شده<strong id="completed">—</strong></div>
<div class="metric">کارهای در صف<strong id="queued">—</strong></div>
<div class="metric">کارهای ناموفق<strong id="failed">—</strong></div>
<div class="metric">سقف دریافت<strong id="limit">—</strong></div>
<div class="metric">زمان دریافت گزارش<strong id="generated">—</strong></div>
</div>

<section class="panel">
<h2>جست‌وجو و پالایش</h2>
<div class="filters">
<div>
<label for="search">جست‌وجو بر پایه شناسه، ایجنت یا گونهٔ کار</label>
<input id="search" type="search" placeholder="برای نمونه: visual_director">
</div>
<div>
<label for="statusFilter">نمایش بر پایه وضعیت</label>
<select id="statusFilter">
<option value="">همهٔ وضعیت‌ها</option>
<option value="completed">انجام‌شده</option>
<option value="queued">در صف</option>
<option value="processing">در حال انجام</option>
<option value="failed">ناموفق</option>
</select>
</div>
</div>
<p class="muted">فیلترها فقط روی داده‌های دریافت‌شده کار می‌کنند و در پایگاه داده تغییری نمی‌دهند.</p>
</section>

<section class="panel">
<h2>فهرست کارها</h2>
<div id="tasks"></div>
</section>

<section class="panel">
<h2>محدودیت‌های ایمنی</h2>
<div id="safety" class="good"></div>
</section>
</section>
</main>

<script>
const button = document.getElementById("refresh");
const tokenInput = document.getElementById("token");
const message = document.getElementById("message");
let allTasks = [];

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;",
    "<":"&lt;",
    ">":"&gt;",
    '"':"&quot;",
    "'":"&#39;"
  })[char]);
}

function number(value) {
  const result = Number(value);
  return Number.isFinite(result)
    ? result.toLocaleString("fa-IR")
    : "—";
}

function timestamp(value) {
  if (!value) return "ثبت نشده";

  const raw = String(value);
  const normalized = raw.includes("T")
    ? raw
    : raw.replace(" ", "T") + "Z";

  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) {
    return safe(value);
  }

  return safe(date.toLocaleString("fa-IR", {
    dateStyle: "medium",
    timeStyle: "short"
  }));
}

function statusLabel(value) {
  const labels = {
    completed: "انجام‌شده",
    queued: "در صف",
    processing: "در حال انجام",
    failed: "ناموفق"
  };

  return labels[value] || value || "نامشخص";
}

function statusClass(value) {
  if (value === "completed") return "good";
  if (value === "queued" || value === "processing") return "warn";
  if (value === "failed") return "bad";
  return "";
}

function renderTasks() {
  const search = document.getElementById("search").value
    .trim()
    .toLowerCase();

  const selectedStatus =
    document.getElementById("statusFilter").value;

  const filtered = allTasks.filter(task => {
    const searchable = [
      task.taskId,
      task.agentId,
      task.taskType,
      task.projectId,
      task.characterId,
      task.contentId
    ].join(" ").toLowerCase();

    const matchesSearch =
      !search || searchable.includes(search);

    const matchesStatus =
      !selectedStatus || task.status === selectedStatus;

    return matchesSearch && matchesStatus;
  });

  const element = document.getElementById("tasks");

  if (filtered.length === 0) {
    element.innerHTML =
      '<div class="empty">کاری با این ویژگی‌ها پیدا نشد.</div>';
    return;
  }

  element.innerHTML = filtered.map(task =>
    '<article class="task">' +
      '<div class="task-head">' +
        '<div class="task-title">کار شماره ' +
          safe(number(task.taskId)) +
        '</div>' +
        '<span class="pill ' + statusClass(task.status) + '">' +
          safe(statusLabel(task.status)) +
        '</span>' +
      '</div>' +
      '<div class="task-grid">' +
        '<div class="field"><span>ایجنت</span><strong>' +
          safe(task.agentId || "ثبت نشده") +
        '</strong></div>' +
        '<div class="field"><span>گونهٔ کار</span><strong>' +
          safe(task.taskType || "ثبت نشده") +
        '</strong></div>' +
        '<div class="field"><span>شناسه پروژه</span><strong>' +
          safe(number(task.projectId)) +
        '</strong></div>' +
        '<div class="field"><span>شناسه کاراکتر</span><strong>' +
          safe(number(task.characterId)) +
        '</strong></div>' +
        '<div class="field"><span>شناسه محتوا</span><strong>' +
          safe(number(task.contentId)) +
        '</strong></div>' +
        '<div class="field"><span>اولویت</span><strong>' +
          safe(number(task.priority)) +
        '</strong></div>' +
        '<div class="field"><span>تعداد تلاش</span><strong>' +
          safe(number(task.attempts)) +
        '</strong></div>' +
        '<div class="field"><span>زمان ثبت</span><strong>' +
          timestamp(task.createdAt) +
        '</strong></div>' +
        '<div class="field"><span>زمان آغاز</span><strong>' +
          timestamp(task.startedAt) +
        '</strong></div>' +
        '<div class="field"><span>زمان پایان</span><strong>' +
          timestamp(task.completedAt) +
        '</strong></div>' +
      '</div>' +
    '</article>'
  ).join("");
}

async function loadHistory() {
  const token = tokenInput.value.trim();

  if (!token) {
    message.textContent = "ابتدا توکن مدیر را وارد کن.";
    message.className = "bad";
    return;
  }

  button.disabled = true;
  message.textContent = "در حال دریافت تاریخچهٔ امن...";
  message.className = "muted";
  document.getElementById("dashboard").classList.add("hidden");

  try {
    const response = await fetch(
      "/api/agent-tasks/history?limit=50",
      {
        method: "GET",
        headers: {
          "Authorization": "Bearer " + token
        },
        cache: "no-store"
      }
    );

    const body = await response.json();

    if (!response.ok || body.success !== true) {
      throw new Error(
        response.status === 401
          ? "توکن مدیر معتبر نیست."
          : "دریافت تاریخچه ناموفق بود. HTTP " + response.status
      );
    }

    if (!Array.isArray(body.tasks)) {
      throw new Error("ساختار پاسخ تاریخچه معتبر نیست.");
    }

    allTasks = body.tasks;

    const count = status =>
      allTasks.filter(task => task.status === status).length;

    document.getElementById("total").textContent =
      number(allTasks.length);

    document.getElementById("completed").textContent =
      number(count("completed"));

    document.getElementById("queued").textContent =
      number(count("queued"));

    document.getElementById("failed").textContent =
      number(count("failed"));

    document.getElementById("limit").textContent =
      number(body.limit);

    document.getElementById("generated").textContent =
      timestamp(new Date().toISOString());

    const safety = body.safety || {};
    const safeMode =
      safety.readOnly === true &&
      safety.taskExecutionEnabled === false &&
      safety.aiCallsEnabled === false &&
      safety.paidServicesEnabled === false;

    document.getElementById("safety").textContent = safeMode
      ? "✓ فقط‌خواندنی؛ اجرای کار، فراخوانی هوش مصنوعی و خدمات پولی خاموش هستند."
      : "⚠ پاسخ سرور همهٔ شرط‌های ایمنی مورد انتظار را ندارد.";

    document.getElementById("safety").className =
      safeMode ? "good" : "bad";

    document.getElementById("dashboard").classList.remove("hidden");
    renderTasks();

    message.textContent =
      "تاریخچه با موفقیت دریافت شد. هیچ کاری اجرا یا تغییر نکرد.";

    message.className = "good";

  } catch (error) {
    allTasks = [];
    message.textContent = error.message || "خطای ناشناخته";
    message.className = "bad";
  } finally {
    button.disabled = false;
  }
}

button.addEventListener("click", loadHistory);
document.getElementById("search").addEventListener("input", renderTasks);
document.getElementById("statusFilter").addEventListener("change", renderTasks);
</script>
</body>
</html>`;
}

export async function handleAgentTaskHistoryDashboardPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/agent-task-history") {
    return null;
  }

  if (request.method !== "GET") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: {
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer"
      }
    });
  }

  return new Response(localizeAgentTaskHistoryDashboardHtml(renderDashboard()), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}
