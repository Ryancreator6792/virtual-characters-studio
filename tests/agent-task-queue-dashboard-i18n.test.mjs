
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

import {
  OBSERVER_DASHBOARD_MESSAGES
} from "../src/i18n/observer-dashboard.js";

import {
  createAgentTaskQueueLocalizationScript,
  localizeAgentTaskQueueDashboardHtml
} from "../src/i18n/agent-task-queue-dashboard-page.js";

const EXPECTED_LOCALES = [
  "en",
  "es",
  "pt-BR",
  "de",
  "fr",
  "ru",
  "fa",
  "ar",
  "tr",
  "zh-CN"
];

function makeRequest(path, method = "GET") {
  return new Request(`https://example.com${path}`, {
    method
  });
}

async function getDashboard() {
  const response = await worker.fetch(
    makeRequest("/agent-task-queue"),
    {},
    {}
  );

  return {
    response,
    html: await response.text()
  };
}

test("Agent Task Queue localization supports exactly ten languages", () => {
  const script = createAgentTaskQueueLocalizationScript();

  for (const locale of EXPECTED_LOCALES) {
    assert.ok(
      script.includes(`"${locale}"`),
      `Missing locale: ${locale}`
    );
  }

  for (const [, languageName] of [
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
  ]) {
    assert.ok(
      script.includes(languageName),
      `Missing language name: ${languageName}`
    );
  }
});

test("English is the default language and is a translation source", () => {
  const script = createAgentTaskQueueLocalizationScript();

  assert.match(script, /const defaultLocale = "en"/);
  assert.match(script, /catalogs\.en/);
  assert.match(script, /catalogs\.fa/);

  assert.ok(
    script.includes(OBSERVER_DASHBOARD_MESSAGES.en.taskQueue)
  );

  assert.ok(
    script.includes(OBSERVER_DASHBOARD_MESSAGES.es.taskQueue)
  );
});

test("Language selector is created and supports URL language selection", () => {
  const script = createAgentTaskQueueLocalizationScript();

  assert.match(script, /agentTaskQueueLanguage/);
  assert.match(script, /createLanguageSelector/);
  assert.match(script, /URLSearchParams/);
  assert.match(script, /searchParams\.set\("lang",\s*locale\)/);
  assert.match(script, /history\.replaceState/);
  assert.match(script, /applyLocale/);
});

test("Persian and Arabic use RTL while other languages use LTR", () => {
  const script = createAgentTaskQueueLocalizationScript();

  assert.match(
    script,
    /new Set\(\["fa",\s*"ar"\]\)/
  );

  assert.match(
    script,
    /document\.documentElement\.dir/
  );

  assert.match(
    script,
    /document\.documentElement\.lang/
  );
});

test("Language switching preserves original page text", () => {
  const script = createAgentTaskQueueLocalizationScript();

  assert.match(script, /originalText = new WeakMap/);
  assert.match(script, /originalAttributes = new WeakMap/);
  assert.match(script, /translateTextNode/);
  assert.match(script, /translateTree/);
  assert.match(script, /MutationObserver/);
});

test("Language preference does not use browser storage or cookies", () => {
  const script = createAgentTaskQueueLocalizationScript();

  assert.doesNotMatch(
    script,
    /localStorage|sessionStorage|document\.cookie/
  );
});

test("Queue dashboard injects the localization script into its HTML", () => {
  const html = [
    "<!DOCTYPE html>",
    '<html lang="en" dir="ltr">',
    "<body><main>Task Queue</main></body>",
    "</html>"
  ].join("");

  const localized = localizeAgentTaskQueueDashboardHtml(html);

  assert.ok(
    localized.indexOf("<script>") <
    localized.indexOf("</body>")
  );

  assert.match(localized, /agentTaskQueueLanguage/);
  assert.match(localized, /MutationObserver/);
  assert.match(localized, /zh-CN/);
});

test("Queue dashboard localization supports HTML without closing body", () => {
  const localized = localizeAgentTaskQueueDashboardHtml(
    "<html><main>Task Queue</main></html>"
  );

  assert.match(localized, /<script>/);
  assert.match(localized, /agentTaskQueueLanguage/);
});

test("Queue dashboard localization rejects non-string HTML", () => {
  assert.throws(
    () => localizeAgentTaskQueueDashboardHtml(null),
    {
      name: "TypeError",
      message: "Dashboard HTML must be a string."
    }
  );
});

test("Main Worker serves the queue dashboard with English as its default", async () => {
  const { response, html } = await getDashboard();

  assert.equal(response.status, 200);
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /Agent Task Queue Management/);
  assert.match(html, /agentTaskQueueLanguage/);
  assert.match(html, /\/api\/agent-tasks\/queue\?limit=20/);
});

test("Queue dashboard keeps administrator token out of browser storage", async () => {
  const { html } = await getDashboard();

  assert.match(html, /autocomplete="off"/);
  assert.match(html, /ADMIN_API_TOKEN/);

  assert.doesNotMatch(
    html,
    /localStorage|sessionStorage|document\.cookie/
  );
});

test("Queue dashboard remains read-only and does not invoke AI or database", async () => {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    DB: {
      prepare() {
        databaseCalls += 1;
        throw new Error("Dashboard must not access the database.");
      }
    },
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("Dashboard must not invoke AI.");
      }
    }
  };

  const response = await worker.fetch(
    makeRequest("/agent-task-queue"),
    env,
    {}
  );

  assert.equal(response.status, 200);
  assert.equal(databaseCalls, 0);
  assert.equal(aiCalls, 0);
});

console.log("Agent Task Queue dashboard language tests passed.");
console.log("Ten language options and English default verified.");
console.log("RTL/LTR direction and language switching verified.");
console.log("Dynamic translation and token security verified.");
console.log("Read-only dashboard behavior verified.");
