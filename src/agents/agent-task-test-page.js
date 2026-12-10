
import { localizeAgentTaskTestPageHtml } from "../i18n/agent-task-test-page.js";

export async function handleAgentTaskTestPageRoute(request) {
  const url = new URL(request.url);

  if (url.pathname !== "/agent-test") {
    return null;
  }

  if (request.method !== "GET") {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET" }
    });
  }

  const html = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Safe AI Agent Task Test</title>
<style>
*{box-sizing:border-box}
body{font-family:Arial,sans-serif;background:#111827;color:#f9fafb;padding:18px;line-height:1.8}
main{max-width:620px;margin:20px auto;background:#1f2937;padding:22px;border-radius:14px}
h2{margin-top:0}
p{color:#d1d5db}
label{display:block;margin-top:18px}
input,button,select{width:100%;padding:14px;margin-top:8px;border-radius:8px;font-size:15px}
input,select{background:#111827;color:white;border:1px solid #4b5563}
button{background:#2563eb;color:white;border:0;font-weight:bold;cursor:pointer}
button:disabled{opacity:.5;cursor:not-allowed}
#result{white-space:pre-wrap;direction:ltr;text-align:left;overflow-wrap:anywhere;background:#111827;padding:14px;border-radius:8px;margin-top:20px;font-size:13px}
.note{font-size:13px;color:#9ca3af}
.language-control{margin-bottom:22px}
.language-control label{margin-top:0}
html[dir="rtl"] body{text-align:right}
html[dir="rtl"] #result{direction:ltr;text-align:left}
</style>
</head>
<body>
<main>
<h2 data-i18n="title">Safe AI Agent Task Test</h2>

<p data-i18n="description">This test creates and runs a sample task for Ragnar.</p>

<p class="note" data-i18n="safety">This test uses the internal deterministic text generator. No paid services, image generation, or content publishing are activated.</p>

<label for="token" data-i18n="tokenLabel">New ADMIN_API_TOKEN security token</label>
<input
  id="token"
  type="password"
  autocomplete="off"
  data-i18n-placeholder="tokenPlaceholder"
  placeholder="Enter the token here only"
>

<button id="testButton" type="button" onclick="runTest()" data-i18n="run">
Create and run Ragnar test
</button>

<div id="result" data-i18n="ready">Ready to run the test.</div>
</main>

<script>
async function runTest(){
  const tokenInput = document.getElementById("token");
  const button = document.getElementById("testButton");
  const result = document.getElementById("result");
  const token = tokenInput.value.trim();

  const translate = (key, values = {}) => {
    if (typeof window.agentTestT === "function") {
      return window.agentTestT(key, values);
    }

    let value = key;
    for (const [name, replacement] of Object.entries(values)) {
      value = value.replaceAll("{" + name + "}", String(replacement));
    }
    return value;
  };

  if(!token){
    result.textContent = translate("missingToken");
    return;
  }

  button.disabled = true;

  async function requestJson(path, options){
    const response = await fetch(path, {
      ...options,
      headers: {
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json",
        ...(options && options.headers ? options.headers : {})
      },
      cache: "no-store"
    });

    const raw = await response.text();
    let data;

    try {
      data = JSON.parse(raw);
    } catch {
      data = { rawResponse: raw };
    }

    if(!response.ok){
      throw new Error(
        translate("httpError", {
          status: response.status,
          body: JSON.stringify(data, null, 2)
        })
      );
    }

    return data;
  }

  try {
    result.textContent = translate("stageOne");

    const created = await requestJson("/api/agent-tasks", {
      method: "POST",
      body: JSON.stringify({
        agentId: "scriptwriter",
        taskType: "episode_outline_draft",
        projectId: 1,
        characterId: 1,
        priority: 5,
        inputData: {
          title: "Ragnar: The First Awakening",
          topic: "The beginning of Ragnar's journey in an original fantasy and science-fiction universe, where an ancient signal awakens a forgotten power.",
          genre: "Fantasy Science Fiction",
          audience: "Global audience",
          language: "English",
          durationMinutes: 15
        }
      })
    });

    const task = created.task || created;
    const taskId = task.id || created.taskId;

    if(!taskId){
      throw new Error(
        translate("created", {
          id: JSON.stringify(created, null, 2)
        })
      );
    }

    result.textContent = translate("stageTwo", {
      id: taskId
    });

    const executed = await requestJson(
      "/api/agent-tasks/" + encodeURIComponent(taskId) + "/run",
      {
        method: "POST",
        body: JSON.stringify({
          agentId: "scriptwriter"
        })
      }
    );

    result.textContent = translate("success", {
      id: taskId,
      created: JSON.stringify(created, null, 2),
      executed: JSON.stringify(executed, null, 2)
    });

  } catch(error) {
    result.textContent = translate("failure", {
      error: error.message
    });
  } finally {
    tokenInput.value = "";
    button.disabled = false;
  }
}
</script>
</body>
</html>`;

  const localizedHtml = localizeAgentTaskTestPageHtml(html);

  return new Response(localizedHtml, {
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
