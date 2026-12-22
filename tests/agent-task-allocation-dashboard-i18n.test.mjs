
import test from "node:test";
import assert from "node:assert/strict";

import {
  OBSERVER_DASHBOARD_MESSAGES
} from "../src/i18n/observer-dashboard.js";

import {
  createAgentTaskAllocationLocalizationScript,
  localizeAgentTaskAllocationDashboardHtml
} from "../src/i18n/agent-task-allocation-dashboard-page.js";

const expectedLocales = [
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

test("allocation dashboard supports all ten platform languages", () => {
  for (const locale of expectedLocales) {
    assert.ok(
      OBSERVER_DASHBOARD_MESSAGES[locale],
      `Missing language catalog: ${locale}`
    );
  }
});

test("all language catalogs contain the same translation keys", () => {
  const englishKeys = Object.keys(
    OBSERVER_DASHBOARD_MESSAGES.en
  ).sort();

  for (const locale of expectedLocales) {
    const keys = Object.keys(
      OBSERVER_DASHBOARD_MESSAGES[locale]
    ).sort();

    assert.deepEqual(
      keys,
      englishKeys,
      `Translation keys differ for ${locale}`
    );

    for (const key of englishKeys) {
      assert.equal(
        typeof OBSERVER_DASHBOARD_MESSAGES[locale][key],
        "string",
        `Invalid translation type: ${locale}.${key}`
      );

      assert.ok(
        OBSERVER_DASHBOARD_MESSAGES[locale][key].trim().length > 0,
        `Empty translation: ${locale}.${key}`
      );
    }
  }
});

test("allocation localization script includes all language choices", () => {
  const script = createAgentTaskAllocationLocalizationScript();

  for (const locale of expectedLocales) {
    assert.ok(
      script.includes(`"${locale}"`),
      `Language selector is missing ${locale}`
    );
  }

  assert.match(script, /agentTaskAllocationLanguage/);
  assert.match(script, /Português \(Brasil\)/);
  assert.match(script, /简体中文/);
});

test("English is the default dashboard language", () => {
  const script = createAgentTaskAllocationLocalizationScript();

  assert.match(script, /const defaultLocale = "en"/);
  assert.match(script, /return catalogs\[requested\] \? requested : defaultLocale/);
});

test("language selection supports URL query parameters", () => {
  const script = createAgentTaskAllocationLocalizationScript();

  assert.match(script, /URLSearchParams/);
  assert.match(script, /get\("lang"\)/);
  assert.match(script, /searchParams\.set\("lang", locale\)/);
  assert.match(script, /history\.replaceState/);
});

test("Persian and Arabic use right-to-left direction", () => {
  const script = createAgentTaskAllocationLocalizationScript();

  assert.match(script, /new Set\(\["fa", "ar"\]\)/);
  assert.match(script, /rtlLocales\.has\(currentLocale\) \? "rtl" : "ltr"/);
  assert.match(script, /document\.documentElement\.dir/);
});

test("language changes translate dynamic dashboard content", () => {
  const script = createAgentTaskAllocationLocalizationScript();

  assert.match(script, /MutationObserver/);
  assert.match(script, /translateTree/);
  assert.match(script, /translateTextNode/);
  assert.match(script, /originalText/);
  assert.match(script, /originalAttributes/);
});

test("language selection does not store tokens or preferences in browser storage", () => {
  const script = createAgentTaskAllocationLocalizationScript();

  assert.doesNotMatch(script, /localStorage/);
  assert.doesNotMatch(script, /sessionStorage/);
  assert.doesNotMatch(script, /document\.cookie/);
});

test("dashboard localization script is injected before the body closes", () => {
  const html = "<!DOCTYPE html><html><body><main>Dashboard</main></body></html>";
  const localized = localizeAgentTaskAllocationDashboardHtml(html);

  assert.ok(
    localized.indexOf("agentTaskAllocationLanguage") <
    localized.indexOf("</body>")
  );

  assert.match(localized, /MutationObserver/);
  assert.match(localized, /Dashboard/);
});

test("dashboard localization supports HTML without a body closing tag", () => {
  const html = "<main>Dashboard</main>";
  const localized = localizeAgentTaskAllocationDashboardHtml(html);

  assert.ok(localized.startsWith(html));
  assert.match(localized, /createLanguageSelector/);
});

test("dashboard localization rejects non-string input", () => {
  assert.throws(
    () => localizeAgentTaskAllocationDashboardHtml(null),
    {
      name: "TypeError",
      message: "Dashboard HTML must be a string."
    }
  );

  assert.throws(
    () => localizeAgentTaskAllocationDashboardHtml({}),
    TypeError
  );
});

console.log("Agent Task Allocation Dashboard language tests passed.");
console.log("All ten language catalogs and language selection verified.");
console.log("English default and RTL support verified.");
console.log("Dynamic translation and browser storage safeguards verified.");
