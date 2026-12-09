
import assert from "node:assert/strict";

import {
  DEFAULT_LOCALE,
  getMessages,
  translate,
  createTranslator,
  getI18nConfig,
  getAvailableLanguages,
  resolveLocale,
  getTextDirection
} from "../src/i18n/index.js";

function test(name, callback) {
  try {
    callback();
    console.log(`PASS: ${name}`);
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

test("English is the default language", () => {
  assert.equal(DEFAULT_LOCALE, "en");
  assert.equal(resolveLocale(), "en");
});

test("English messages are available", () => {
  const messages = getMessages("en");

  assert.equal(
    messages.app.name,
    "Virtual Characters Studio"
  );

  assert.equal(
    messages.common.save,
    "Save"
  );
});

test("Nested translation keys work", () => {
  assert.equal(
    translate("en", "navigation.dashboard"),
    "Dashboard"
  );

  assert.equal(
    translate("en", "characters.create"),
    "Create character"
  );
});

test("Missing translations use English fallback", () => {
  assert.equal(
    translate("fa", "common.save"),
    "Save"
  );
});

test("Custom fallback is used for unknown keys", () => {
  assert.equal(
    translate("en", "unknown.key", "Custom fallback"),
    "Custom fallback"
  );
});

test("Unknown keys return their key when no fallback exists", () => {
  assert.equal(
    translate("en", "unknown.key"),
    "unknown.key"
  );
});

test("Invalid translation keys are handled safely", () => {
  assert.equal(translate("en", ""), "");
  assert.equal(translate("en", null), "");
  assert.equal(translate("en", 123), "");
});

test("Translator instances keep their selected locale", () => {
  const t = createTranslator("en");

  assert.equal(t("common.save"), "Save");
  assert.equal(t("navigation.characters"), "Characters");
});

test("Persian uses right-to-left direction", () => {
  assert.equal(getTextDirection("fa"), "rtl");
  assert.equal(getI18nConfig("fa").direction, "rtl");
});

test("Arabic uses right-to-left direction", () => {
  assert.equal(getTextDirection("ar"), "rtl");
  assert.equal(getI18nConfig("ar").direction, "rtl");
});

test("Other supported languages use left-to-right direction", () => {
  for (const locale of [
    "en", "es", "pt-BR", "de",
    "fr", "ru", "tr", "zh-CN"
  ]) {
    assert.equal(getTextDirection(locale), "ltr");
  }
});

test("Language configuration contains the expected information", () => {
  const config = getI18nConfig("tr");

  assert.equal(config.locale, "tr");
  assert.equal(config.language, "Turkish");
  assert.equal(config.nativeName, "Türkçe");
  assert.equal(config.direction, "ltr");
  assert.ok(config.messages);
});

test("Exactly ten languages are available", () => {
  const languages = getAvailableLanguages();

  assert.equal(languages.length, 10);

  assert.deepEqual(
    languages.map(language => language.code),
    [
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
    ]
  );
});

test("Regional language codes are resolved", () => {
  assert.equal(resolveLocale("pt"), "pt-BR");
  assert.equal(resolveLocale("zh"), "zh-CN");
  assert.equal(resolveLocale("tr-TR"), "tr");
  assert.equal(resolveLocale("fa-IR"), "fa");
});

test("Invalid locales safely fall back to English", () => {
  assert.equal(resolveLocale("unknown"), "en");
  assert.equal(resolveLocale(null), "en");
  assert.equal(resolveLocale(""), "en");
});

test("Locale names with underscores are normalized", () => {
  assert.equal(resolveLocale("pt_BR"), "pt-BR");
  assert.equal(resolveLocale("zh_CN"), "zh-CN");
});

test("Translation lookup does not access inherited properties", () => {
  assert.equal(
    translate("en", "__proto__.toString"),
    "__proto__.toString"
  );
});

console.log("\nAll internationalization engine tests passed.");
