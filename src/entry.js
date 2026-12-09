
import originalWorker from "./index.js";
import { handleCharacterPortrait } from "./ai/image-route.js";
import { handleImageProviders } from "./ai/image-provider-route.js";
import { handleImageJobRoutes } from "./ai/image-job-route.js";
import { handleImageJobReadinessRoute } from "./ai/image-job-readiness-route.js";
import { handleImageOutputRoute } from "./ai/image-output-route.js";
import { handleObserverRoute } from "./agents/observer-route.js";
import { handleObserverDashboardPageRoute } from "./agents/observer-dashboard-page.js";
import { handleAgentTaskQueueDashboardPageRoute } from "./agents/agent-task-queue-dashboard-page.js";
import { handleAgentTaskAllocationDashboardPageRoute } from "./agents/agent-task-allocation-dashboard-page.js";
import { handleAgentTaskHistoryDashboardPageRoute } from "./agents/agent-task-history-dashboard-page.js";
import { handleVisualExecutionPlanReviewDashboardPageRoute } from "./agents/visual-execution-plan-review-dashboard-page.js";
import { handleAgentTaskRoute } from "./agents/agent-task-route.js";
import { handleAgentTaskQueueRoute } from "./agents/agent-task-queue-route.js";
import { handleAgentTaskAllocationRoute } from "./agents/agent-task-allocation-route.js";
import { handleAgentTaskRunRoute } from "./agents/agent-task-run-route.js";
import { handleVisualExecutionPlanReviewRoute } from "./agents/visual-execution-plan-review-route.js";
import { handleVisualExecutionPlanListRoute } from "./agents/visual-execution-plan-list-route.js";
import { handleAgentTaskTestPageRoute } from "./agents/agent-task-test-page.js";

function portraitTestPage() {
  return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Portrait API Test</title>
<style>
body{font-family:Arial;background:#111827;color:white;padding:20px}
main{max-width:500px;margin:auto}
input,button{width:100%;padding:14px;margin-top:12px;box-sizing:border-box;border-radius:8px}
input{background:#1f2937;color:white;border:1px solid #374151}
button{background:#2563eb;color:white;border:0;font-size:16px}
#result{white-space:pre-wrap;direction:ltr;text-align:left;line-height:1.7;margin-top:20px;overflow-wrap:anywhere}
</style>
</head>
<body>
<main>
<h2>آزمایش مسیر تولید تصویر</h2>
<p>این تست نباید هیچ تصویر پولی تولید کند.</p>

<label>شناسه کاراکتر</label>
<input id="characterId" type="number" min="1" value="1">

<label>ADMIN_API_TOKEN</label>
<input id="token" type="password" autocomplete="off" placeholder="رمز امنیتی">

<button id="testButton" onclick="runTest()">اجرای تست امن</button>
<div id="result"></div>
</main>
<script>
async function runTest(){
 const id=document.getElementById("characterId").value.trim();
 const token=document.getElementById("token").value;
 const result=document.getElementById("result");
 const button=document.getElementById("testButton");

 if(!id || !/^[1-9][0-9]*$/.test(id)){
  result.textContent="شناسه کاراکتر معتبر وارد کن.";
  return;
 }

 if(!token){
  result.textContent="رمز امنیتی را وارد کن.";
  return;
 }

 button.disabled=true;
 result.textContent="در حال ارسال درخواست امن...";

 try{
  const response=await fetch("/api/characters/"+id+"/portrait",{
   method:"POST",
   headers:{
    "Authorization":"Bearer "+token
   }
  });

  const body=await response.text();

  result.textContent=
   "HTTP Status: "+response.status+
   "\n\nResponse:\n"+body+
   "\n\nExpected: HTTP 503 - Image generation is disabled.";
 }catch(error){
  result.textContent="Connection error: "+error.message;
 }finally{
  button.disabled=false;
 }
}
</script>
</body>
</html>`;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Internal Agent Task Test Page
    const agentTaskTestPageResponse =
      await handleAgentTaskTestPageRoute(request);

    if (agentTaskTestPageResponse) {
      return agentTaskTestPageResponse;
    }

    // Read-only System Observer Dashboard
    const observerDashboardResponse =
      await handleObserverDashboardPageRoute(request);

    if (observerDashboardResponse) {
      return observerDashboardResponse;
    }

    // Read-only Agent Task Queue Dashboard
    const agentTaskQueueDashboardResponse =
      await handleAgentTaskQueueDashboardPageRoute(request);

    if (agentTaskQueueDashboardResponse) {
      return agentTaskQueueDashboardResponse;
    }

    // Read-only Agent Task Allocation Dashboard
    const agentTaskAllocationDashboardResponse =
      await handleAgentTaskAllocationDashboardPageRoute(request);

    if (agentTaskAllocationDashboardResponse) {
      return agentTaskAllocationDashboardResponse;
    }

    // Read-only Agent Task History Dashboard
    const agentTaskHistoryDashboardResponse =
      await handleAgentTaskHistoryDashboardPageRoute(request);

    if (agentTaskHistoryDashboardResponse) {
      return agentTaskHistoryDashboardResponse;
    }

    // Owner Visual Execution Plan Review Dashboard
    const visualReviewDashboardResponse =
      await handleVisualExecutionPlanReviewDashboardPageRoute(request);

    if (visualReviewDashboardResponse) {
      return visualReviewDashboardResponse;
    }

    // Secure, read-only System Observer endpoint
    const observerResponse = await handleObserverRoute(
      request,
      env
    );

    if (observerResponse) {
      return observerResponse;
    }

    // Secure, read-only Visual Execution Plan List API
    const visualPlanListResponse =
      await handleVisualExecutionPlanListRoute(
        request,
        env
      );

    if (visualPlanListResponse) {
      return visualPlanListResponse;
    }

    // Secure Visual Execution Plan Owner Review API
    const visualReviewResponse =
      await handleVisualExecutionPlanReviewRoute(
        request,
        env
      );

    if (visualReviewResponse) {
      return visualReviewResponse;
    }

    // Secure, read-only Agent Task Allocation Plan API
    const agentTaskAllocationResponse =
      await handleAgentTaskAllocationRoute(request, env);

    if (agentTaskAllocationResponse) {
      return agentTaskAllocationResponse;
    }

    // Secure, read-only prioritized Agent Task Queue API
    const agentTaskQueueResponse =
      await handleAgentTaskQueueRoute(request, env);

    if (agentTaskQueueResponse) {
      return agentTaskQueueResponse;
    }

    // Secure Agent Task API
    const agentTaskResponse = await handleAgentTaskRoute(
      request,
      env
    );

    if (agentTaskResponse) {
      return agentTaskResponse;
    }

    // Secure Agent Task Execution API
    const agentTaskRunResponse = await handleAgentTaskRunRoute(
      request,
      env
    );

    if (agentTaskRunResponse) {
      return agentTaskRunResponse;
    }

    if (url.pathname === "/portrait-test" && request.method === "GET") {
      return new Response(portraitTestPage(), {
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/api/image-providers") {
      return handleImageProviders(request);
    }

    // Secure image job readiness inspection
    const readinessResponse = await handleImageJobReadinessRoute(
      request,
      env
    );

    if (readinessResponse) {
      return readinessResponse;
    }

    // Secure image output retrieval
    const imageOutputResponse = await handleImageOutputRoute(
      request,
      env
    );

    if (imageOutputResponse) {
      return imageOutputResponse;
    }

    // Image job management routes
    const imageJobResponse = await handleImageJobRoutes(request, env);

    if (imageJobResponse) {
      return imageJobResponse;
    }

    const portraitMatch = url.pathname.match(
      /^\/api\/characters\/(\d+)\/portrait$/
    );

    if (portraitMatch) {
      return handleCharacterPortrait(
        request,
        env,
        portraitMatch[1]
      );
    }

    return originalWorker.fetch(request, env, ctx);
  }
};
