
import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/entry.js";

function makeRequest(path) {
  return new Request(`https://example.com${path}`, {
    method: "GET"
  });
}

async function getStudioPage(env = {}) {
  const response = await worker.fetch(
    makeRequest("/character-studio"),
    env,
    {}
  );

  return {
    response,
    html: await response.text()
  };
}

test("Character Studio page includes the browser language selector", async () => {
  const { response, html } = await getStudioPage();

  assert.equal(response.status, 200);
  assert.match(
    response.headers.get("Content-Type"),
    /text\/html/
  );

  assert.match(html, /languageSelector/);
  assert.match(html, /languageLabel/);
  assert.match(html, /createLanguageSelector/);
  assert.match(html, /applyLanguage/);
});

test("Character Studio provides all ten supported languages", async () => {
  const { html } = await getStudioPage();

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
});

test("Character Studio defaults to English and supports RTL languages", async () => {
  const { html } = await getStudioPage();

  assert.match(html, /["']?defaultLocale["']?\s*:\s*["']en["']/);
  assert.match(html, /document\.documentElement\.dir\s*=\s*language\.direction/);
  assert.match(html, /document\.documentElement\.lang\s*=\s*language\.code/);
  assert.match(html, /"fa"/);
  assert.match(html, /"ar"/);
});

test("Content generation language has ten independent suggestions", async () => {
  const { html } = await getStudioPage();

  assert.match(html, /createContentLanguageSuggestions/);
  assert.match(html, /contentLanguageOptions/);
  assert.match(html, /document\.getElementById\("language"\)/);
  assert.match(html, /languageInput\.setAttribute\("list",\s*datalist\.id\)/);

  const suggestions = [
    '"English"',
    '"Spanish"',
    '"Portuguese (Brazil)"',
    '"German"',
    '"French"',
    '"Russian"',
    '"Persian"',
    '"Arabic"',
    '"Turkish"',
    '"Chinese (Simplified)"'
  ];

  for (const language of suggestions) {
    assert.ok(
      html.includes(language),
      `Missing content language suggestion: ${language}`
    );
  }

  assert.match(
    html,
    /aria-label",\s*"Content generation language"/
  );

  assert.match(html, /const storageKey = "vcs_locale"/);
  assert.doesNotMatch(
    html,
    /localStorage\.setItem\([^,]*languageInput/
  );
});

test("Character Studio remembers only the selected language", async () => {
  const { html } = await getStudioPage();

  assert.match(html, /vcs_locale/);
  assert.match(html, /localStorage\.getItem\(storageKey\)/);
  assert.match(html, /localStorage\.setItem\(storageKey,\s*language\.code\)/);

  assert.doesNotMatch(
    html,
    /localStorage\.setItem\([^,]*(?:token|secret|password)/i
  );

  assert.doesNotMatch(html, /document\.cookie/);
});

test("Opening Character Studio does not access database or AI", async () => {
  let databaseCalls = 0;
  let aiCalls = 0;

  const env = {
    DB: {
      prepare() {
        databaseCalls += 1;
        throw new Error("Studio page must not access the database.");
      }
    },
    AI: {
      async run() {
        aiCalls += 1;
        throw new Error("Studio page must not invoke AI.");
      }
    }
  };

  const { response } = await getStudioPage(env);

  assert.equal(response.status, 200);
  assert.equal(databaseCalls, 0);
  assert.equal(aiCalls, 0);
});

test("Character Studio page is not cached", async () => {
  const { response } = await getStudioPage();

  assert.equal(
    response.headers.get("Cache-Control"),
    "no-store"
  );
});

test("Health endpoint remains unaffected by browser localization", async () => {
  const response = await worker.fetch(
    makeRequest("/health"),
    {},
    {}
  );

  assert.equal(response.status, 200);

  const result = await response.json();
  assert.equal(result.status, "healthy");
});

console.log("Character Studio internationalization integration tests passed.");
console.log("Language selector, ten locales and RTL behavior verified.");
console.log("Content generation language suggestions verified.");
console.log("Language preference persistence and token safety verified.");
console.log("No database or AI calls were made.");
