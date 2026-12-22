
import assert from "node:assert/strict";

import {
  getBrowserI18nData,
  serializeBrowserI18nData
} from "../src/i18n/browser.js";

function test(name, callback) {
  try {
    callback();
    console.log(`PASS: ${name}`);
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

test("Browser language data uses English by default", () => {
  const data = getBrowserI18nData();

  assert.equal(data.defaultLocale, "en");
});

test("Browser data contains exactly ten supported languages", () => {
  const data = getBrowserI18nData();

  assert.equal(data.languages.length, 10);

  assert.deepEqual(
    data.languages.map(language => language.code),
    ["en", "es", "pt-BR", "de", "fr", "ru", "fa", "ar", "tr", "zh-CN"]
  );
});

test("Every language has a native name and direction", () => {
  const data = getBrowserI18nData();

  for (const language of data.languages) {
    assert.ok(language.name);
    assert.ok(language.nativeName);
    assert.ok(["ltr", "rtl"].includes(language.direction));
  }
});

test("Persian and Arabic use right-to-left direction", () => {
  const data = getBrowserI18nData();

  const persian = data.languages.find(language => language.code === "fa");
  const arabic = data.languages.find(language => language.code === "ar");

  assert.equal(persian.direction, "rtl");
  assert.equal(arabic.direction, "rtl");
});

test("All other languages use left-to-right direction", () => {
  const data = getBrowserI18nData();

  const leftToRight = data.languages.filter(
    language => !["fa", "ar"].includes(language.code)
  );

  assert.equal(leftToRight.length, 8);

  for (const language of leftToRight) {
    assert.equal(language.direction, "ltr");
  }
});

test("Every supported language has a message catalog", () => {
  const data = getBrowserI18nData();

  for (const language of data.languages) {
    assert.ok(data.messages[language.code]);
    assert.equal(typeof data.messages[language.code], "object");
    assert.ok(data.messages[language.code].common);
    assert.ok(data.messages[language.code].app);
  }
});

test("Browser data includes the expected translations", () => {
  const data = getBrowserI18nData();

  assert.equal(data.messages.en.common.save, "Save");
  assert.equal(data.messages.es.common.save, "Guardar");
  assert.equal(data.messages["pt-BR"].common.save, "Salvar");
  assert.equal(data.messages.de.common.save, "Speichern");
  assert.equal(data.messages.fr.common.save, "Enregistrer");
  assert.equal(data.messages.ru.common.save, "Сохранить");
  assert.equal(data.messages.fa.common.save, "نگه‌داری");
  assert.equal(data.messages.ar.common.save, "حفظ");
  assert.equal(data.messages.tr.common.save, "Kaydet");
  assert.equal(data.messages["zh-CN"].common.save, "保存");
});

test("Serialized browser data can be parsed as JSON", () => {
  const serialized = serializeBrowserI18nData();
  const parsed = JSON.parse(serialized);

  assert.equal(parsed.defaultLocale, "en");
  assert.equal(parsed.languages.length, 10);
  assert.ok(parsed.messages.en);
});

test("Serialized browser data escapes HTML-sensitive characters", () => {
  const serialized = serializeBrowserI18nData();

  assert.equal(serialized.includes("<"), false);
  assert.equal(serialized.includes(">"), false);
  assert.equal(serialized.includes("&"), false);
});

console.log("\nAll browser internationalization tests passed.");
