
import test from "node:test";
import assert from "node:assert/strict";

import {
  OBSERVER_DASHBOARD_MESSAGES,
  getObserverDashboardMessages
} from "../src/i18n/observer-dashboard.js";

import {
  createObserverDashboardLocalizationScript,
  localizeObserverDashboardHtml
} from "../src/i18n/observer-dashboard-page.js";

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

function getSortedKeys(messages) {
  return Object.keys(messages).sort();
}

test("Observer dashboard provides exactly ten supported languages", () => {
  assert.deepEqual(
    Object.keys(OBSERVER_DASHBOARD_MESSAGES).sort(),
    EXPECTED_LOCALES.slice().sort()
  );
});

test("All observer dashboard languages contain identical translation keys", () => {
  const englishKeys = getSortedKeys(
    OBSERVER_DASHBOARD_MESSAGES.en
  );

  for (const locale of EXPECTED_LOCALES) {
    const localizedKeys = getSortedKeys(
      OBSERVER_DASHBOARD_MESSAGES[locale]
    );

    assert.deepEqual(
      localizedKeys,
      englishKeys,
      `Translation keys do not match for ${locale}`
    );
  }
});

test("Every observer dashboard translation is a non-empty string", () => {
  for (const locale of EXPECTED_LOCALES) {
    const messages = OBSERVER_DASHBOARD_MESSAGES[locale];

    for (const [key, value] of Object.entries(messages)) {
      assert.equal(
        typeof value,
        "string",
        `Invalid translation type: ${locale}.${key}`
      );

      assert.ok(
        value.trim().length > 0,
        `Empty translation: ${locale}.${key}`
      );
    }
  }
});

test("Every language includes essential security and read-only messages", () => {
  const requiredKeys = [
    "title",
    "subtitle",
    "token",
    "tokenNotice",
    "refresh",
    "invalidToken",
    "loadFailed",
    "rawReport",
    "staleExplanation",
    "performanceExplanation",
    "rankingExplanation"
  ];

  for (const locale of EXPECTED_LOCALES) {
    const messages = OBSERVER_DASHBOARD_MESSAGES[locale];

    for (const key of requiredKeys) {
      assert.ok(
        typeof messages[key] === "string" &&
        messages[key].trim().length > 0,
        `Missing required message: ${locale}.${key}`
      );
    }
  }
});

test("Unknown and missing locales fall back to English", () => {
  assert.strictEqual(
    getObserverDashboardMessages("unknown"),
    OBSERVER_DASHBOARD_MESSAGES.en
  );

  assert.strictEqual(
    getObserverDashboardMessages(),
    OBSERVER_DASHBOARD_MESSAGES.en
  );

  assert.strictEqual(
    getObserverDashboardMessages(""),
    OBSERVER_DASHBOARD_MESSAGES.en
  );
});

test("Supported locales return their own translation catalogs", () => {
  for (const locale of EXPECTED_LOCALES) {
    assert.strictEqual(
      getObserverDashboardMessages(locale),
      OBSERVER_DASHBOARD_MESSAGES[locale]
    );
  }
});

test("Dashboard localization script includes all ten language options", () => {
  const script = createObserverDashboardLocalizationScript();

  for (const locale of EXPECTED_LOCALES) {
    assert.ok(
      script.includes(`"${locale}"`),
      `Missing language option: ${locale}`
    );
  }

  assert.match(script, /observerLanguage/);
  assert.match(script, /createLanguageSelector/);
  assert.match(script, /applyLocale/);
});

test("Dashboard localization script applies correct text direction", () => {
  const script = createObserverDashboardLocalizationScript();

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

test("Dashboard language selection uses URL without browser storage", () => {
  const script = createObserverDashboardLocalizationScript();

  assert.match(script, /URLSearchParams/);
  assert.match(script, /searchParams\.set\("lang",\s*locale\)/);
  assert.match(script, /history\.replaceState/);

  assert.doesNotMatch(
    script,
    /localStorage|sessionStorage|document\.cookie/
  );
});

test("Dashboard localization supports dynamic page content", () => {
  const script = createObserverDashboardLocalizationScript();

  assert.match(script, /MutationObserver/);
  assert.match(script, /translateTree/);
  assert.match(script, /translateTextNode/);
  assert.match(script, /originalText/);
  assert.match(script, /originalAttributes/);
});

test("Dashboard localization script is injected before closing body tag", () => {
  const html = [
    "<!DOCTYPE html>",
    "<html><body><main>Dashboard</main></body></html>"
  ].join("");

  const localized = localizeObserverDashboardHtml(html);

  assert.ok(
    localized.indexOf("<script>") <
    localized.indexOf("</body>")
  );

  assert.match(localized, /observerLanguage/);
  assert.match(localized, /MutationObserver/);
});

test("Dashboard localization supports HTML without a closing body tag", () => {
  const localized = localizeObserverDashboardHtml(
    "<html><main>Dashboard</main></html>"
  );

  assert.match(localized, /<script>/);
  assert.match(localized, /observerLanguage/);
});

test("Dashboard localization rejects non-string HTML input", () => {
  assert.throws(
    () => localizeObserverDashboardHtml(null),
    {
      name: "TypeError",
      message: "Dashboard HTML must be a string."
    }
  );
});

console.log("Observer dashboard internationalization tests passed.");
console.log("All ten language catalogs are complete.");
console.log("Language selector and direction checks passed.");
console.log("Dynamic translation and security checks passed.");
console.log("Dashboard localization integration checks passed.");
