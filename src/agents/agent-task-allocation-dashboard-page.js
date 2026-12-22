
import {
  localizeAgentTaskAllocationDashboardHtml
} from "../i18n/agent-task-allocation-dashboard-page.js";

function renderDashboard() {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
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
<h1>Agent Task Allocation</h1>
<p>
Review the system's suggested task assignments based on agent roles,
availability and registered permissions.
</p>

<section class="panel">
<h2>Secure administrator access</h2>
<label for="token">Administrator token (ADMIN_API_TOKEN)</label>
<input id="token" type="password" autocomplete="off"
placeholder="Enter administrator token">
<button id="refresh" type="button">Load allocation plan</button>
<p class="muted">
The token is not stored in the browser and is used only for this request.
</p>
<div id="message" aria-live="polite"></div>
</section>

<section id="dashboard" class="hidden">
<div class="grid">
<div class="metric">Total tasks reviewed<strong id="total">—</strong></div>
<div class="metric">Ready for review<strong id="ready">—</strong></div>
<div class="metric">Blocked or unauthorized<strong id="blocked">—</strong></div>
<div class="metric">Requires owner approval<strong id="approval">—</strong></div>
<div class="metric">Supported rules<strong id="rulesCount">—</strong></div>
<div class="metric">Report generated<strong id="generated">—</strong></div>
</div>

<section class="panel">
<h2>Allocation readiness report</h2>
<p class="muted">
Agent availability, required permissions and owner approval requirements
are checked again. Readiness does not mean automatic assignment.
</p>
<div class="grid">
<div class="metric">Tasks evaluated<strong id="readinessTotal">—</strong></div>
<div class="metric">Ready for manual review<strong id="readinessReady">—</strong></div>
<div class="metric">Requires owner approval<strong id="readinessApproval">—</strong></div>
<div class="metric">Blocked<strong id="readinessBlocked">—</strong></div>
</div>
<div id="readinessDecisions"></div>
</section>

<section class="panel">
<h2>Safety status and restrictions</h2>
<div id="safety" class="notice"></div>
</section>

<section class="panel">
<h2>Task allocation decisions</h2>
<p class="muted">
These are allocation policy recommendations. They do not change
task ownership or the queue.
</p>
<div id="decisions"></div>
</section>

<section class="panel">
<h2>Supported allocation rules</h2>
<p class="muted">
This list shows only task types that currently have a defined system rule.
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

function decisionLabel(value) {
  const labels = {
    ready: "Ready; agent verified",
    assignment_recommended: "Assignment recommended",
    approval_required: "Owner approval required",
    blocked: "Blocked",
    reassignment_required: "Reassignment review required",
    unsupported: "Unsupported task type"
  };

  return labels[value] || value || "Unknown";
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
      "Ready for manual assignment review",
    owner_approval_required:
      "Owner approval required",
    blocked:
      "Blocked"
  };

  return labels[value] || "Unknown status";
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
      "Agent availability and permissions have been rechecked.",
    owner_approval_required:
      "Owner approval is required before any assignment.",
    unsupported_task_type:
      "No allocation rule is defined for this task type.",
    allocation_policy_mismatch:
      "Task information does not match the allocation policy.",
    agent_unavailable:
      "The selected agent is inactive or unavailable.",
    permission_not_granted:
      "The required agent permission has not been granted.",
    assigned_agent_mismatch:
      "The current assignee differs from the recommended agent.",
    allocation_not_eligible:
      "The task does not meet the requirements for assignment review."
  };

  return labels[value] || value || "No reason recorded.";
}

function reasonLabel(value) {
  const labels = {
    agent_and_permission_verified:
      "The agent and required permission have been verified.",
    eligible_agent_identified:
      "An eligible agent has been identified.",
    owner_approval_and_budget_gate_required:
      "Owner approval and budget checks are required.",
    agent_unavailable:
      "The selected agent is inactive or unavailable.",
    permission_not_granted:
      "The required agent permission has not been granted.",
    assigned_agent_mismatch:
      "The current assignee differs from the recommended agent.",
    unsupported_task_type:
      "No allocation rule is defined for this task type."
  };

  return labels[value] || value || "No reason recorded.";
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
      '<div class="empty">There are no tasks to evaluate for readiness.</div>';
    return;
  }

  element.innerHTML = decisions.map(item => {
    const approvalNotice = item.requiresOwnerApproval
      ? '<span class="pill warn">Owner approval required</span>'
      : "";

    const manualNotice = item.readyForAssignment === true
      ? '<span class="pill good">Ready for manual review only</span>'
      : "";

    return '<article class="task">' +
      '<div class="task-head">' +
        '<div class="task-title">Task #' +
          safe(number(item.taskId)) + '</div>' +
        '<span class="pill ' + readinessClass(item.readiness) + '">' +
          safe(readinessLabel(item.readiness)) +
        '</span>' +
      '</div>' +
      '<div style="margin-top:10px">' +
        approvalNotice + " " + manualNotice +
      '</div>' +
      '<div class="task-grid">' +
        '<div class="field"><span>Task type</span><strong>' +
          safe(item.taskType) + '</strong></div>' +
        '<div class="field"><span>Recommended agent</span><strong>' +
          safe(item.recommendedAgentId || "No agent") + '</strong></div>' +
        '<div class="field"><span>Required permission</span><strong>' +
          safe(item.requiredPermission || "—") + '</strong></div>' +
        '<div class="field"><span>Assignment readiness</span><strong>' +
          (item.readyForAssignment === true ? "Yes; manual review" : "No") +
        '</strong></div>' +
        '<div class="field"><span>Evaluation reason</span><strong>' +
          safe(readinessReasonLabel(item.reason)) + '</strong></div>' +
      '</div>' +
    '</article>';
  }).join("");
}

function renderDecisions(decisions) {
  const element = document.getElementById("decisions");

  if (!Array.isArray(decisions) || decisions.length === 0) {
    element.innerHTML =
      '<div class="empty">There are currently no queued tasks to review.</div>';
    return;
  }

  element.innerHTML = decisions.map((item, index) => {
    const approval = item.requiresOwnerApproval
      ? '<span class="pill warn">Owner approval required</span>'
      : "";

    const risk = item.risk
      ? '<div class="field"><span>Risk level</span><strong>' +
        safe(item.risk) + '</strong></div>'
      : "";

    return '<article class="task">' +
      '<div class="task-head">' +
        '<div class="task-title">Task #' +
          safe(number(item.taskId)) + '</div>' +
        '<span class="pill ' + decisionClass(item.decision) + '">' +
          safe(decisionLabel(item.decision)) +
        '</span>' +
      '</div>' +
      '<div style="margin-top:10px">' + approval + '</div>' +
      '<div class="task-grid">' +
        '<div class="field"><span>Position</span><strong>' +
          safe(number(index + 1)) + '</strong></div>' +
        '<div class="field"><span>Task type</span><strong>' +
          safe(item.taskType) + '</strong></div>' +
        '<div class="field"><span>Recommended agent</span><strong>' +
          safe(item.recommendedAgentId || "No agent") + '</strong></div>' +
        '<div class="field"><span>Current agent</span><strong>' +
          safe(item.assignedAgentId || "Not assigned") + '</strong></div>' +
        '<div class="field"><span>Required permission</span><strong>' +
          safe(item.requiredPermission || "—") + '</strong></div>' +
        '<div class="field"><span>Priority</span><strong>' +
          safe(number(item.priority)) + '</strong></div>' +
        '<div class="field"><span>Decision status</span><strong>' +
          safe(item.decision) + '</strong></div>' +
        '<div class="field"><span>Decision reason</span><strong>' +
          safe(reasonLabel(item.reason)) + '</strong></div>' +
        '<div class="field"><span>Attempts</span><strong>' +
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
      '<div class="empty">No allocation rules have been recorded.</div>';
    return;
  }

  element.innerHTML = rules.map(rule =>
    '<div class="rule">' +
      '<strong>' + safe(rule.taskType) + '</strong>' +
      '<div class="muted">Agent: ' +
        safe(rule.agentId) + '</div>' +
      '<div class="muted">Permission: ' +
        safe(rule.permission) + '</div>' +
      '<div class="muted">Owner approval required: ' +
        (rule.requiresOwnerApproval ? "Yes" : "No") +
      '</div>' +
      '<div class="muted">Risk: ' +
        safe(rule.risk || "standard") + '</div>' +
    '</div>'
  ).join("");
}

function renderSafety(safety, policy, readinessSafety) {
  const element = document.getElementById("safety");

  const checks = [
    ["Read-only", safety.readOnly === true],
    ["Automatic assignment disabled", safety.automaticAssignment === false],
    ["Automatic execution disabled", safety.automaticExecution === false],
    ["Automatic priority changes disabled", safety.automaticPriorityChanges === false],
    ["Paid AI disabled", safety.paidAiEnabled === false],
    ["External AI calls disabled", safety.externalAiCallsEnabled === false],
    ["Owner approval required for restricted tasks", safety.ownerApprovalRequiredForRestrictedTasks === true],
    ["Automatic execution disabled by policy", policy?.automaticExecution === false],
    ["Readiness evaluation is read-only", readinessSafety?.readOnly === true],
    ["Automatic assignment disabled in readiness checks", readinessSafety?.automaticAssignment === false],
    ["Automatic execution disabled in readiness checks", readinessSafety?.automaticExecution === false],
    ["Paid AI disabled in readiness checks", readinessSafety?.paidAiEnabled === false],
    ["External AI calls disabled in readiness checks", readinessSafety?.externalAiCallsEnabled === false]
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
    message.textContent = "Enter the administrator token first.";
    message.className = "bad";
    return;
  }

  button.disabled = true;
  message.textContent = "Loading the secure allocation plan...";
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
          ? "The administrator token is invalid."
          : "Failed to load the allocation plan. HTTP " +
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
      throw new Error("The allocation readiness report is missing from the server response.");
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
      "The plan and readiness report were loaded. No task was assigned or executed.";

    message.className = "good";

  } catch (error) {
    message.textContent = error.message || "Unknown error";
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

  return new Response(
    localizeAgentTaskAllocationDashboardHtml(renderDashboard()),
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
