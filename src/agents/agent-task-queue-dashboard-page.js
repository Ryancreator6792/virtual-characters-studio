
import {
  localizeAgentTaskQueueDashboardHtml
} from "../i18n/agent-task-queue-dashboard-page.js";

function renderDashboard() {
  return localizeAgentTaskQueueDashboardHtml(`<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Agent Task Queue | Virtual Characters Studio</title>
<style>
*{box-sizing:border-box}
body{
  margin:0;
  padding:20px;
  background:#0b1020;
  color:#edf2ff;
  font-family:Arial,sans-serif
}
main{max-width:1100px;margin:auto}
h1{font-size:25px;margin-bottom:8px}
h2{font-size:19px}
p{color:#aab6d3;line-height:1.8}
.panel{
  background:#151e33;
  border:1px solid #293653;
  border-radius:14px;
  padding:18px;
  margin:16px 0
}
input,button{
  width:100%;
  padding:14px;
  border-radius:9px;
  font-size:15px
}
input{
  background:#0b1020;
  color:white;
  border:1px solid #344362;
  margin:10px 0
}
button{
  background:#4778ed;
  color:white;
  border:0;
  font-weight:bold;
  cursor:pointer
}
button:disabled{opacity:.5;cursor:wait}
.grid{
  display:grid;
  grid-template-columns:repeat(auto-fit,minmax(150px,1fr));
  gap:12px
}
.metric{
  background:#10182b;
  border:1px solid #293653;
  border-radius:12px;
  padding:15px
}
.metric strong{
  display:block;
  font-size:23px;
  margin-top:9px
}
.muted{color:#9eaccb;font-size:13px}
.good{color:#48d597}
.warn{color:#f4bd59}
.bad{color:#ff737d}
.task{
  background:#10182b;
  border:1px solid #293653;
  border-radius:12px;
  padding:16px;
  margin:12px 0
}
.task-head{
  display:flex;
  justify-content:space-between;
  align-items:center;
  gap:10px;
  flex-wrap:wrap
}
.task-title{font-size:17px;font-weight:bold}
.priority{
  background:#273d67;
  color:#b9d1ff;
  border-radius:20px;
  padding:6px 12px;
  font-size:13px
}
.task-grid{
  display:grid;
  grid-template-columns:repeat(auto-fit,minmax(145px,1fr));
  gap:9px;
  margin-top:14px
}
.field{
  background:#151e33;
  padding:11px;
  border-radius:8px;
  overflow-wrap:anywhere
}
.field span{
  display:block;
  color:#9eaccb;
  font-size:12px;
  margin-bottom:7px
}
.field strong{font-size:14px}
#message{margin-top:12px;overflow-wrap:anywhere}
#tasks{margin-top:14px}
.empty{
  text-align:center;
  padding:25px;
  color:#9eaccb
}
</style>
</head>
<body>
<main>
<h1>Agent Task Queue Management</h1>
<p>
View tasks waiting for execution according to system priority.
This page is read-only and does not execute or modify any task.
</p>

<section class="panel">
<h2>Secure Administrator Access</h2>
<label for="token">Administrator token (ADMIN_API_TOKEN)</label>
<input
  id="token"
  type="password"
  autocomplete="off"
  placeholder="Enter your security token"
>
<button id="refresh" type="button">
Load Task Queue
</button>
<p class="muted">
The token is not stored in the browser and is used only for the current request.
</p>
<div id="message" aria-live="polite"></div>
</section>

<section id="dashboard" class="hidden">
<div class="grid">
  <div class="metric">
    Displayed tasks
    <strong id="total">—</strong>
  </div>
  <div class="metric">
    Fetch limit
    <strong id="limit">—</strong>
  </div>
  <div class="metric">
    Highest priority
    <strong id="highest">—</strong>
  </div>
  <div class="metric">
    Report generated
    <strong id="generated">—</strong>
  </div>
</div>

<section class="panel">
<h2>Prioritized Task List</h2>
<p class="muted">
Order: highest priority, oldest creation time, then smallest identifier.
</p>
<div id="tasks"></div>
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

  if (!Number.isFinite(result)) {
    return "—";
  }

  return result.toLocaleString();
}

function timestamp(value) {
  if (!value) return "Not recorded";

  const raw = String(value);
  const normalized = raw.includes("T")
    ? raw
    : raw.replace(" ", "T") + "Z";

  const date = new Date(normalized);

  if (Number.isNaN(date.getTime())) {
    return safe(value);
  }

  return safe(date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }));
}

function renderTasks(tasks) {
  const element = document.getElementById("tasks");

  if (!Array.isArray(tasks) || tasks.length === 0) {
    element.innerHTML =
      '<div class="empty">There are currently no tasks waiting for execution.</div>';
    return;
  }

  element.innerHTML = tasks.map((task, index) => {
    return '<article class="task">' +

      '<div class="task-head">' +
        '<div class="task-title">' +
          'Task ' + safe(number(task.taskId)) +
        '</div>' +
        '<span class="priority">' +
          'Priority ' + safe(number(task.priority)) +
        '</span>' +
      '</div>' +

      '<div class="task-grid">' +

        '<div class="field">' +
          '<span>Queue position</span>' +
          '<strong>' + safe(number(index + 1)) + '</strong>' +
        '</div>' +

        '<div class="field">' +
          '<span>Assigned agent</span>' +
          '<strong>' + safe(task.agentId) + '</strong>' +
        '</div>' +

        '<div class="field">' +
          '<span>Task type</span>' +
          '<strong>' + safe(task.taskType) + '</strong>' +
        '</div>' +

        '<div class="field">' +
          '<span>Status</span>' +
          '<strong class="warn">' + safe(task.status) + '</strong>' +
        '</div>' +

        '<div class="field">' +
          '<span>Attempts</span>' +
          '<strong>' + safe(number(task.attempts)) + '</strong>' +
        '</div>' +

        '<div class="field">' +
          '<span>Created at</span>' +
          '<strong>' + timestamp(task.createdAt) + '</strong>' +
        '</div>' +

      '</div>' +
    '</article>';
  }).join("");
}

async function loadQueue() {
  const token = tokenInput.value.trim();

  if (!token) {
    message.textContent = "Enter the administrator token first.";
    message.className = "bad";
    return;
  }

  button.disabled = true;
  message.textContent = "Loading secure task queue...";
  message.className = "muted";

  document.getElementById("dashboard").classList.add("hidden");

  try {
    const response = await fetch(
      "/api/agent-tasks/queue?limit=20",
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
          : "Could not load the task queue. HTTP " +
            response.status
      );
    }

    const queue = body.queue || {};
    const tasks = Array.isArray(queue.tasks)
      ? queue.tasks
      : [];

    document.getElementById("total").textContent =
      number(queue.returnedTasks);

    document.getElementById("limit").textContent =
      number(queue.limit);

    document.getElementById("highest").textContent =
      tasks.length > 0
        ? number(tasks[0].priority)
        : "—";

    document.getElementById("generated").textContent =
      timestamp(queue.generatedAt);

    renderTasks(tasks);

    document.getElementById("dashboard").classList.remove("hidden");

    message.textContent =
      "Task queue loaded successfully. No task was executed or modified.";

    message.className = "good";

  } catch (error) {
    message.textContent =
      error.message || "Unknown error";

    message.className = "bad";

  } finally {
    button.disabled = false;
  }
}

button.addEventListener("click", loadQueue);
</script>
</body>
</html>`);
}

export async function handleAgentTaskQueueDashboardPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/agent-task-queue") {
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
