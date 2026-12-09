
function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Visual Plan Review | Virtual Characters Studio</title>
<style>
*{box-sizing:border-box}
body{margin:0;padding:18px;background:#0b1020;color:#edf2ff;font-family:Arial,sans-serif}
main{max-width:1100px;margin:auto}
h1{font-size:24px}
h2{font-size:19px}
p{color:#aab6d3;line-height:1.9}
.panel,.task{background:#151e33;border:1px solid #293653;border-radius:14px;padding:17px;margin:15px 0}
input,select,textarea,button{width:100%;padding:13px;border-radius:9px;font-size:15px;margin:8px 0}
input,select,textarea{background:#0b1020;color:white;border:1px solid #344362}
select option{background:#151e33;color:white}
textarea{min-height:90px;resize:vertical}
button{border:0;color:white;background:#4778ed;font-weight:bold;cursor:pointer}
button:disabled{opacity:.5;cursor:wait}
button.reject{background:#9d3948}
button.secondary{background:#344362}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px}
.metric,.field{background:#10182b;border:1px solid #293653;border-radius:10px;padding:13px;overflow-wrap:anywhere}
.metric strong{display:block;font-size:22px;margin-top:8px}
.field span{display:block;color:#9eaccb;font-size:12px;margin-bottom:7px}
.field strong{font-size:14px}
.muted{color:#9eaccb;font-size:13px}
.good{color:#48d597}
.warn{color:#f4bd59}
.bad{color:#ff737d}
.hidden{display:none}
#message{margin-top:12px;overflow-wrap:anywhere;line-height:1.8}
.job{background:#10182b;border:1px solid #344362;border-radius:11px;padding:14px;margin:12px 0}
.prompt{white-space:pre-wrap;direction:ltr;text-align:left;background:#0b1020;padding:12px;border-radius:8px;line-height:1.7;overflow-wrap:anywhere;font-size:13px}
.history{border-bottom:1px solid #293653;padding:12px 0;line-height:1.8}
.history:last-child{border:0}
.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.notice{background:#10182b;border:1px solid #344362;border-radius:10px;padding:14px;line-height:1.9}
</style>
</head>
<body>
<main>
<h1>بازبینی و تأیید طرح تصویری</h1>
<p>
در این صفحه می‌توانی برنامهٔ تصویری هر قسمت را بررسی کنی.
تأیید این طرح به‌تنهایی اجازهٔ ساخت تصویر، تماس با هوش مصنوعی بیرونی
یا پرداخت هزینه نمی‌دهد.
</p>

<section class="panel">
<h2>دسترسی امن مدیر</h2>
<label for="token">توکن مدیر</label>
<input id="token" type="password" autocomplete="off"
placeholder="ADMIN_API_TOKEN">

<button id="listButton" class="secondary" type="button">
دریافت فهرست طرح‌های آماده
</button>

<label for="planSelect">انتخاب طرح تصویری آماده</label>
<select id="planSelect" disabled>
<option value="">ابتدا فهرست طرح‌ها را دریافت کن</option>
</select>

<p class="muted">
با انتخاب یک طرح، شناسهٔ آن به‌طور خودکار در کادر پایین قرار می‌گیرد.
</p>

<label for="taskId">شناسهٔ وظیفهٔ برنامهٔ تصویری</label>
<input id="taskId" type="number" min="1" step="1"
placeholder="برای نمونه: 42">

<button id="loadButton" type="button">نمایش طرح تصویری</button>
<p class="muted">
توکن در مرورگر ذخیره نمی‌شود و فقط برای درخواست‌های همین صفحه به کار می‌رود.
</p>
<div id="message" aria-live="polite"></div>
</section>

<section id="dashboard" class="hidden">
<section class="panel">
<h2>خلاصهٔ طرح</h2>
<div class="grid">
<div class="metric">عنوان<strong id="title">—</strong></div>
<div class="metric">صحنه‌ها<strong id="scenes">—</strong></div>
<div class="metric">نماها<strong id="assets">—</strong></div>
<div class="metric">بسته‌ها<strong id="batches">—</strong></div>
</div>
<div id="policy" class="notice" style="margin-top:14px"></div>
</section>

<section class="panel">
<h2>نماهای تصویری</h2>
<p class="muted">
متن هر نما را بررسی کن. در صورت نیاز، یادداشت اصلاحی را هنگام رد طرح بنویس.
</p>
<div id="jobs"></div>
</section>

<section class="panel">
<h2>ثبت تصمیم مالک</h2>
<label for="note">یادداشت یا دلیل تصمیم</label>
<textarea id="note" maxlength="2000"
placeholder="برای نمونه: ظاهر شخصیت در نمای دوم باید با نمای اول هماهنگ شود."></textarea>
<div class="actions">
<button id="approveButton" type="button">تأیید طرح</button>
<button id="rejectButton" class="reject" type="button">رد و درخواست اصلاح</button>
</div>
<p class="muted">
این تصمیم فقط در سابقهٔ بازبینی ثبت می‌شود و هیچ کار تصویری را اجرا نمی‌کند.
</p>
</section>

<section class="panel">
<h2>سابقهٔ بازبینی</h2>
<div id="history"></div>
</section>
</section>
</main>

<script>
const listButton = document.getElementById("listButton");
const loadButton = document.getElementById("loadButton");
const approveButton = document.getElementById("approveButton");
const rejectButton = document.getElementById("rejectButton");
const planSelect = document.getElementById("planSelect");
const message = document.getElementById("message");

let currentTaskId = null;
let currentToken = null;
let currentPlan = null;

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

function showMessage(text, type = "muted") {
  message.textContent = text;
  message.className = type;
}

function setBusy(busy) {
  listButton.disabled = busy;
  loadButton.disabled = busy;
  approveButton.disabled = busy;
  rejectButton.disabled = busy;
}

async function loadPlanList() {
  const token = document.getElementById("token").value.trim();

  if (!token) {
    showMessage("ابتدا توکن مدیر را وارد کن.", "bad");
    return;
  }

  setBusy(true);
  planSelect.disabled = true;
  planSelect.innerHTML =
    '<option value="">در حال دریافت فهرست...</option>';

  showMessage("در حال دریافت فهرست طرح‌های تصویری آماده...");

  try {
    const response = await fetch(
      "/api/visual-execution-plans?limit=50",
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
          : "دریافت فهرست ناموفق بود. HTTP " + response.status
      );
    }

    if (!Array.isArray(body.plans)) {
      throw new Error("ساختار فهرست دریافتی معتبر نیست.");
    }

    if (body.plans.length === 0) {
      planSelect.innerHTML =
        '<option value="">هنوز طرح تصویری آماده‌ای وجود ندارد</option>';
      planSelect.disabled = true;
      showMessage("هیچ طرح تصویری آماده‌ای پیدا نشد.", "warn");
      return;
    }

    planSelect.innerHTML =
      '<option value="">یک طرح را انتخاب کن</option>' +
      body.plans.map(plan => {
        const title = plan.title || "بدون عنوان";
        const scenes = number(plan.totalScenes);
        const id = Number(plan.taskId);

        return '<option value="' + safe(id) + '">' +
          'شناسه ' + safe(number(id)) +
          ' | ' + safe(title) +
          ' | ' + scenes + ' صحنه' +
        '</option>';
      }).join("");

    planSelect.disabled = false;

    showMessage(
      number(body.plans.length) + " طرح آماده دریافت شد. یکی را انتخاب کن.",
      "good"
    );

  } catch (error) {
    planSelect.innerHTML =
      '<option value="">دریافت فهرست ناموفق بود</option>';
    planSelect.disabled = true;
    showMessage(error.message || "دریافت فهرست ناموفق بود.", "bad");
  } finally {
    setBusy(false);
  }
}

function renderJobs(plan) {
  const element = document.getElementById("jobs");
  const batches = Array.isArray(plan.batches) ? plan.batches : [];

  const jobs = batches.flatMap(batch =>
    Array.isArray(batch.jobs) ? batch.jobs : []
  );

  if (jobs.length === 0) {
    element.innerHTML =
      '<div class="notice">نمای تصویری در این طرح ثبت نشده است.</div>';
    return;
  }

  element.innerHTML = jobs.map((job, index) => {
    const characters = Array.isArray(job.characterReferences)
      ? job.characterReferences.join("، ")
      : "بدون ارجاع";

    return '<article class="job">' +
      '<h3>نمای ' + safe(number(index + 1)) + '</h3>' +
      '<div class="grid">' +
        '<div class="field"><span>شناسه نما</span><strong>' +
          safe(job.assetId) + '</strong></div>' +
        '<div class="field"><span>صحنه</span><strong>' +
          safe(number(job.sceneNumber)) + '</strong></div>' +
        '<div class="field"><span>شماره نما</span><strong>' +
          safe(number(job.shotNumber)) + '</strong></div>' +
        '<div class="field"><span>نوع نما</span><strong>' +
          safe(job.shotType) + '</strong></div>' +
        '<div class="field"><span>مکان</span><strong>' +
          safe(job.location) + '</strong></div>' +
        '<div class="field"><span>زمان</span><strong>' +
          safe(job.timeOfDay) + '</strong></div>' +
        '<div class="field"><span>نسبت تصویر</span><strong>' +
          safe(job.aspectRatio) + '</strong></div>' +
        '<div class="field"><span>کاراکترها</span><strong>' +
          safe(characters) + '</strong></div>' +
      '</div>' +
      '<p>حرکت دوربین: ' + safe(job.cameraMovement) + '</p>' +
      '<div class="muted">متن راهنمای تصویر</div>' +
      '<div class="prompt">' + safe(job.prompt) + '</div>' +
      '<p class="muted">وضعیت: ' + safe(job.status) +
        ' | ساخت تصویر: ' +
        (job.generationEnabled === true ? "روشن" : "خاموش") +
      '</p>' +
    '</article>';
  }).join("");
}

function renderHistory(reviews) {
  const element = document.getElementById("history");

  if (!Array.isArray(reviews) || reviews.length === 0) {
    element.innerHTML =
      '<div class="muted">هنوز تصمیمی برای این طرح ثبت نشده است.</div>';
    return;
  }

  element.innerHTML = reviews.map(review => {
    const approved = review.decision === "approved";

    return '<div class="history">' +
      '<strong class="' + (approved ? "good" : "bad") + '">' +
        (approved ? "تأیید شده" : "رد شده") +
      '</strong>' +
      '<div class="muted">ثبت‌کننده: ' +
        safe(review.reviewed_by) +
        ' | ' + timestamp(review.created_at) +
      '</div>' +
      '<div>' + safe(review.review_note || "بدون یادداشت") + '</div>' +
    '</div>';
  }).join("");
}

async function loadPlan() {
  const token = document.getElementById("token").value.trim();
  const rawId = document.getElementById("taskId").value.trim();

  if (!token) {
    showMessage("توکن مدیر را وارد کن.", "bad");
    return;
  }

  if (!/^[1-9][0-9]*$/.test(rawId)) {
    showMessage("شناسهٔ وظیفه باید یک عدد صحیح مثبت باشد.", "bad");
    return;
  }

  const taskId = Number(rawId);

  if (!Number.isSafeInteger(taskId)) {
    showMessage("شناسهٔ وظیفه معتبر نیست.", "bad");
    return;
  }

  setBusy(true);
  currentTaskId = null;
  currentToken = null;
  currentPlan = null;
  document.getElementById("dashboard").classList.add("hidden");
  showMessage("در حال دریافت طرح و سابقهٔ بازبینی...");

  try {
    const headers = {
      "Authorization": "Bearer " + token
    };

    const taskResponse = await fetch(
      "/api/agent-tasks/" + taskId,
      {
        method: "GET",
        headers,
        cache: "no-store"
      }
    );

    const taskBody = await taskResponse.json();

    if (!taskResponse.ok || taskBody.success !== true) {
      throw new Error(
        taskResponse.status === 401
          ? "توکن مدیر معتبر نیست."
          : "دریافت وظیفه ناموفق بود. HTTP " + taskResponse.status
      );
    }

    const task = taskBody.task;
    const plan = task?.outputData;

    if (
      task.taskType !== "episode_visual_execution_plan_create" ||
      task.agentId !== "visual_director" ||
      task.status !== "completed" ||
      !plan ||
      plan.documentType !== "episode_visual_execution_plan"
    ) {
      throw new Error("این شناسه مربوط به یک برنامهٔ تصویری کامل‌شده و معتبر نیست.");
    }

    const reviewResponse = await fetch(
      "/api/visual-execution-plans/" + taskId + "/reviews",
      {
        method: "GET",
        headers,
        cache: "no-store"
      }
    );

    const reviewBody = await reviewResponse.json();

    if (!reviewResponse.ok || reviewBody.success !== true) {
      throw new Error(
        "دریافت سابقهٔ بازبینی ناموفق بود. HTTP " +
        reviewResponse.status
      );
    }

    currentTaskId = taskId;
    currentToken = token;
    currentPlan = plan;

    document.getElementById("title").textContent =
      plan.sourceVisualPack?.title || "—";

    document.getElementById("scenes").textContent =
      number(plan.sourceVisualPack?.totalScenes);

    document.getElementById("assets").textContent =
      number(plan.executionSummary?.totalJobs);

    document.getElementById("batches").textContent =
      number(plan.executionSummary?.totalBatches);

    document.getElementById("policy").textContent =
      "حالت بازبینی: فقط بررسی انسانی | " +
      "ساخت تصویر: خاموش | هوش مصنوعی بیرونی: خاموش | " +
      "پرداخت: خاموش | انتشار: خاموش";

    renderJobs(plan);
    renderHistory(reviewBody.reviews);

    document.getElementById("dashboard").classList.remove("hidden");

    showMessage("طرح و سابقهٔ آن با موفقیت دریافت شد.", "good");

  } catch (error) {
    showMessage(error.message || "دریافت طرح ناموفق بود.", "bad");
  } finally {
    setBusy(false);
  }
}

async function submitReview(decision) {
  if (!currentTaskId || !currentToken || !currentPlan) {
    showMessage("ابتدا یک طرح معتبر را باز کن.", "bad");
    return;
  }

  const note = document.getElementById("note").value.trim();

  if (decision === "rejected" && !note) {
    showMessage("برای رد طرح، دلیل یا درخواست اصلاح را بنویس.", "bad");
    return;
  }

  const confirmation = decision === "approved"
    ? "آیا از تأیید این طرح تصویری مطمئنی؟"
    : "آیا می‌خواهی این طرح را رد کنی؟";

  if (!window.confirm(confirmation)) {
    return;
  }

  setBusy(true);
  showMessage("در حال ثبت تصمیم مالک...");

  try {
    const response = await fetch(
      "/api/visual-execution-plans/" + currentTaskId + "/review",
      {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + currentToken,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          decision,
          note
        })
      }
    );

    const body = await response.json();

    if (!response.ok || body.success !== true) {
      throw new Error(
        "ثبت تصمیم ناموفق بود. HTTP " + response.status +
        (body.error ? " - " + body.error : "")
      );
    }

    document.getElementById("note").value = "";

    showMessage(
      decision === "approved"
        ? "تأیید طرح ثبت شد. ساخت تصویر همچنان خاموش است."
        : "رد طرح و یادداشت اصلاح ثبت شد. هیچ تصویری ساخته نشد.",
      "good"
    );

    await loadHistoryOnly();

  } catch (error) {
    showMessage(error.message || "ثبت تصمیم ناموفق بود.", "bad");
  } finally {
    setBusy(false);
  }
}

async function loadHistoryOnly() {
  const response = await fetch(
    "/api/visual-execution-plans/" + currentTaskId + "/reviews",
    {
      method: "GET",
      headers: {
        "Authorization": "Bearer " + currentToken
      },
      cache: "no-store"
    }
  );

  const body = await response.json();

  if (!response.ok || body.success !== true) {
    throw new Error("سابقهٔ بازبینی دوباره دریافت نشد.");
  }

  renderHistory(body.reviews);
}

listButton.addEventListener("click", loadPlanList);
loadButton.addEventListener("click", loadPlan);

planSelect.addEventListener("change", () => {
  document.getElementById("taskId").value = planSelect.value;

  if (planSelect.value) {
    showMessage("طرح انتخاب شد. حالا دکمهٔ نمایش طرح تصویری را بزن.", "good");
  }
});

approveButton.addEventListener("click", () => {
  submitReview("approved");
});

rejectButton.addEventListener("click", () => {
  submitReview("rejected");
});
</script>
</body>
</html>`;
}

export async function handleVisualExecutionPlanReviewDashboardPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/visual-execution-plan-review") {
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
