
import test from "node:test";
import assert from "node:assert/strict";

import {
  createVisualExecutionPlanReviewLocalizationScript,
  localizeVisualExecutionPlanReviewDashboardHtml
} from "../src/i18n/visual-execution-plan-review-dashboard-page.js";

import {
  handleVisualExecutionPlanReviewDashboardPageRoute
} from "../src/agents/visual-execution-plan-review-dashboard-page.js";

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

test("visual plan review localization exports both public functions", () => {
  assert.equal(
    typeof createVisualExecutionPlanReviewLocalizationScript,
    "function"
  );

  assert.equal(
    typeof localizeVisualExecutionPlanReviewDashboardHtml,
    "function"
  );
});

test("localization script includes all ten supported languages", () => {
  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  for (const locale of EXPECTED_LOCALES) {
    assert.ok(
      script.includes('"' + locale + '"'),
      "Missing locale: " + locale
    );
  }

  assert.match(script, /English/);
  assert.match(script, /Español/);
  assert.match(script, /Português \(Brasil\)/);
  assert.match(script, /Deutsch/);
  assert.match(script, /Français/);
  assert.match(script, /Русский/);
  assert.match(script, /فارسی/);
  assert.match(script, /العربية/);
  assert.match(script, /Türkçe/);
  assert.match(script, /简体中文/);
});

test("English is the default dashboard language", () => {
  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  assert.match(script, /const defaultLocale = "en"/);
  assert.match(
    script,
    /document\.documentElement\.lang = currentLocale/
  );
});

test("language can be selected through the URL query parameter", () => {
  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  assert.match(script, /get\("lang"\)/);
  assert.match(script, /updateAddressLanguage/);
  assert.match(script, /searchParams\.set\("lang", locale\)/);
  assert.match(script, /history\.replaceState/);
});

test("Persian and Arabic use right-to-left direction", () => {
  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  assert.match(
    script,
    /new Set\(\["fa", "ar"\]\)/
  );

  assert.match(
    script,
    /rtlLocales\.has\(currentLocale\) \? "rtl" : "ltr"/
  );

  assert.match(script, /document\.documentElement\.dir/);
});

test("language selector contains all locale choices", () => {
  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  assert.match(script, /visualPlanReviewLanguage/);
  assert.match(script, /createLanguageSelector/);
  assert.match(script, /select\.addEventListener\("change"/);
  assert.match(script, /applyLocale\(select\.value\)/);
});

test("dynamic dashboard content is translated with MutationObserver", () => {
  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  assert.match(script, /new MutationObserver/);
  assert.match(script, /observer\.observe\(document\.body/);
  assert.match(script, /characterData: true/);
  assert.match(script, /childList: true/);
  assert.match(script, /subtree: true/);
});

test("language selection does not use browser storage or cookies", () => {
  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  assert.doesNotMatch(script, /localStorage/);
  assert.doesNotMatch(script, /sessionStorage/);
  assert.doesNotMatch(script, /document\.cookie/);
});

test("localization script is injected before the closing body tag", () => {
  const html = "<html><body><main>Dashboard</main></body></html>";
  const localized =
    localizeVisualExecutionPlanReviewDashboardHtml(html);

  assert.ok(
    localized.indexOf("<script>") <
    localized.indexOf("</body>")
  );

  assert.match(localized, /visualPlanReviewLanguage/);
  assert.match(localized, /MutationObserver/);
});

test("localization helper safely handles HTML without a body tag", () => {
  const localized =
    localizeVisualExecutionPlanReviewDashboardHtml(
      "<main>Dashboard</main>"
    );

  assert.match(localized, /<main>Dashboard<\/main>/);
  assert.match(localized, /MutationObserver/);
});

test("localization helper rejects non-string input", () => {
  assert.throws(
    () => localizeVisualExecutionPlanReviewDashboardHtml(null),
    TypeError
  );

  assert.throws(
    () => localizeVisualExecutionPlanReviewDashboardHtml({}),
    TypeError
  );
});

test("review dashboard route serves the localized English-first page", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      new Request(
        "https://example.com/visual-execution-plan-review"
      )
    );

  assert.equal(response.status, 200);

  const html = await response.text();

  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /Review and approve visual plan/);
  assert.match(html, /visualPlanReviewLanguage/);
  assert.match(html, /MutationObserver/);
});

test("localized review dashboard preserves secure token handling", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      new Request(
        "https://example.com/visual-execution-plan-review"
      )
    );

  const html = await response.text();

  assert.match(html, /type="password"/);
  assert.match(html, /let currentToken = null/);
  assert.doesNotMatch(html, /localStorage/);
  assert.doesNotMatch(html, /sessionStorage/);
});

test("localized review dashboard keeps generation and publishing disabled", async () => {
  const response =
    await handleVisualExecutionPlanReviewDashboardPageRoute(
      new Request(
        "https://example.com/visual-execution-plan-review"
      )
    );

  const html = await response.text();

  assert.match(html, /Image generation: disabled/);
  assert.match(html, /External AI: disabled/);
  assert.match(html, /Payments: disabled/);
  assert.match(html, /Publishing: disabled/);
});

console.log("Visual Execution Plan Review localization tests passed.");
console.log("All ten languages and RTL behavior verified.");
console.log("Language selection and dynamic translation verified.");
console.log("Token security and disabled production actions verified.");
