
import {
  localizeVisualExecutionPlanReviewDashboardHtml
} from "../i18n/visual-execution-plan-review-dashboard-page.js";

function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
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
.history.stale{border-left:3px solid #f4bd59;padding-left:10px}
.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.notice{background:#10182b;border:1px solid #344362;border-radius:10px;padding:14px;line-height:1.9}
</style>
</head>
<body>
<main>
<h1>Review and approve visual plan</h1>
<p>
Review the visual production plan for each episode.
Approval alone does not authorize image generation,
external AI calls or payments.
</p>

<section class="panel">
<h2>Administrator access</h2>
<label for="token">Administrator token</label>
<input id="token" type="password" autocomplete="off"
placeholder="ADMIN_API_TOKEN">

<button id="listButton" class="secondary" type="button">
Load available plans
</button>

<label for="planSelect">Select an available visual plan</label>
<select id="planSelect" disabled>
<option value="">Load the plan list first</option>
</select>

<p class="muted">
Selecting a plan automatically fills its ID below.
</p>

<label for="taskId">Visual plan task ID</label>
<input id="taskId" type="number" min="1" step="1"
placeholder="For example: 42">

<button id="loadButton" type="button">Show visual plan</button>
<p class="muted">
The token is not stored in the browser and is used only for requests on this page.
</p>
<div id="message" aria-live="polite"></div>
</section>

<section id="dashboard" class="hidden">
<section class="panel">
<h2>Plan summary</h2>
<div class="grid">
<div class="metric">Title<strong id="title">—</strong></div>
<div class="metric">Scenes<strong id="scenes">—</strong></div>
<div class="metric">Shots<strong id="assets">—</strong></div>
<div class="metric">Batches<strong id="batches">—</strong></div>
</div>
<div id="policy" class="notice" style="margin-top:14px"></div>
</section>

<section class="panel" id="preflightPanel" aria-live="polite">
<h2>Readiness preflight</h2>
<div id="preflightStatus" class="notice">Preflight has not been checked.</div>
<p id="preflightProvenance" class="muted">Source: visual execution plan preflight endpoint | Observation: not available</p>
<p id="preflightSafety" class="muted">This report is read-only. It never authorizes generation, execution, Queue publication, provider calls, payments, or publishing.</p>
</section>

<section class="panel">
<h2>Visual shots</h2>
<p class="muted">
Review each shot. If changes are needed, write a correction note when rejecting the plan.
</p>
<div id="jobs"></div>
</section>

<section class="panel">
<h2>Owner decision</h2>
<label for="note">Decision note or reason</label>
<textarea id="note" maxlength="2000"
placeholder="For example: The character appearance in shot two should match shot one."></textarea>
<div class="actions">
<button id="approveButton" type="button">Approve plan</button>
<button id="rejectButton" class="reject" type="button">Reject and request changes</button>
</div>
<p class="muted">
This decision is recorded only in the review history. It does not execute any visual task.
</p>
</section>

<section class="panel">
<h2>Review history</h2>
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
let currentPreflight = null;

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
    ? result.toLocaleString("en-US")
    : "—";
}

function timestamp(value) {
  if (!value) return "Not recorded";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return safe(value);
  }

  return safe(date.toLocaleString("en-US", {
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
    showMessage("Enter the administrator token first.", "bad");
    return;
  }

  setBusy(true);
  planSelect.disabled = true;
  planSelect.innerHTML =
    '<option value="">Loading available plans...</option>';

  showMessage("Loading available visual plans...");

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
          ? "The administrator token is invalid."
          : "Could not load the plan list. HTTP " + response.status
      );
    }

    if (!Array.isArray(body.plans)) {
      throw new Error("The received plan list has an invalid structure.");
    }

    if (body.plans.length === 0) {
      planSelect.innerHTML =
        '<option value="">There are no visual plans ready yet.</option>';
      planSelect.disabled = true;
      showMessage("No available visual plans were found.", "warn");
      return;
    }

    planSelect.innerHTML =
      '<option value="">Select a plan</option>' +
      body.plans.map(plan => {
        const title = plan.title || "Untitled";
        const scenes = number(plan.totalScenes);
        const id = Number(plan.taskId);

        return '<option value="' + safe(id) + '">' +
          'ID ' + safe(number(id)) +
          ' | ' + safe(title) +
          ' | ' + scenes + ' scenes' +
        '</option>';
      }).join("");

    planSelect.disabled = false;

    showMessage(
      number(body.plans.length) + " available plans received. Select one.",
      "good"
    );

  } catch (error) {
    planSelect.innerHTML =
      '<option value="">Could not load the plan list.</option>';
    planSelect.disabled = true;
    showMessage(error.message || "Could not load the plan list.", "bad");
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
      '<div class="notice">No visual shots are recorded in this plan.</div>';
    return;
  }

  element.innerHTML = jobs.map((job, index) => {
    const characters = Array.isArray(job.characterReferences)
      ? job.characterReferences.join(", ")
      : "No references";

    return '<article class="job">' +
      '<h3>Shot ' + safe(number(index + 1)) + '</h3>' +
      '<div class="grid">' +
        '<div class="field"><span>Shot ID</span><strong>' +
          safe(job.assetId) + '</strong></div>' +
        '<div class="field"><span>Scene</span><strong>' +
          safe(number(job.sceneNumber)) + '</strong></div>' +
        '<div class="field"><span>Shot number</span><strong>' +
          safe(number(job.shotNumber)) + '</strong></div>' +
        '<div class="field"><span>Shot type</span><strong>' +
          safe(job.shotType) + '</strong></div>' +
        '<div class="field"><span>Location</span><strong>' +
          safe(job.location) + '</strong></div>' +
        '<div class="field"><span>Time of day</span><strong>' +
          safe(job.timeOfDay) + '</strong></div>' +
        '<div class="field"><span>Aspect ratio</span><strong>' +
          safe(job.aspectRatio) + '</strong></div>' +
        '<div class="field"><span>Characters</span><strong>' +
          safe(characters) + '</strong></div>' +
      '</div>' +
      '<p>Camera movement: ' + safe(job.cameraMovement) + '</p>' +
      '<div class="muted">Image prompt</div>' +
      '<div class="prompt">' + safe(job.prompt) + '</div>' +
      '<p class="muted">Status: ' + safe(job.status) +
        ' | Image generation: ' +
        (job.generationEnabled === true ? "Enabled" : "Disabled") +
      '</p>' +
    '</article>';
  }).join("");
}

function renderHistory(reviews) {
  const element = document.getElementById("history");

  if (!Array.isArray(reviews) || reviews.length === 0) {
    element.innerHTML =
      '<div class="muted">No decisions have been recorded for this plan yet.</div>';
    return;
  }

  element.innerHTML = reviews.map(review => {
    const approved = review.decision === "approved";
    const stale = review.matchesCurrentPlan !== true;
    const statusClass = stale ? "warn" : (approved ? "good" : "bad");
    const staleMarker = stale
      ? '<span class="warn" role="img" aria-label="Stale review version" title="This decision applies to a different plan version."> ⚠</span>'
      : "";

    return '<div class="history' + (stale ? ' stale' : '') + '">' +
      '<strong class="' + statusClass + '">' +
        (approved ? "Approved" : "Rejected") +
      '</strong>' + staleMarker +
      '<div class="muted">Reviewer: ' +
        safe(review.reviewed_by) +
        ' | ' + timestamp(review.created_at) +
      '</div>' +
      '<div>' + safe(review.review_note || "No note") + '</div>' +
    '</div>';
  }).join("");
}

function renderPreflight(preflight, unavailableMessage = null) {
  const statusElement = document.getElementById("preflightStatus");
  const provenanceElement = document.getElementById("preflightProvenance");

  currentPreflight = preflight && typeof preflight === "object"
    ? preflight
    : null;

  if (!currentPreflight) {
    statusElement.className = "notice warn";
    statusElement.textContent = unavailableMessage ||
      "Preflight status is unavailable. Do not infer approval from this state.";
    provenanceElement.textContent =
      "Source: GET visual execution plan preflight | Observation: unavailable";
    return;
  }

  const messages = {
    review_gate_satisfied:
      "Review gate satisfied for the exact current plan version. Separate generation authorization is still required.",
    owner_review_required:
      currentPreflight.reason === "latest_review_is_stale"
        ? "Owner review required: the latest decision belongs to a different plan version."
        : "Owner review required for the current plan version.",
    blocked:
      "Blocked: the latest review or plan safety contract does not satisfy the review gate.",
    unavailable:
      "Preflight unavailable: input or plan validation did not pass."
  };

  const status = String(currentPreflight.status || "unavailable");
  const tone = status === "review_gate_satisfied"
    ? "good"
    : (status === "owner_review_required" ? "warn" : "bad");

  statusElement.className = "notice " + tone;
  statusElement.textContent = messages[status] || messages.unavailable;

  const observedAt = timestamp(currentPreflight.observedAt);
  const fingerprint = typeof currentPreflight.planFingerprint === "string" &&
    /^[a-f0-9]{64}$/.test(currentPreflight.planFingerprint)
    ? currentPreflight.planFingerprint
    : "Not provided";

  provenanceElement.textContent =
    "Source: GET /api/visual-execution-plans/" +
    safe(currentPreflight.taskId) +
    "/preflight | Observed: " + observedAt +
    " | Plan SHA-256: " + fingerprint;

  if (
    currentPreflight.generationAuthorized !== false ||
    currentPreflight.executionInvoked !== false ||
    currentPreflight.queuePublished !== false ||
    currentPreflight.providerInvocation !== false ||
    currentPreflight.separateGenerationAuthorizationRequired !== true
  ) {
    statusElement.className = "notice bad";
    statusElement.textContent =
      "Unsafe or incomplete preflight response. Treat readiness as blocked.";
  }
}

async function loadPreflight(taskId, token) {
  try {
    const response = await fetch(
      "/api/visual-execution-plans/" + taskId + "/preflight",
      {
        method: "GET",
        headers: {
          "Authorization": "Bearer " + token
        },
        cache: "no-store"
      }
    );

    const body = await response.json();

    if (!response.ok || body.success !== true ||
        !body.preflight || typeof body.preflight !== "object") {
      renderPreflight(null, "Preflight could not be loaded (HTTP " +
        response.status + "). Do not infer approval.");
      return;
    }

    renderPreflight(body.preflight);
  } catch {
    renderPreflight(null, "Preflight request failed. Do not infer approval.");
  }
}

async function loadPlan() {
  const token = document.getElementById("token").value.trim();
  const rawId = document.getElementById("taskId").value.trim();

  if (!token) {
    showMessage("Enter the administrator token first.", "bad");
    return;
  }

  if (!/^[1-9][0-9]*$/.test(rawId)) {
    showMessage("The task ID must be a positive whole number.", "bad");
    return;
  }

  const taskId = Number(rawId);

  if (!Number.isSafeInteger(taskId)) {
    showMessage("The task ID is invalid.", "bad");
    return;
  }

  setBusy(true);
  currentTaskId = null;
  currentToken = null;
  currentPlan = null;
  currentPreflight = null;
  renderPreflight(null, "Preflight has not been checked for this plan.");
  document.getElementById("dashboard").classList.add("hidden");
  showMessage("Loading plan and review history...");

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
          ? "The administrator token is invalid."
          : "Could not load the task. HTTP " + taskResponse.status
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
      throw new Error("This ID does not belong to a valid completed visual plan.");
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
        "Could not load review history. HTTP " +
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
      "Review mode: human review only | " +
      "Image generation: disabled | External AI: disabled | " +
      "Payments: disabled | Publishing: disabled";

    renderJobs(plan);
    renderHistory(reviewBody.reviews);

    document.getElementById("dashboard").classList.remove("hidden");
    await loadPreflight(taskId, token);

    showMessage("The plan and its review history were loaded successfully.", "good");

  } catch (error) {
    showMessage(error.message || "Could not load the plan.", "bad");
  } finally {
    setBusy(false);
  }
}

async function submitReview(decision) {
  if (!currentTaskId || !currentToken || !currentPlan) {
    showMessage("Open a valid plan first.", "bad");
    return;
  }

  const note = document.getElementById("note").value.trim();

  if (decision === "rejected" && !note) {
    showMessage("Write a reason or correction request before rejecting the plan.", "bad");
    return;
  }

  const confirmation = decision === "approved"
    ? "Are you sure you want to approve this visual plan?"
    : "Are you sure you want to reject this plan?";

  if (!window.confirm(confirmation)) {
    return;
  }

  setBusy(true);
  showMessage("Recording owner decision...");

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
        "Could not record the decision. HTTP " + response.status +
        (body.error ? " - " + body.error : "")
      );
    }

    document.getElementById("note").value = "";

    showMessage(
      decision === "approved"
        ? "Plan approval recorded. Image generation remains disabled."
        : "Plan rejection and correction note recorded. No images were generated.",
      "good"
    );

    await loadHistoryOnly();

  } catch (error) {
    showMessage(error.message || "Could not record the decision.", "bad");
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
    throw new Error("Could not reload the review history.");
  }

  renderHistory(body.reviews);
  await loadPreflight(currentTaskId, currentToken);
}

listButton.addEventListener("click", loadPlanList);
loadButton.addEventListener("click", loadPlan);

planSelect.addEventListener("change", () => {
  document.getElementById("taskId").value = planSelect.value;

  if (planSelect.value) {
    showMessage("Plan selected. Now press Show visual plan.", "good");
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

  const html = localizeVisualExecutionPlanReviewDashboardHtml(
    renderDashboard()
  );

  return new Response(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer"
    }
  });
}
