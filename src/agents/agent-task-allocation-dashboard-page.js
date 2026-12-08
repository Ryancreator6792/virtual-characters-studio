
function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent Task Allocation | Virtual Characters Studio</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:20px;background:#0b1020;color:#edf2ff;font-family:Arial,sans-serif}
main{max-width:1150px;margin:auto}
h1{font-size:25px;margin-bottom:8px}
h2{font-size:19px}
p{color:#aab6d3;line-height:1.8}
.panel{background:#151e33;border:1px solid #293653;border-radius:14px;padding:18px;margin:16px 0}
input,button{width:100%;padding:14px;border-radius:9px;font-size:15px}
input{background:#0b1020;color:white;border:1px solid #344362;margin:10px 0}
button{background:#4778ed;color:white;border:0;font-weight:bold;cursor:pointer}
button:disabled{opacity:.5;cursor:wait}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:12px}
.metric{background:#10182b;border:1px solid #293653;border-radius:12px;padding:16px}
.metric strong{display:block;font-size:25px;margin-top:10px;overflow-wrap:anywhere}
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
.rule{padding:13px 0;border-bottom:1px solid #293653;overflow-wrap:anywhere}
.rule:last-child{border:0}
.empty{text-align:center;padding:24px;color:#9eaccb}
.notice{background:#10182b;border:1px solid #344362;border-radius:10px;padding:14px;line-height:1.9}
</style>
</head>
<body>
<main>
<h1>برنامه تخصیص وظایف ایجنت‌ها</h1>
<p>
نمایش تصمیم پیشنهادی سیستم برای سپردن هر وظیفه به ایجنت مناسب،
بر اساس نقش، وضعیت فعال بودن و مجوزهای ثبت‌شده.
</p>

<section class="panel">
<h2>دسترسی امن مدیر</h2>
<label for="token">توکن مدیر (ADMIN_API_TOKEN)</label>
<input id="token" type="password" autocomplete="off"
placeholder="توکن امنیتی را وارد کن">
<button id="refresh" type="button">دریافت برنامه تخصیص</button>
<p class="muted">
توکن در مرورگر ذخیره نمی‌شود و فقط برای درخواست فعلی استفاده می‌شود.
</p>
<div id="message" aria-live="polite"></div>
</section>

<section id="dashboard" class="hidden">
<div class="grid">
<div class="metric">کل وظایف بررسی‌شده<strong id="total">—</strong></div>
<div class="metric">آماده تخصیص<strong id="ready">—</strong></div>
<div class="metric">مسدود یا غیرمجاز<strong id="blocked">—</strong></div>
<div class="metric">نیازمند تأیید مدیر<strong id="approval">—</strong></div>
<div class="metric">قواعد پشتیبانی‌شده<strong id="rulesCount">—</strong></div>
<div class="metric">زمان تولید گزارش<strong id="generated">—</strong></div>
</div>

<section class="panel">
<h2>گزارش آمادگی تخصیص</h2>
<p class="muted">
این گزارش دوباره فعال بودن ایجنت، مجوزهای لازم و نیاز به تأیید مدیر
را بررسی می‌کند. آماده بودن به معنی تخصیص خودکار نیست.
</p>
<div class="grid">
<div class="metric">کل وظایف ارزیابی‌شده<strong id="readinessTotal">—</strong></div>
<div class="metric">آماده بازبینی دستی<strong id="readinessReady">—</strong></div>
<div class="metric">نیازمند تأیید مالک<strong id="readinessApproval">—</strong></div>
<div class="metric">مسدود<strong id="readinessBlocked">—</strong></div>
</div>
<div id="readinessDecisions"></div>
</section>

<section class="panel">
<h2>وضعیت ایمنی و محدودیت‌ها</h2>
<div id="safety" class="notice"></div>
</section>

<section class="panel">
<h2>تصمیم‌های تخصیص وظایف</h2>
<p class="muted">
این تصمیم‌ها پیشنهادهای سیاست تخصیص هستند؛
هیچ تغییری در مسئولیت وظایف یا صف ایجاد نمی‌کنند.
</p>
<div id="decisions"></div>
</section>

<section class="panel">
<h2>قواعد تخصیص پشتیبانی‌شده</h2>
<p class="muted">
این فهرست فقط نوع وظایفی را نشان می‌دهد که در حال حاضر
برای آن‌ها قانون مشخصی در سیستم تعریف شده است.
</p>
<div id="rules"></div>
</section>
</section>
</main>

<script>
const button = document.getElementById("refresh");
const tokenInput = document.getElementById("token");
const message = document.getElementById("message");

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

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return safe(value);
  }

  return safe(date.toLocaleString("fa-IR", {
    dateStyle: "medium",
    timeStyle: "short"
  }));
}

function decisionLabel(value) {
  const labels = {
    ready: "آماده؛ ایجنت تأیید شده",
    assignment_recommended: "پیشنهاد تخصیص",
    approval_required: "نیازمند تأیید مدیر",
    blocked: "مسدود",
    reassignment_required: "نیازمند بازبینی مسئول",
    unsupported: "نوع وظیفه پشتیبانی نمی‌شود"
  };

  return labels[value] || value || "نامشخص";
}

function decisionClass(value) {
  if (value === "ready" || value === "assignment_recommended") {
    return "good";
  }

  if (value === "approval_required" || value === "reassignment_required") {
    return "warn";
  }

  return "bad";
}

function readinessLabel(value) {
  const labels = {
    eligible_for_manual_assignment_review:
      "آماده برای بازبینی واگذاری دستی",
    owner_approval_required:
      "نیازمند تأیید مالک",
    blocked:
      "مسدود"
  };

  return labels[value] || "وضعیت نامشخص";
}

function readinessClass(value) {
  if (value === "eligible_for_manual_assignment_review") {
    return "good";
  }

  if (value === "owner_approval_required") {
    return "warn";
  }

  return "bad";
}

function readinessReasonLabel(value) {
  const labels = {
    agent_and_permission_revalidated:
      "فعال بودن ایجنت و مجوز آن دوباره بررسی شده است.",
    owner_approval_required:
      "پیش از هر واگذاری، تأیید مالک لازم است.",
    unsupported_task_type:
      "برای این نوع وظیفه قانون تخصیص تعریف نشده است.",
    allocation_policy_mismatch:
      "اطلاعات وظیفه با قانون تخصیص همخوانی ندارد.",
    agent_unavailable:
      "ایجنت موردنظر فعال یا در دسترس نیست.",
    permission_not_granted:
      "مجوز لازم برای ایجنت ثبت نشده است.",
    assigned_agent_mismatch:
      "مسئول فعلی با ایجنت پیشنهادی تفاوت دارد.",
    allocation_not_eligible:
      "وظیفه شرایط لازم برای بازبینی واگذاری را ندارد."
  };

  return labels[value] || value || "دلیل مشخص نشده است.";
}

function reasonLabel(value) {
  const labels = {
    agent_and_permission_verified: "ایجنت و مجوز لازم تأیید شده‌اند.",
    eligible_agent_identified: "ایجنت واجد شرایط شناسایی شده است.",
    owner_approval_and_budget_gate_required:
      "تأیید مدیر و بررسی محدودیت بودجه لازم است.",
    agent_unavailable: "ایجنت موردنظر فعال یا در دسترس نیست.",
    permission_not_granted: "مجوز لازم برای ایجنت ثبت نشده است.",
    assigned_agent_mismatch: "مسئول فعلی با ایجنت پیشنهادی تفاوت دارد.",
    unsupported_task_type: "برای این نوع وظیفه قانون تخصیص تعریف نشده است."
  };

  return labels[value] || value || "دلیل مشخص نشده است.";
}

function renderReadiness(readiness) {
  const summary = readiness?.summary || {};
  const decisions = Array.isArray(readiness?.decisions)
    ? readiness.decisions
    : [];

  document.getElementById("readinessTotal").textContent =
    number(summary.totalTasks);

  document.getElementById("readinessReady").textContent =
    number(summary.readyTasks);

  document.getElementById("readinessApproval").textContent =
    number(summary.approvalRequiredTasks);

  document.getElementById("readinessBlocked").textContent =
    number(summary.blockedTasks);

  const element = document.getElementById("readinessDecisions");

  if (decisions.length === 0) {
    element.innerHTML =
      '<div class="empty">وظیفه‌ای برای ارزیابی آمادگی وجود ندارد.</div>';
    return;
  }

  element.innerHTML = decisions.map(item => {
    const approvalNotice = item.requiresOwnerApproval
      ? '<span class="pill warn">تأیید مالک الزامی است</span>'
      : "";

    const manualNotice = item.readyForAssignment === true
      ? '<span class="pill good">فقط آماده بازبینی دستی</span>'
      : "";

    return '<article class="task">' +
      '<div class="task-head">' +
        '<div class="task-title">وظیفه شماره ' +
          safe(number(item.taskId)) + '</div>' +
        '<span class="pill ' + readinessClass(item.readiness) + '">' +
          safe(readinessLabel(item.readiness)) +
        '</span>' +
      '</div>' +
      '<div style="margin-top:10px">' +
        approvalNotice + " " + manualNotice +
      '</div>' +
      '<div class="task-grid">' +
        '<div class="field"><span>نوع وظیفه</span><strong>' +
          safe(item.taskType) + '</strong></div>' +
        '<div class="field"><span>ایجنت پیشنهادی</span><strong>' +
          safe(item.recommendedAgentId || "بدون ایجنت") + '</strong></div>' +
        '<div class="field"><span>مجوز موردنیاز</span><strong>' +
          safe(item.requiredPermission || "—") + '</strong></div>' +
        '<div class="field"><span>آمادگی واگذاری</span><strong>' +
          (item.readyForAssignment === true ? "بله؛ بازبینی دستی" : "خیر") +
        '</strong></div>' +
        '<div class="field"><span>دلیل ارزیابی</span><strong>' +
          safe(readinessReasonLabel(item.reason)) + '</strong></div>' +
      '</div>' +
    '</article>';
  }).join("");
}

function renderDecisions(decisions) {
  const element = document.getElementById("decisions");

  if (!Array.isArray(decisions) || decisions.length === 0) {
    element.innerHTML =
      '<div class="empty">در حال حاضر وظیفه‌ای برای بررسی در صف وجود ندارد.</div>';
    return;
  }

  element.innerHTML = decisions.map((item, index) => {
    const approval = item.requiresOwnerApproval
      ? '<span class="pill warn">تأیید مدیر لازم است</span>'
      : "";

    const risk = item.risk
      ? '<div class="field"><span>سطح ریسک</span><strong>' +
        safe(item.risk) + '</strong></div>'
      : "";

    return '<article class="task">' +
      '<div class="task-head">' +
        '<div class="task-title">وظیفه شماره ' +
          safe(number(item.taskId)) + '</div>' +
        '<span class="pill ' + decisionClass(item.decision) + '">' +
          safe(decisionLabel(item.decision)) +
        '</span>' +
      '</div>' +
      '<div style="margin-top:10px">' + approval + '</div>' +
      '<div class="task-grid">' +
        '<div class="field"><span>جایگاه</span><strong>' +
          safe(number(index + 1)) + '</strong></div>' +
        '<div class="field"><span>نوع وظیفه</span><strong>' +
          safe(item.taskType) + '</strong></div>' +
        '<div class="field"><span>ایجنت پیشنهادی</span><strong>' +
          safe(item.recommendedAgentId || "بدون ایجنت") + '</strong></div>' +
        '<div class="field"><span>ایجنت فعلی</span><strong>' +
          safe(item.assignedAgentId || "تعیین نشده") + '</strong></div>' +
        '<div class="field"><span>مجوز موردنیاز</span><strong>' +
          safe(item.requiredPermission || "—") + '</strong></div>' +
        '<div class="field"><span>اولویت</span><strong>' +
          safe(number(item.priority)) + '</strong></div>' +
        '<div class="field"><span>وضعیت بررسی</span><strong>' +
          safe(item.decision) + '</strong></div>' +
        '<div class="field"><span>دلیل تصمیم</span><strong>' +
          safe(reasonLabel(item.reason)) + '</strong></div>' +
        '<div class="field"><span>تعداد تلاش‌ها</span><strong>' +
          safe(number(item.attempts)) + '</strong></div>' +
        risk +
      '</div>' +
    '</article>';
  }).join("");
}

function renderRules(rules) {
  const element = document.getElementById("rules");

  if (!Array.isArray(rules) || rules.length === 0) {
    element.innerHTML =
      '<div class="empty">قانون تخصیصی ثبت نشده است.</div>';
    return;
  }

  element.innerHTML = rules.map(rule =>
    '<div class="rule">' +
      '<strong>' + safe(rule.taskType) + '</strong>' +
      '<div class="muted">ایجنت: ' +
        safe(rule.agentId) + '</div>' +
      '<div class="muted">مجوز: ' +
        safe(rule.permission) + '</div>' +
      '<div class="muted">نیاز به تأیید مدیر: ' +
        (rule.requiresOwnerApproval ? "بله" : "خیر") +
      '</div>' +
      '<div class="muted">ریسک: ' +
        safe(rule.risk || "standard") + '</div>' +
    '</div>'
  ).join("");
}

function renderSafety(safety, policy, readinessSafety) {
  const element = document.getElementById("safety");

  const checks = [
    ["فقط‌خواندنی", safety.readOnly === true],
    ["تخصیص خودکار غیرفعال", safety.automaticAssignment === false],
    ["اجرای خودکار غیرفعال", safety.automaticExecution === false],
    ["تغییر خودکار اولویت غیرفعال", safety.automaticPriorityChanges === false],
    ["هوش مصنوعی پولی غیرفعال", safety.paidAiEnabled === false],
    ["فراخوانی هوش مصنوعی خارجی غیرفعال", safety.externalAiCallsEnabled === false],
    ["تأیید مدیر برای وظایف محدودشده", safety.ownerApprovalRequiredForRestrictedTasks === true],
    ["سیاست بدون اجرای خودکار", policy?.automaticExecution === false],
    ["ارزیابی آمادگی فقط‌خواندنی", readinessSafety?.readOnly === true],
    ["تخصیص خودکار در ارزیابی غیرفعال", readinessSafety?.automaticAssignment === false],
    ["اجرای خودکار در ارزیابی غیرفعال", readinessSafety?.automaticExecution === false],
    ["هوش مصنوعی پولی در ارزیابی غیرفعال", readinessSafety?.paidAiEnabled === false],
    ["فراخوانی هوش مصنوعی خارجی در ارزیابی غیرفعال", readinessSafety?.externalAiCallsEnabled === false]
  ];

  element.innerHTML = checks.map(item =>
    '<div class="' + (item[1] ? "good" : "bad") + '">' +
      (item[1] ? "✓ " : "⚠ ") + safe(item[0]) +
    '</div>'
  ).join("");
}

async function loadPlan() {
  const token = tokenInput.value.trim();

  if (!token) {
    message.textContent = "ابتدا توکن مدیر را وارد کن.";
    message.className = "bad";
    return;
  }

  button.disabled = true;
  message.textContent = "در حال دریافت برنامه تخصیص امن...";
  message.className = "muted";
  document.getElementById("dashboard").classList.add("hidden");

  try {
    const response = await fetch(
      "/api/agent-tasks/allocation-plan?limit=20",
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
          : "دریافت برنامه تخصیص ناموفق بود. HTTP " +
            response.status
      );
    }

    const plan = body.allocationPlan || {};
    const summary = plan.summary || {};
    const decisions = Array.isArray(plan.decisions)
      ? plan.decisions
      : [];
    const rules = Array.isArray(body.supportedRules)
      ? body.supportedRules
      : [];
    const readiness = body.allocationReadiness;

    if (!readiness || !readiness.summary ||
        !Array.isArray(readiness.decisions)) {
      throw new Error("گزارش آمادگی تخصیص در پاسخ سرور وجود ندارد.");
    }

    document.getElementById("total").textContent =
      number(summary.totalTasks);

    document.getElementById("ready").textContent =
      number(summary.readyTasks);

    document.getElementById("blocked").textContent =
      number(summary.blockedTasks);

    document.getElementById("approval").textContent =
      number(summary.approvalRequiredTasks);

    document.getElementById("rulesCount").textContent =
      number(rules.length);

    document.getElementById("generated").textContent =
      timestamp(body.generatedAt || plan.generatedAt);

    renderReadiness(readiness);
    renderSafety(
      body.safety || {},
      plan.policy || {},
      readiness.safety || {}
    );
    renderDecisions(decisions);
    renderRules(rules);

    document.getElementById("dashboard").classList.remove("hidden");

    message.textContent =
      "برنامه و گزارش آمادگی با موفقیت دریافت شدند. هیچ وظیفه‌ای تخصیص یا اجرا نشد.";

    message.className = "good";

  } catch (error) {
    message.textContent = error.message || "خطای ناشناخته";
    message.className = "bad";
  } finally {
    button.disabled = false;
  }
}

button.addEventListener("click", loadPlan);
</script>
</body>
</html>`;
}

export async function handleAgentTaskAllocationDashboardPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/agent-task-allocation") {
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

  return new Response(renderDashboard(), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}
