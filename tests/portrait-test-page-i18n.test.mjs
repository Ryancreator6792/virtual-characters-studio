
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";
import {
  createPortraitTestLocalizationScript,
  localizePortraitTestPageHtml
} from "../src/i18n/portrait-test-page.js";

function makeRequest(path = "/portrait-test") {
  return new Request(`https://example.com${path}`, {
    method: "GET"
  });
}

async function getPortraitTestPage(env = {}) {
  const response = await worker.fetch(
    makeRequest(),
    env,
    {}
  );

  return {
    response,
    html: await response.text()
  };
}

test("Portrait test page returns secure uncached HTML", async () => {
  const { response, html } = await getPortraitTestPage();

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("Content-Type"),
    /text\/html/
  );
  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );
  assert.match(html, /<\/html>/);
});

test("Portrait test page includes all ten supported languages", async () => {
  const { html } = await getPortraitTestPage();

  const languageCodes = [
    '"en"',
    '"es"',
    '"pt-BR"',
    '"de"',
    '"fr"',
    '"ru"',
    '"fa"',
    '"ar"',
    '"tr"',
    '"zh-CN"'
  ];

  for (const code of languageCodes) {
    assert.ok(
      html.includes(code),
      `Missing language code: ${code}`
    );
  }

  assert.ok(
    html.includes('"defaultLocale":"en"'),
    "English must be the default locale."
  );
});

test("Portrait test page defaults to English", async () => {
  const script = createPortraitTestLocalizationScript();

  assert.ok(script.includes('"defaultLocale":"en"'));
  assert.match(script, /function getLocale\(\)/);
  assert.match(script, /params\.get\("lang"\)/);
  assert.match(script, /let currentLocale = getLocale\(\)/);
});

test("Portrait test page supports RTL for Persian and Arabic", async () => {
  const script = createPortraitTestLocalizationScript();

  assert.ok(
    script.includes('["fa","فارسی","rtl"]'),
    "Persian must use RTL direction."
  );

  assert.ok(
    script.includes('["ar","العربية","rtl"]'),
    "Arabic must use RTL direction."
  );

  assert.match(
    script,
    /document\.documentElement\.dir\s*=\s*selected\[2\]/
  );
  assert.match(
    script,
    /document\.documentElement\.lang\s*=\s*selected\[0\]/
  );
});

test("Portrait test page provides translated interface messages", async () => {
  const script = createPortraitTestLocalizationScript();

  const messageKeys = [
    "title",
    "heading",
    "description",
    "characterId",
    "token",
    "tokenPlaceholder",
    "run",
    "language",
    "invalidId",
    "missingToken",
    "sending",
    "expected",
    "connectionError"
  ];

  for (const key of messageKeys) {
    assert.ok(
      script.includes(`"${key}":`),
      `Missing translation message: ${key}`
    );
  }

  assert.match(script, /window\.portraitTestT\s*=\s*translate/);
});

test("Portrait test page creates a language selector", async () => {
  const script = createPortraitTestLocalizationScript();

  assert.match(script, /function createLanguageSelector\(\)/);
  assert.match(script, /portraitLanguage/);
  assert.match(script, /selector\.addEventListener\("change"/);
  assert.match(script, /applyLanguage\(selector\.value\)/);
});

test("Portrait test page updates the language URL parameter", async () => {
  const script = createPortraitTestLocalizationScript();

  assert.match(script, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(script, /url\.searchParams\.set\("lang",\s*currentLocale\)/);
  assert.match(script, /window\.history\.replaceState/);
});

test("Portrait test page does not persist tokens or browser storage", async () => {
  const { html } = await getPortraitTestPage();

  assert.doesNotMatch(html, /localStorage/);
  assert.doesNotMatch(html, /sessionStorage/);
  assert.doesNotMatch(html, /document\.cookie/);
});

test("Opening the portrait test page does not access database or AI", async () => {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    DB: {
      prepare() {
        databaseCalls += 1;
        throw new Error("Portrait test page must not access the database.");
      }
    },
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("Portrait test page must not invoke AI.");
      }
    }
  };

  const { response } = await getPortraitTestPage(env);

  assert.equal(response.status, 200);
  assert.equal(databaseCalls, 0);
  assert.equal(aiCalls, 0);
});

test("Portrait test page keeps the original secure portrait API request", async () => {
  const { html } = await getPortraitTestPage();

  assert.match(
    html,
    /fetch\("\/api\/characters\/"\s*\+\s*id\s*\+\s*"\/portrait"/
  );
  assert.match(html, /Authorization/);
  assert.match(html, /Bearer/);
  assert.match(html, /window\.portraitTestT/);
});

test("Portrait localization helper injects its script before the body closes", () => {
  const html = "<html><body><main></main></body></html>";
  const localized = localizePortraitTestPageHtml(html);

  assert.ok(
    localized.indexOf("<script>") < localized.indexOf("</body>")
  );
  assert.match(localized, /window\.portraitTestT/);
  assert.ok(localized.includes('"defaultLocale":"en"'));
});

test("Portrait localization helper rejects invalid HTML input", () => {
  assert.throws(
    () => localizePortraitTestPageHtml(null),
    /must be a string/
  );

  assert.throws(
    () => localizePortraitTestPageHtml("<html><body>Missing close"),
    /closing body tag/
  );
});

console.log("Portrait test page internationalization tests passed.");
console.log("Ten languages, English default and RTL behavior verified.");
console.log("Secure page behavior and no-cost test safeguards verified.");
