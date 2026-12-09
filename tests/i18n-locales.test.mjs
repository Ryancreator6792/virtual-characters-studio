
import test from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  isSupportedLocale,
  resolveLocale,
  getLocaleConfig,
  getTextDirection,
  getSupportedLocales
} from "../src/i18n/locales.js";

test("uses English as the default locale", () => {
  assert.equal(DEFAULT_LOCALE, "en");
  assert.equal(resolveLocale(null), "en");
  assert.equal(resolveLocale(undefined), "en");
  assert.equal(resolveLocale(""), "en");
});

test("registers exactly ten supported locales", () => {
  const codes = SUPPORTED_LOCALES.map(locale => locale.code);

  assert.deepEqual(codes, [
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
  ]);

  assert.equal(SUPPORTED_LOCALES.length, 10);
});

test("provides complete configuration for every locale", () => {
  for (const locale of SUPPORTED_LOCALES) {
    assert.ok(locale.name);
    assert.ok(locale.nativeName);
    assert.ok(["ltr", "rtl"].includes(locale.direction));
  }
});

test("uses right-to-left direction for Persian and Arabic only", () => {
  assert.equal(getTextDirection("fa"), "rtl");
  assert.equal(getTextDirection("ar"), "rtl");

  for (const code of [
    "en",
    "es",
    "pt-BR",
    "de",
    "fr",
    "ru",
    "tr",
    "zh-CN"
  ]) {
    assert.equal(getTextDirection(code), "ltr");
  }
});

test("recognizes supported locale codes without case sensitivity", () => {
  for (const code of [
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
  ]) {
    assert.equal(isSupportedLocale(code), true);
    assert.equal(isSupportedLocale(code.toUpperCase()), true);
  }

  assert.equal(isSupportedLocale("pt"), true);
  assert.equal(isSupportedLocale("zh"), true);
  assert.equal(isSupportedLocale("unknown"), false);
});

test("normalizes locale separators and letter case", () => {
  assert.equal(resolveLocale("pt_br"), "pt-BR");
  assert.equal(resolveLocale("PT-BR"), "pt-BR");
  assert.equal(resolveLocale("FA"), "fa");
  assert.equal(resolveLocale("AR"), "ar");
  assert.equal(resolveLocale("TR"), "tr");
  assert.equal(resolveLocale("ZH-cn"), "zh-CN");
});

test("uses Brazilian Portuguese as the fallback for Portuguese variants", () => {
  assert.equal(resolveLocale("pt"), "pt-BR");
  assert.equal(resolveLocale("pt-PT"), "pt-BR");
  assert.equal(resolveLocale("pt-AO"), "pt-BR");
});

test("uses Simplified Chinese as the fallback for Chinese variants", () => {
  assert.equal(resolveLocale("zh"), "zh-CN");
  assert.equal(resolveLocale("zh-TW"), "zh-CN");
  assert.equal(resolveLocale("zh-Hans"), "zh-CN");
});

test("uses the base language for regional variants", () => {
  assert.equal(resolveLocale("en-US"), "en");
  assert.equal(resolveLocale("en-GB"), "en");
  assert.equal(resolveLocale("es-MX"), "es");
  assert.equal(resolveLocale("de-AT"), "de");
  assert.equal(resolveLocale("fr-CA"), "fr");
  assert.equal(resolveLocale("ru-RU"), "ru");
  assert.equal(resolveLocale("fa-IR"), "fa");
  assert.equal(resolveLocale("ar-SA"), "ar");
  assert.equal(resolveLocale("tr-TR"), "tr");
});

test("falls back to English for unsupported languages", () => {
  assert.equal(resolveLocale("ja"), "en");
  assert.equal(resolveLocale("ko"), "en");
  assert.equal(resolveLocale("unknown"), "en");
});

test("handles invalid locale input safely", () => {
  for (const value of [null, undefined, 123, {}, [], true]) {
    assert.equal(resolveLocale(value), "en");
    assert.equal(isSupportedLocale(value), false);
  }
});

test("returns the correct locale configuration", () => {
  assert.equal(getLocaleConfig("fa").code, "fa");
  assert.equal(getLocaleConfig("fa").direction, "rtl");

  assert.equal(getLocaleConfig("ar").code, "ar");
  assert.equal(getLocaleConfig("ar").direction, "rtl");

  assert.equal(getLocaleConfig("en-US").code, "en");
  assert.equal(getLocaleConfig("pt-PT").code, "pt-BR");
  assert.equal(getLocaleConfig("zh-TW").code, "zh-CN");
  assert.equal(getLocaleConfig("unknown").code, "en");
});

test("returns a separate copy of the supported locale list", () => {
  const first = getSupportedLocales();
  const second = getSupportedLocales();

  assert.notEqual(first, second);
  assert.deepEqual(first, second);

  first[0].name = "Changed";

  assert.equal(getLocaleConfig("en").name, "English");
});

test("keeps the original locale registry protected from changes", () => {
  assert.equal(Object.isFrozen(SUPPORTED_LOCALES), true);

  for (const locale of SUPPORTED_LOCALES) {
    assert.equal(Object.isFrozen(locale), true);
  }
});

console.log("Internationalization locale tests passed.");
console.log("All ten locale checks completed.");
console.log("Text direction and fallback checks completed.");
