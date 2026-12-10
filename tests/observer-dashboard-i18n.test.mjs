
import test from "node:test";
import assert from "node:assert/strict";

import {
  OBSERVER_DASHBOARD_MESSAGES,
  getObserverDashboardMessages
} from "../src/i18n/observer-dashboard.js";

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

console.log("Observer dashboard internationalization tests passed.");
console.log("All ten language catalogs are complete.");
console.log("Security and read-only messages are available.");
console.log("English fallback works correctly.");
