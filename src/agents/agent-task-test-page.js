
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
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Agent Task Test</title>
<style>
*{box-sizing:border-box}
body{font-family:Arial,sans-serif;background:#111827;color:#f9fafb;padding:18px;line-height:1.8}
main{max-width:620px;margin:20px auto;background:#1f2937;padding:22px;border-radius:14px}
h2{margin-top:0}
p{color:#d1d5db}
label{display:block;margin-top:18px}
input,button{width:100%;padding:14px;margin-top:8px;border-radius:8px;font-size:15px}
input{background:#111827;color:white;border:1px solid #4b5563}
button{background:#2563eb;color:white;border:0;font-weight:bold}
button:disabled{opacity:.5}
#result{white-space:pre-wrap;direction:ltr;text-align:left;overflow-wrap:anywhere;background:#111827;padding:14px;border-radius:8px;margin-top:20px;font-size:13px}
.note{font-size:13px;color:#9ca3af}
</style>
</head>
<body>
<main>
<h2>آزمایش امن مأموریت‌های هوش مصنوعی</h2>
<p>این تست یک وظیفهٔ آزمایشی برای Ragnar ایجاد و اجرا می‌کند.</p>
<p class="note">این آزمایش از تولیدکنندهٔ متن داخلی و قطعی استفاده می‌کند؛ هیچ سرویس پولی، تولید تصویر یا انتشار محتوا فعال نمی‌شود.</p>

<label for="token">توکن امنیتی جدید ADMIN_API_TOKEN</label>
<input id="token" type="password" autocomplete="off" placeholder="توکن را فقط همین‌جا وارد کن">

<button id="testButton" type="button" onclick="runTest()">ایجاد و اجرای تست Ragnar</button>

<div id="result">آمادهٔ اجرای تست.</div>
</main>

<script>
async function runTest(){
  const tokenInput = document.getElementById("token");
  const button = document.getElementById("testButton");
  const result = document.getElementById("result");
  const token = tokenInput.value.trim();

  if(!token){
    result.textContent = "ابتدا توکن امنیتی را وارد کن.";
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
        "HTTP " + response.status + "\\n" +
        JSON.stringify(data, null, 2)
      );
    }

    return data;
  }

  try {
    result.textContent = "مرحله ۱ از ۲: ایجاد وظیفه برای Ragnar...";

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
        "وظیفه ایجاد شد اما شناسه آن در پاسخ پیدا نشد:\\n" +
        JSON.stringify(created, null, 2)
      );
    }

    result.textContent =
      "وظیفه ایجاد شد. شناسه: " + taskId +
      "\\n\\nمرحله ۲ از ۲: اجرای وظیفه با Scriptwriter...";

    const executed = await requestJson(
      "/api/agent-tasks/" + encodeURIComponent(taskId) + "/run",
      {
        method: "POST",
        body: JSON.stringify({
          agentId: "scriptwriter"
        })
      }
    );

    result.textContent =
      "تست با موفقیت پاسخ داد.\\n\\n" +
      "شناسه وظیفه: " + taskId +
      "\\n\\nپاسخ ایجاد وظیفه:\\n" +
      JSON.stringify(created, null, 2) +
      "\\n\\nپاسخ اجرای وظیفه:\\n" +
      JSON.stringify(executed, null, 2);

  } catch(error) {
    result.textContent =
      "تست کامل نشد.\\n\\n" + error.message;
  } finally {
    tokenInput.value = "";
    button.disabled = false;
  }
}
</script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
