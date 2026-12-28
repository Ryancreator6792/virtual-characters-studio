
import originalWorker from "./index.js";
import { handlePublicHomePageRoute } from "./public/public-home-page.js";
import { handleCharacterPortrait } from "./ai/image-route.js";
import { handleImageProviders } from "./ai/image-provider-route.js";
import { handleImageJobRoutes } from "./ai/image-job-route.js";
import { handleImageJobReadinessRoute } from "./ai/image-job-readiness-route.js";
import { handleImageJobReadinessTestPageRoute } from "./ai/image-job-readiness-test-page.js";
import { handleImageOutputRoute } from "./ai/image-output-route.js";
import { handleR2StorageDiagnosticRoute } from "./ai/r2-storage-diagnostic-route.js";
import { handleBudgetReservationAuditRoute } from "./ai/budget-reservation-audit-route.js";
import { handleObserverRoute } from "./agents/observer-route.js";
import { handleObserverDashboardPageRoute } from "./agents/observer-dashboard-page.js";
import { handleOwnerOperationsDashboardPageRoute } from "./agents/owner-operations-dashboard-page.js";
import { handleOwnerOperationsDashboardRoute } from "./agents/owner-operations-dashboard-route.js";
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
import { serializeBrowserI18nData } from "./i18n/browser.js";
import { localizePortraitTestPageHtml } from "./i18n/portrait-test-page.js";
import { handleOwnerCompanionSessionRoute } from "./companion/owner-companion-session-route.js";
import { handleOwnerCompanionChatRoute } from "./companion/owner-companion-chat-route.js";
import { handleOwnerManualResumeAuthorizationRoute, handleOwnerManualResumeAuthorizationConsumptionRoute } from "./companion/owner-companion-manual-resume-authorization-route.js";
import { handleOwnerManualResumeAuthorizationInspectionRoute } from "./companion/owner-manual-resume-authorization-inspection-route.js";
import { handleOwnerManualResumeHistoryPageRoute } from "./companion/owner-manual-resume-history-page.js";
import { handleOwnerManualResumePreflightPageRoute } from "./companion/owner-manual-resume-preflight-page.js";
import { handleOwnerRecoveryWorkspacePageRoute } from "./companion/owner-recovery-workspace-page.js";
import { handleOwnerManualResumeCommitRoute } from "./companion/owner-manual-resume-commit-route.js";
import { handleOwnerCompanionOverviewRoute } from "./companion/owner-companion-overview-route.js";
import { handleOwnerRecoveryInspectionRoute } from "./companion/owner-recovery-inspection-route.js";
import { handleOwnerManualResumePreflightRoute } from "./companion/owner-manual-resume-preflight-route.js";
import { handleOwnerCompanionPermissionsRoute } from "./companion/owner-companion-permissions-route.js";
import { handleOwnerCompanionProjectMetadataRoute } from "./companion/owner-companion-project-metadata-route.js";
import { handleOwnerCompanionCharacterProfileRoute } from "./companion/owner-companion-character-profile-route.js";
import { handleOwnerCompanionContentDraftRoute } from "./companion/owner-companion-content-draft-route.js";
import { handleOwnerCompanionContentDraftsPageRoute } from "./companion/owner-companion-content-drafts-page.js";
import { handleOwnerCompanionAuditRoute } from "./companion/owner-companion-audit-route.js";
import { handleOwnerCompanionAuditHistoryPageRoute } from "./companion/owner-companion-audit-history-page.js";
import { handleOwnerReconciliationPreflightRoute } from "./companion/owner-reconciliation-preflight-route.js";
import { handleOwnerReconciliationCommitRoute } from "./companion/owner-reconciliation-commit-route.js";

function portraitTestPage() {
  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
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
<h2>Image Generation Route Test</h2>
<p>This test must not generate any paid images.</p>
<label>Character ID</label>
<input id="characterId" type="number" min="1" value="1">
<label>ADMIN_API_TOKEN</label>
<input id="token" type="password" autocomplete="off" placeholder="Enter security token">
<button id="testButton" onclick="runTest()">Run Safe Test</button>
<div id="result"></div>
</main>
<script>
async function runTest(){
 const id=document.getElementById("characterId").value.trim();
 const token=document.getElementById("token").value;
 const result=document.getElementById("result");
 const button=document.getElementById("testButton");
 if(!id || !/^[1-9][0-9]*$/.test(id)){
  result.textContent=window.portraitTestT("invalidId");
  return;
 }
 if(!token){
  result.textContent=window.portraitTestT("missingToken");
  return;
 }
 button.disabled=true;
 result.textContent=window.portraitTestT("sending");
 try{
  const response=await fetch("/api/characters/"+id+"/portrait",{
   method:"POST",
   headers:{"Authorization":"Bearer "+token}
  });
  const body=await response.text();
  result.textContent=
   "HTTP Status: "+response.status+
   "\\n\\nResponse:\\n"+body+
   "\\n\\n"+window.portraitTestT("expected");
 }catch(error){
  result.textContent=window.portraitTestT("connectionError", {
   message:error.message
  });
 }finally{
  button.disabled=false;
  document.getElementById("token").value="";
 }
}
</script>
</body>
</html>`;
}

function localizationScript() {
  return `
<script>
(function(){
  const data = ${serializeBrowserI18nData()};
  const storageKey = "vcs_locale";

  function getSavedLocale(){
    try{
      const saved = localStorage.getItem(storageKey);
      return data.languages.some(item => item.code === saved)
        ? saved
        : data.defaultLocale;
    }catch(error){
      return data.defaultLocale;
    }
  }

  function getMessage(locale, path){
    const parts = path.split(".");
    let value = data.messages[locale];

    for(const part of parts){
      if(!value || typeof value !== "object") return path;
      value = value[part];
    }

    return typeof value === "string" ? value : path;
  }

  function setText(element, locale, key){
    if(element){
      element.textContent = getMessage(locale, key);
    }
  }

  function createContentLanguageSuggestions(){
    const languageInput = document.getElementById("language");

    if(!languageInput || languageInput.tagName !== "INPUT"){
      return;
    }

    const suggestions = [
      "English",
      "Spanish",
      "Portuguese (Brazil)",
      "German",
      "French",
      "Russian",
      "Persian",
      "Arabic",
      "Turkish",
      "Chinese (Simplified)"
    ];

    const datalist = document.createElement("datalist");
    datalist.id = "contentLanguageOptions";

    suggestions.forEach(language => {
      const option = document.createElement("option");
      option.value = language;
      datalist.appendChild(option);
    });

    document.body.appendChild(datalist);
    languageInput.setAttribute("list", datalist.id);
    languageInput.setAttribute(
      "aria-label",
      "Content generation language"
    );
  }

  function applyLanguage(locale){
    const language = data.languages.find(item => item.code === locale)
      || data.languages[0];

    document.documentElement.lang = language.code;
    document.documentElement.dir = language.direction;

    setText(document.querySelector("main > h1"), language.code, "app.name");
    setText(document.querySelector("main > .sub"), language.code, "app.tagline");

    const headings = document.querySelectorAll(".panel h3");
    const headingKeys = [
      "account.securityToken",
      "characters.create",
      "characters.title"
    ];

    headings.forEach((element, index) => {
      if(headingKeys[index]){
        setText(element, language.code, headingKeys[index]);
      }
    });

    const labels = document.querySelectorAll(".panel label");
    const labelKeys = [
      "account.securityToken",
      "characters.name",
      "characters.type",
      "characters.description",
      "characters.personality",
      "characters.backstory",
      "characters.appearance",
      "characters.voice",
      "characters.contentLanguage",
      "characters.targetAudience",
      "common.status"
    ];

    labels.forEach((element, index) => {
      if(labelKeys[index]){
        setText(element, language.code, labelKeys[index]);
      }
    });

    const buttons = document.querySelectorAll(".panel button");
    setText(buttons[0], language.code, "characters.create");
    setText(buttons[1], language.code, "common.refresh");

    const tokenInput = document.getElementById("token");
    if(tokenInput){
      tokenInput.placeholder = getMessage(
        language.code,
        "account.tokenRequired"
      );
    }

    const statusOptions = document.querySelectorAll("#status option");
    const statusLabels = {
      draft: {
        en: "Draft", es: "Borrador", "pt-BR": "Rascunho",
        de: "Entwurf", fr: "Brouillon", ru: "Черновик",
        fa: "پیش‌نویس", ar: "مسودة", tr: "Taslak", "zh-CN": "草稿"
      },
      active: {
        en: "Active", es: "Activo", "pt-BR": "Ativo",
        de: "Aktiv", fr: "Actif", ru: "Активен",
        fa: "فعال", ar: "نشط", tr: "Aktif", "zh-CN": "启用"
      },
      paused: {
        en: "Paused", es: "Pausado", "pt-BR": "Pausado",
        de: "Pausiert", fr: "En pause", ru: "Приостановлен",
        fa: "متوقف", ar: "متوقف", tr: "Duraklatıldı", "zh-CN": "已暂停"
      }
    };

    statusOptions.forEach(option => {
      const translations = statusLabels[option.value];
      if(translations){
        option.textContent = translations[language.code] || translations.en;
      }
    });

    const selectorLabel = document.getElementById("languageLabel");
    if(selectorLabel){
      selectorLabel.textContent = getMessage(language.code, "common.language");
    }

    const selector = document.getElementById("languageSelector");
    if(selector){
      selector.value = language.code;
    }

    const result = document.getElementById("result");
    if(result && result.dataset.messageKey){
      result.textContent = getMessage(
        language.code,
        result.dataset.messageKey
      );
    }

    const emptyState = document.getElementById("characters");
    if(emptyState && emptyState.dataset.messageKey){
      emptyState.textContent = getMessage(
        language.code,
        emptyState.dataset.messageKey
      );
    }

    try{
      localStorage.setItem(storageKey, language.code);
    }catch(error){
      // Language selection remains active for the current page.
    }
  }

  function createLanguageSelector(){
    const main = document.querySelector("main");
    const heading = main && main.querySelector("h1");
    if(!main || !heading) return;

    const wrapper = document.createElement("section");
    wrapper.className = "panel language-panel";

    const label = document.createElement("label");
    label.id = "languageLabel";

    const selector = document.createElement("select");
    selector.id = "languageSelector";
    selector.setAttribute("aria-label", "Language");

    data.languages.forEach(language => {
      const option = document.createElement("option");
      option.value = language.code;
      option.textContent = language.nativeName;
      selector.appendChild(option);
    });

    selector.addEventListener("change", function(){
      applyLanguage(selector.value);
    });

    wrapper.append(label, selector);
    heading.insertAdjacentElement("afterend", wrapper);
  }

  function initialize(){
    createContentLanguageSuggestions();
    createLanguageSelector();
    applyLanguage(getSavedLocale());
  }

  if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded", initialize);
  }else{
    initialize();
  }
})();
</script>`;
}

async function localizeStudioResponse(response) {
  const html = await response.text();

  const updatedHtml = html.replace(
    "</body>",
    localizationScript() + "</body>"
  );

  const headers = new Headers(response.headers);
  headers.set("Content-Type", "text/html; charset=UTF-8");
  headers.set("Cache-Control", "no-store");

  return new Response(updatedHtml, {
    status: response.status,
    statusText: response.statusText,
    headers
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    const ownerManualResumeAuthorizationResponse = await handleOwnerManualResumeAuthorizationRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerManualResumeAuthorizationResponse) {
      return ownerManualResumeAuthorizationResponse;
    }

    const ownerManualResumeAuthorizationConsumptionResponse =
      await handleOwnerManualResumeAuthorizationConsumptionRoute(request, env, ctx?.access);
    if (ownerManualResumeAuthorizationConsumptionResponse) {
      return ownerManualResumeAuthorizationConsumptionResponse;
    }

    const ownerManualResumeAuthorizationInspectionResponse =
      await handleOwnerManualResumeAuthorizationInspectionRoute(request, env, ctx?.access);
    if (ownerManualResumeAuthorizationInspectionResponse) {
      return ownerManualResumeAuthorizationInspectionResponse;
    }

    const ownerManualResumeHistoryPageResponse =
      await handleOwnerManualResumeHistoryPageRoute(request, env, ctx?.access);
    if (ownerManualResumeHistoryPageResponse) {
      return ownerManualResumeHistoryPageResponse;
    }

    const ownerManualResumePreflightPageResponse =
      await handleOwnerManualResumePreflightPageRoute(request, env, ctx?.access);
    if (ownerManualResumePreflightPageResponse) {
      return ownerManualResumePreflightPageResponse;
    }

    const ownerRecoveryWorkspacePageResponse =
      await handleOwnerRecoveryWorkspacePageRoute(request, env, ctx?.access);
    if (ownerRecoveryWorkspacePageResponse) {
      return ownerRecoveryWorkspacePageResponse;
    }

    const ownerManualResumeCommitResponse =
      await handleOwnerManualResumeCommitRoute(request, env, ctx?.access);
    if (ownerManualResumeCommitResponse) {
      return ownerManualResumeCommitResponse;
    }

    const ownerReconciliationPreflightResponse = await handleOwnerReconciliationPreflightRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerReconciliationPreflightResponse) {
      return ownerReconciliationPreflightResponse;
    }

    const ownerReconciliationCommitResponse = await handleOwnerReconciliationCommitRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerReconciliationCommitResponse) {
      return ownerReconciliationCommitResponse;
    }

    const ownerCompanionChatResponse = await handleOwnerCompanionChatRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerCompanionChatResponse) {
      return ownerCompanionChatResponse;
    }

    const ownerCompanionSessionResponse = await handleOwnerCompanionSessionRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerCompanionSessionResponse) {
      return ownerCompanionSessionResponse;
    }

    const ownerCompanionOverviewResponse = await handleOwnerCompanionOverviewRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerCompanionOverviewResponse) {
      return ownerCompanionOverviewResponse;
    }

    const ownerRecoveryInspectionResponse = await handleOwnerRecoveryInspectionRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerRecoveryInspectionResponse) {
      return ownerRecoveryInspectionResponse;
    }

    const ownerManualResumePreflightResponse = await handleOwnerManualResumePreflightRoute(
      request,
      env,
      ctx?.access
    );
    if (ownerManualResumePreflightResponse) {
      return ownerManualResumePreflightResponse;
    }

    const ownerCompanionPermissionsResponse =
      await handleOwnerCompanionPermissionsRoute(request, env, ctx?.access);
    if (ownerCompanionPermissionsResponse) {
      return ownerCompanionPermissionsResponse;
    }

    const ownerCompanionProjectMetadataResponse =
      await handleOwnerCompanionProjectMetadataRoute(request, env, ctx?.access);
    if (ownerCompanionProjectMetadataResponse) {
      return ownerCompanionProjectMetadataResponse;
    }

    const ownerCompanionCharacterProfileResponse =
      await handleOwnerCompanionCharacterProfileRoute(request, env, ctx?.access);
    if (ownerCompanionCharacterProfileResponse) {
      return ownerCompanionCharacterProfileResponse;
    }

    const ownerCompanionContentDraftsPageResponse =
      await handleOwnerCompanionContentDraftsPageRoute(request, env, ctx?.access);
    if (ownerCompanionContentDraftsPageResponse) {
      return ownerCompanionContentDraftsPageResponse;
    }

    const ownerCompanionContentDraftResponse =
      await handleOwnerCompanionContentDraftRoute(request, env, ctx?.access);
    if (ownerCompanionContentDraftResponse) {
      return ownerCompanionContentDraftResponse;
    }

    const ownerCompanionAuditResponse =
      await handleOwnerCompanionAuditRoute(request, env, ctx?.access);
    if (ownerCompanionAuditResponse) {
      return ownerCompanionAuditResponse;
    }

    const ownerCompanionAuditHistoryPageResponse =
      await handleOwnerCompanionAuditHistoryPageRoute(request, env, ctx?.access);
    if (ownerCompanionAuditHistoryPageResponse) {
      return ownerCompanionAuditHistoryPageResponse;
    }

    const publicHomePageResponse = handlePublicHomePageRoute(request);
    if (publicHomePageResponse) {
      return publicHomePageResponse;
    }

    const r2StorageDiagnosticResponse =
      await handleR2StorageDiagnosticRoute(request, env);

    if (r2StorageDiagnosticResponse) {
      return r2StorageDiagnosticResponse;
    }

    const budgetReservationAuditResponse =
      await handleBudgetReservationAuditRoute(request, env);

    if (budgetReservationAuditResponse) {
      return budgetReservationAuditResponse;
    }

    const agentTaskTestPageResponse =
      await handleAgentTaskTestPageRoute(request);

    if (agentTaskTestPageResponse) {
      return agentTaskTestPageResponse;
    }

    const ownerOperationsDashboardPageResponse =
      await handleOwnerOperationsDashboardPageRoute(request);

    if (ownerOperationsDashboardPageResponse) {
      return ownerOperationsDashboardPageResponse;
    }

    const observerDashboardResponse =
      await handleObserverDashboardPageRoute(request);

    if (observerDashboardResponse) {
      return observerDashboardResponse;
    }

    const agentTaskQueueDashboardResponse =
      await handleAgentTaskQueueDashboardPageRoute(request);

    if (agentTaskQueueDashboardResponse) {
      return agentTaskQueueDashboardResponse;
    }

    const agentTaskAllocationDashboardResponse =
      await handleAgentTaskAllocationDashboardPageRoute(request);

    if (agentTaskAllocationDashboardResponse) {
      return agentTaskAllocationDashboardResponse;
    }

    const agentTaskHistoryDashboardResponse =
      await handleAgentTaskHistoryDashboardPageRoute(request);

    if (agentTaskHistoryDashboardResponse) {
      return agentTaskHistoryDashboardResponse;
    }

    const visualReviewDashboardResponse =
      await handleVisualExecutionPlanReviewDashboardPageRoute(request);

    if (visualReviewDashboardResponse) {
      return visualReviewDashboardResponse;
    }

    const ownerOperationsDashboardResponse =
      await handleOwnerOperationsDashboardRoute(request, env);

    if (ownerOperationsDashboardResponse) {
      return ownerOperationsDashboardResponse;
    }

    const observerResponse = await handleObserverRoute(request, env);

    if (observerResponse) {
      return observerResponse;
    }

    const visualPlanListResponse =
      await handleVisualExecutionPlanListRoute(request, env);

    if (visualPlanListResponse) {
      return visualPlanListResponse;
    }

    const visualReviewResponse =
      await handleVisualExecutionPlanReviewRoute(request, env);

    if (visualReviewResponse) {
      return visualReviewResponse;
    }

    const agentTaskAllocationResponse =
      await handleAgentTaskAllocationRoute(request, env);

    if (agentTaskAllocationResponse) {
      return agentTaskAllocationResponse;
    }

    const agentTaskQueueResponse =
      await handleAgentTaskQueueRoute(request, env);

    if (agentTaskQueueResponse) {
      return agentTaskQueueResponse;
    }

    const agentTaskResponse =
      await handleAgentTaskRoute(request, env);

    if (agentTaskResponse) {
      return agentTaskResponse;
    }

    const agentTaskRunResponse =
      await handleAgentTaskRunRoute(request, env);

    if (agentTaskRunResponse) {
      return agentTaskRunResponse;
    }

    if (url.pathname === "/portrait-test" && request.method === "GET") {
      const html = localizePortraitTestPageHtml(portraitTestPage());

      return new Response(html, {
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store"
        }
      });
    }

    if (url.pathname === "/api/image-providers") {
      return handleImageProviders(request);
    }

    const imageJobReadinessTestPageResponse =
      await handleImageJobReadinessTestPageRoute(request);

    if (imageJobReadinessTestPageResponse) {
      return imageJobReadinessTestPageResponse;
    }

    const readinessResponse =
      await handleImageJobReadinessRoute(request, env);

    if (readinessResponse) {
      return readinessResponse;
    }

    const imageOutputResponse =
      await handleImageOutputRoute(request, env);

    if (imageOutputResponse) {
      return imageOutputResponse;
    }

    const imageJobResponse =
      await handleImageJobRoutes(request, env);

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

    const response = await originalWorker.fetch(request, env, ctx);

    if (
      url.pathname === "/character-studio" &&
      request.method === "GET" &&
      response.headers.get("Content-Type")?.includes("text/html")
    ) {
      return localizeStudioResponse(response);
    }

    return response;
  }
};
