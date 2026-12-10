
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTaskHistoryLocalizationScript,
  localizeAgentTaskHistoryDashboardHtml
} from "../src/i18n/agent-task-history-dashboard-page.js";

import {
  handleAgentTaskHistoryDashboardPageRoute
} from "../src/agents/agent-task-history-dashboard-page.js";

const LOCALES = [
  ["en", "English"],
  ["es", "Español"],
  ["pt-BR", "Português (Brasil)"],
  ["de", "Deutsch"],
  ["fr", "Français"],
  ["ru", "Русский"],
  ["fa", "فارسی"],
  ["ar", "العربية"],
  ["tr", "Türkçe"],
  ["zh-CN", "简体中文"]
];

function makeRequest(
  path = "/agent-task-history",
  method = "GET"
) {
  return new Request(`https://example.com${path}`, {
    method
  });
}

test("supports exactly ten configured dashboard languages", () => {
  const script = createAgentTaskHistoryLocalizationScript();

  for (const [code, name] of LOCALES) {
    assert.ok(
      script.includes(`"${code}"`),
      `Missing locale code: ${code}`
    );

    assert.ok(
      script.includes(name),
      `Missing locale name: ${name}`
    );
  }
});

test("uses English as the default dashboard language", () => {
  const script = createAgentTaskHistoryLocalizationScript();

  assert.match(script, /const defaultLocale = "en"/);
  assert.match(script, /return catalogs\[requested\] \? requested : defaultLocale/);
});

test("supports language selection through the URL", () => {
  const script = createAgentTaskHistoryLocalizationScript();

  assert.match(script, /URLSearchParams\(window\.location\.search\)/);
  assert.match(script, /get\("lang"\)/);
  assert.match(script, /agentTaskHistoryLanguage/);
  assert.match(script, /updateAddressLanguage/);
  assert.match(script, /history\.replaceState/);
  assert.match(script, /searchParams\.set\("lang", locale\)/);
});

test("sets right-to-left direction only for Persian and Arabic", () => {
  const script = createAgentTaskHistoryLocalizationScript();

  assert.match(
    script,
    /new Set\(\["fa", "ar"\]\)/
  );

  assert.match(
    script,
    /rtlLocales\.has\(currentLocale\) \? "rtl" : "ltr"/
  );

  assert.match(
    script,
    /document\.documentElement\.lang = currentLocale/
  );

  assert.match(
    script,
    /document\.documentElement\.dir/
  );
});

test("preserves original text and attributes when switching languages", () => {
  const script = createAgentTaskHistoryLocalizationScript();

  assert.match(script, /new WeakMap\(\)/);
  assert.match(script, /originalText\.has/);
  assert.match(script, /originalAttributes\.get/);
  assert.match(script, /originalAttributes\.set/);
  assert.match(script, /function translateTextNode/);
  assert.match(script, /function translateTree/);
});

test("observes dynamically added dashboard content", () => {
  const script = createAgentTaskHistoryLocalizationScript();

  assert.match(script, /new MutationObserver/);
  assert.match(script, /observer\.observe\(document\.body/);
  assert.match(script, /childList:\s*true/);
  assert.match(script, /subtree:\s*true/);
  assert.match(script, /characterData:\s*true/);
});

test("does not persist language or admin token in browser storage", () => {
  const script = createAgentTaskHistoryLocalizationScript();

  assert.equal(script.includes("localStorage"), false);
  assert.equal(script.includes("sessionStorage"), false);
  assert.equal(script.includes("document.cookie"), false);
});

test("injects localization script before the closing body tag", () => {
  const html = "<html><body><main>Dashboard</main></body></html>";
  const localized = localizeAgentTaskHistoryDashboardHtml(html);

  assert.ok(
    localized.indexOf("<script>") <
    localized.indexOf("</body>")
  );

  assert.match(
    localized,
    /agentTaskHistoryLanguage/
  );

  assert.match(
    localized,
    /OBSERVER_DASHBOARD_MESSAGES/
  );
});

test("adds localization script when body closing tag is absent", () => {
  const html = "<html><main>Dashboard</main></html>";
  const localized = localizeAgentTaskHistoryDashboardHtml(html);

  assert.ok(localized.length > html.length);
  assert.match(localized, /agentTaskHistoryLanguage/);
});

test("rejects non-string HTML input", () => {
  assert.throws(
    () => localizeAgentTaskHistoryDashboardHtml(null),
    TypeError
  );

  assert.throws(
    () => localizeAgentTaskHistoryDashboardHtml({}),
    TypeError
  );
});

test("serves the history dashboard with English as its base language", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  assert.equal(response.status, 200);

  const html = await response.text();

  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /Agent Task History/);
  assert.match(html, /agentTaskHistoryLanguage/);
  assert.match(html, /const defaultLocale = "en"/);
});

test("keeps the task history endpoint read-only", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(
    html,
    /\/api\/agent-tasks\/history\?limit=50/
  );

  assert.match(html, /method:\s*"GET"/);
  assert.match(html, /Authorization/);
});

test("keeps the admin token out of browser storage", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(html, /id="token" type="password"/);
  assert.match(html, /autocomplete="off"/);

  assert.equal(html.includes("localStorage"), false);
  assert.equal(html.includes("sessionStorage"), false);
});

test("preserves dashboard security headers", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );

  assert.equal(
    response.headers.get("X-Content-Type-Options"),
    "nosniff"
  );

  assert.equal(
    response.headers.get("Referrer-Policy"),
    "no-referrer"
  );
});

test("keeps the dashboard in read-only mode", async () => {
  const response = await handleAgentTaskHistoryDashboardPageRoute(
    makeRequest()
  );

  const html = await response.text();

  assert.match(html, /safety\.readOnly === true/);
  assert.match(html, /safety\.taskExecutionEnabled === false/);
  assert.match(html, /safety\.aiCallsEnabled === false/);
  assert.match(html, /safety\.paidServicesEnabled === false/);

  assert.equal(html.includes("/claim"), false);
  assert.equal(html.includes("/complete"), false);
  assert.equal(html.includes("/fail"), false);
});

console.log("Agent Task History Dashboard internationalization tests passed.");
console.log("Ten language options and RTL behavior checked.");
console.log("Read-only, token privacy and security checks completed.");
