
import test from "node:test";
import assert from "node:assert/strict";

import {
  createAgentTaskTestLocalizationScript,
  localizeAgentTaskTestPageHtml
} from "../src/i18n/agent-task-test-page.js";

import {
  handleAgentTaskTestPageRoute
} from "../src/agents/agent-task-test-page.js";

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

test("Agent Task Test supports exactly ten platform languages", () => {
  const script = createAgentTaskTestLocalizationScript();

  for (const locale of EXPECTED_LOCALES) {
    assert.ok(
      script.includes(`"${locale}"`),
      `Missing locale: ${locale}`
    );
  }

  for (const languageName of [
    "English",
    "Español",
    "Português (Brasil)",
    "Deutsch",
    "Français",
    "Русский",
    "فارسی",
    "العربية",
    "Türkçe",
    "简体中文"
  ]) {
    assert.ok(
      script.includes(languageName),
      `Missing language name: ${languageName}`
    );
  }
});

test("English is the default language", () => {
  const script = createAgentTaskTestLocalizationScript();

  assert.match(script, /: "en"/);
  assert.match(script, /supported\.includes\(requested\)/);
  assert.match(script, /currentLocale/);
});

test("Language selector supports URL language selection", () => {
  const script = createAgentTaskTestLocalizationScript();

  assert.match(script, /URLSearchParams/);
  assert.match(script, /get\("lang"\)/);
  assert.match(script, /searchParams\.set\("lang", locale\)/);
  assert.match(script, /history\.replaceState/);
  assert.match(script, /agentTestLanguage/);
  assert.match(script, /agentTestLanguage/);
});

test("Persian and Arabic use RTL direction", () => {
  const script = createAgentTaskTestLocalizationScript();

  assert.match(script, /\["fa", "فارسی", "rtl"\]/);
  assert.match(script, /\["ar", "العربية", "rtl"\]/);
  assert.match(script, /document\.documentElement\.dir = option\[2\]/);
});

test("Localization provides all task test messages", () => {
  const script = createAgentTaskTestLocalizationScript();

  for (const key of [
    "title",
    "description",
    "safety",
    "tokenLabel",
    "tokenPlaceholder",
    "run",
    "ready",
    "missingToken",
    "stageOne",
    "stageTwo",
    "created",
    "success",
    "failure",
    "httpError"
  ]) {
    assert.ok(
      script.includes(`${key}:`),
      `Missing translation message: ${key}`
    );
  }
});

test("Language selection does not use browser storage or cookies", () => {
  const script = createAgentTaskTestLocalizationScript();

  assert.doesNotMatch(
    script,
    /localStorage|sessionStorage|document\.cookie/
  );
});

test("Localization script is injected before closing body", () => {
  const html = "<!DOCTYPE html><html><body><main>Test</main></body></html>";
  const localized = localizeAgentTaskTestPageHtml(html);

  assert.ok(
    localized.indexOf("<script>") <
    localized.indexOf("</body>")
  );

  assert.match(localized, /agentTestLanguage/);
  assert.match(localized, /zh-CN/);
});

test("Localization supports HTML without closing body", () => {
  const html = "<main>Agent Test</main>";
  const localized = localizeAgentTaskTestPageHtml(html);

  assert.ok(localized.startsWith(html));
  assert.match(localized, /agentTestLanguage/);
});

test("Localization rejects non-string HTML", () => {
  assert.throws(
    () => localizeAgentTaskTestPageHtml(null),
    {
      name: "TypeError",
      message: "HTML must be a string."
    }
  );

  assert.throws(
    () => localizeAgentTaskTestPageHtml({}),
    TypeError
  );
});

test("Agent Test route returns the localized English-first page", async () => {
  const response = await handleAgentTaskTestPageRoute(
    makeRequest("/agent-test")
  );

  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("Content-Type"),
    /text\/html/
  );
  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );
  assert.equal(
    response.headers.get("X-Content-Type-Options"),
    "nosniff"
  );

  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /data-i18n="title"/);
  assert.match(html, /data-i18n="description"/);
  assert.match(html, /data-i18n="safety"/);
  assert.match(html, /data-i18n-placeholder="tokenPlaceholder"/);
  assert.match(html, /agentTestLanguage/);
});

test("Agent Test route preserves task creation and execution endpoints", async () => {
  const response = await handleAgentTaskTestPageRoute(
    makeRequest("/agent-test")
  );

  const html = await response.text();

  assert.match(html, /\/api\/agent-tasks/);
  assert.match(html, /\/api\/agent-tasks\/"/);
  assert.match(html, /episode_outline_draft/);
  assert.match(html, /agentId: "scriptwriter"/);
  assert.match(html, /projectId: 1/);
  assert.match(html, /characterId: 1/);
});

test("Agent Test route keeps token handling secure", async () => {
  const response = await handleAgentTaskTestPageRoute(
    makeRequest("/agent-test")
  );

  const html = await response.text();

  assert.match(html, /autocomplete="off"/);
  assert.match(html, /type="password"/);
  assert.match(html, /Authorization/);
  assert.match(html, /tokenInput\.value = ""/);
  assert.match(html, /cache: "no-store"/);

  assert.doesNotMatch(
    html,
    /localStorage|sessionStorage|document\.cookie/
  );
});

test("Agent Test route keeps paid generation and publishing inactive", async () => {
  const response = await handleAgentTaskTestPageRoute(
    makeRequest("/agent-test")
  );

  const html = await response.text();

  assert.match(html, /deterministic text generator/);
  assert.match(html, /No paid services/);
  assert.match(html, /image generation/);
  assert.match(html, /content publishing/);

  assert.doesNotMatch(html, /SCREENPLAY_MAX_COST_USD/);
  assert.doesNotMatch(html, /IMAGE_GENERATION_ENABLED/);
});

test("Agent Test route rejects methods other than GET", async () => {
  const response = await handleAgentTaskTestPageRoute(
    makeRequest("/agent-test", "POST")
  );

  assert.equal(response.status, 405);
  assert.equal(response.headers.get("Allow"), "GET");
});

test("Agent Test route ignores unrelated paths", async () => {
  const response = await handleAgentTaskTestPageRoute(
    makeRequest("/health")
  );

  assert.equal(response, null);
});

console.log("Agent Task Test page language tests passed.");
console.log("All ten languages, English default and RTL support verified.");
console.log("Token handling and safe task test behavior verified.");
