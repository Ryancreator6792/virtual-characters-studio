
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
  assert.equal(messages.app.name, "Virtual Characters Studio");
  assert.equal(messages.common.save, "Save");
});

test("Spanish messages are available", () => {
  const messages = getMessages("es");
  assert.equal(messages.app.tagline, "Crea, administra y desarrolla personajes virtuales.");
  assert.equal(messages.common.save, "Guardar");
  assert.equal(messages.navigation.dashboard, "Panel principal");
});

test("Spanish translations are used instead of English", () => {
  assert.equal(translate("es", "common.save"), "Guardar");
  assert.equal(translate("es", "common.cancel"), "Cancelar");
  assert.equal(translate("es", "characters.create"), "Crear personaje");
  assert.equal(translate("es", "navigation.characters"), "Personajes");
});

test("Spanish translator instances keep their selected locale", () => {
  const t = createTranslator("es");
  assert.equal(t("common.save"), "Guardar");
  assert.equal(t("navigation.dashboard"), "Panel principal");
});

test("Missing Spanish translations use English fallback", () => {
  assert.equal(translate("es", "common.save"), "Guardar");
  assert.equal(translate("es", "unknown.key"), "unknown.key");
  assert.equal(translate("es", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Brazilian Portuguese messages are available", () => {
  const messages = getMessages("pt-BR");
  assert.equal(messages.app.tagline, "Crie, gerencie e desenvolva personagens virtuais.");
  assert.equal(messages.common.save, "Salvar");
  assert.equal(messages.navigation.dashboard, "Painel principal");
});

test("Brazilian Portuguese translations are used instead of English", () => {
  assert.equal(translate("pt-BR", "common.save"), "Salvar");
  assert.equal(translate("pt-BR", "common.cancel"), "Cancelar");
  assert.equal(translate("pt-BR", "characters.create"), "Criar personagem");
  assert.equal(translate("pt-BR", "navigation.characters"), "Personagens");
});

test("Brazilian Portuguese translator instances keep their selected locale", () => {
  const t = createTranslator("pt-BR");
  assert.equal(t("common.save"), "Salvar");
  assert.equal(t("navigation.dashboard"), "Painel principal");
});

test("Brazilian Portuguese language configuration is correct", () => {
  const config = getI18nConfig("pt-BR");
  assert.equal(config.locale, "pt-BR");
  assert.equal(config.language, "Portuguese (Brazil)");
  assert.equal(config.nativeName, "Português (Brasil)");
  assert.equal(config.direction, "ltr");
  assert.equal(config.messages.common.save, "Salvar");
});

test("Portuguese locale aliases resolve to Brazilian Portuguese", () => {
  assert.equal(resolveLocale("pt"), "pt-BR");
  assert.equal(resolveLocale("pt_BR"), "pt-BR");
  assert.equal(resolveLocale("pt-br"), "pt-BR");
});

test("Missing Portuguese translations use English fallback", () => {
  assert.equal(translate("pt-BR", "unknown.key"), "unknown.key");
  assert.equal(translate("pt-BR", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("German messages are available", () => {
  const messages = getMessages("de");
  assert.equal(messages.app.tagline, "Erstelle, verwalte und entwickle virtuelle Charaktere.");
  assert.equal(messages.common.save, "Speichern");
  assert.equal(messages.navigation.dashboard, "Übersicht");
});

test("German translations are used instead of English", () => {
  assert.equal(translate("de", "common.save"), "Speichern");
  assert.equal(translate("de", "common.cancel"), "Abbrechen");
  assert.equal(translate("de", "characters.create"), "Charakter erstellen");
  assert.equal(translate("de", "navigation.characters"), "Charaktere");
});

test("German translator instances keep their selected locale", () => {
  const t = createTranslator("de");
  assert.equal(t("common.save"), "Speichern");
  assert.equal(t("navigation.dashboard"), "Übersicht");
});

test("German language configuration is correct", () => {
  const config = getI18nConfig("de");
  assert.equal(config.locale, "de");
  assert.equal(config.language, "German");
  assert.equal(config.nativeName, "Deutsch");
  assert.equal(config.direction, "ltr");
  assert.equal(config.messages.common.save, "Speichern");
});

test("Missing German translations use English fallback", () => {
  assert.equal(translate("de", "unknown.key"), "unknown.key");
  assert.equal(translate("de", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("French messages are available", () => {
  const messages = getMessages("fr");
  assert.equal(messages.app.tagline, "Créez, gérez et développez des personnages virtuels.");
  assert.equal(messages.common.save, "Enregistrer");
  assert.equal(messages.navigation.dashboard, "Tableau de bord");
});

test("French translations are used instead of English", () => {
  assert.equal(translate("fr", "common.save"), "Enregistrer");
  assert.equal(translate("fr", "common.cancel"), "Annuler");
  assert.equal(translate("fr", "characters.create"), "Créer un personnage");
  assert.equal(translate("fr", "navigation.characters"), "Personnages");
});

test("French translator instances keep their selected locale", () => {
  const t = createTranslator("fr");
  assert.equal(t("common.save"), "Enregistrer");
  assert.equal(t("navigation.dashboard"), "Tableau de bord");
});

test("French language configuration is correct", () => {
  const config = getI18nConfig("fr");
  assert.equal(config.locale, "fr");
  assert.equal(config.language, "French");
  assert.equal(config.nativeName, "Français");
  assert.equal(config.direction, "ltr");
  assert.equal(config.messages.common.save, "Enregistrer");
});

test("Missing French translations use English fallback", () => {
  assert.equal(translate("fr", "unknown.key"), "unknown.key");
  assert.equal(translate("fr", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Russian messages are available", () => {
  const messages = getMessages("ru");
  assert.equal(messages.app.tagline, "Создавайте, управляйте и развивайте виртуальных персонажей.");
  assert.equal(messages.common.save, "Сохранить");
  assert.equal(messages.navigation.dashboard, "Панель управления");
});

test("Russian translations are used instead of English", () => {
  assert.equal(translate("ru", "common.save"), "Сохранить");
  assert.equal(translate("ru", "common.cancel"), "Отмена");
  assert.equal(translate("ru", "characters.create"), "Создать персонажа");
  assert.equal(translate("ru", "navigation.characters"), "Персонажи");
});

test("Russian translator instances keep their selected locale", () => {
  const t = createTranslator("ru");
  assert.equal(t("common.save"), "Сохранить");
  assert.equal(t("navigation.dashboard"), "Панель управления");
});

test("Russian language configuration is correct", () => {
  const config = getI18nConfig("ru");
  assert.equal(config.locale, "ru");
  assert.equal(config.language, "Russian");
  assert.equal(config.nativeName, "Русский");
  assert.equal(config.direction, "ltr");
  assert.equal(config.messages.common.save, "Сохранить");
});

test("Missing Russian translations use English fallback", () => {
  assert.equal(translate("ru", "unknown.key"), "unknown.key");
  assert.equal(translate("ru", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Persian messages are available", () => {
  const messages = getMessages("fa");
  assert.equal(messages.app.tagline, "شخصیت‌های مجازی را بسازید، مدیریت کنید و گسترش دهید.");
  assert.equal(messages.common.save, "نگه‌داری");
  assert.equal(messages.navigation.dashboard, "پیشخوان");
});

test("Persian translations are used instead of English", () => {
  assert.equal(translate("fa", "common.save"), "نگه‌داری");
  assert.equal(translate("fa", "common.cancel"), "بازگشت");
  assert.equal(translate("fa", "characters.create"), "ساخت شخصیت");
  assert.equal(translate("fa", "navigation.characters"), "شخصیت‌ها");
});

test("Persian translator instances keep their selected locale", () => {
  const t = createTranslator("fa");
  assert.equal(t("common.save"), "نگه‌داری");
  assert.equal(t("navigation.dashboard"), "پیشخوان");
});

test("Persian language configuration is correct", () => {
  const config = getI18nConfig("fa");
  assert.equal(config.locale, "fa");
  assert.equal(config.language, "Persian");
  assert.equal(config.nativeName, "فارسی");
  assert.equal(config.direction, "rtl");
  assert.equal(config.messages.common.save, "نگه‌داری");
});

test("Missing Persian translations use English fallback", () => {
  assert.equal(translate("fa", "unknown.key"), "unknown.key");
  assert.equal(translate("fa", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Arabic messages are available", () => {
  const messages = getMessages("ar");
  assert.equal(messages.app.name, "Virtual Characters Studio");
  assert.equal(messages.common.save, "حفظ");
  assert.equal(messages.common.cancel, "إلغاء");
  assert.equal(messages.navigation.dashboard, "لوحة التحكم");
});

test("Arabic translations are used instead of English", () => {
  assert.equal(translate("ar", "common.save"), "حفظ");
  assert.equal(translate("ar", "common.cancel"), "إلغاء");
  assert.equal(translate("ar", "characters.create"), "إنشاء شخصية");
  assert.equal(translate("ar", "navigation.characters"), "الشخصيات");
});

test("Arabic translator instances keep their selected locale", () => {
  const t = createTranslator("ar");
  assert.equal(t("common.save"), "حفظ");
  assert.equal(t("navigation.dashboard"), "لوحة التحكم");
});

test("Arabic language configuration is correct", () => {
  const config = getI18nConfig("ar");
  assert.equal(config.locale, "ar");
  assert.equal(config.language, "Arabic");
  assert.equal(config.nativeName, "العربية");
  assert.equal(config.direction, "rtl");
  assert.equal(config.messages.common.save, "حفظ");
});

test("Missing Arabic translations use English fallback", () => {
  assert.equal(translate("ar", "unknown.key"), "unknown.key");
  assert.equal(translate("ar", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Turkish messages are available", () => {
  const messages = getMessages("tr");
  assert.equal(messages.app.tagline, "Sanal karakterler oluşturun, yönetin ve geliştirin.");
  assert.equal(messages.common.save, "Kaydet");
  assert.equal(messages.navigation.dashboard, "Kontrol Paneli");
});

test("Turkish translations are used instead of English", () => {
  assert.equal(translate("tr", "common.save"), "Kaydet");
  assert.equal(translate("tr", "common.cancel"), "İptal");
  assert.equal(translate("tr", "characters.create"), "Karakter Oluştur");
  assert.equal(translate("tr", "navigation.characters"), "Karakterler");
});

test("Turkish translator instances keep their selected locale", () => {
  const t = createTranslator("tr");
  assert.equal(t("common.save"), "Kaydet");
  assert.equal(t("navigation.dashboard"), "Kontrol Paneli");
});

test("Turkish language configuration is correct", () => {
  const config = getI18nConfig("tr");
  assert.equal(config.locale, "tr");
  assert.equal(config.language, "Turkish");
  assert.equal(config.nativeName, "Türkçe");
  assert.equal(config.direction, "ltr");
  assert.equal(config.messages.common.save, "Kaydet");
});

test("Missing Turkish translations use English fallback", () => {
  assert.equal(translate("tr", "unknown.key"), "unknown.key");
  assert.equal(translate("tr", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Simplified Chinese messages are available", () => {
  const messages = getMessages("zh-CN");
  assert.equal(messages.app.name, "Virtual Characters Studio");
  assert.equal(messages.common.save, "保存");
  assert.equal(messages.common.cancel, "取消");
  assert.equal(messages.navigation.dashboard, "控制面板");
  assert.equal(messages.characters.create, "创建角色");
});

test("Simplified Chinese translations are used instead of English", () => {
  assert.equal(translate("zh-CN", "common.save"), "保存");
  assert.equal(translate("zh-CN", "common.cancel"), "取消");
  assert.equal(translate("zh-CN", "characters.create"), "创建角色");
  assert.equal(translate("zh-CN", "navigation.characters"), "角色");
});

test("Simplified Chinese translator instances keep their selected locale", () => {
  const t = createTranslator("zh-CN");
  assert.equal(t("common.save"), "保存");
  assert.equal(t("navigation.dashboard"), "控制面板");
});

test("Simplified Chinese language configuration is correct", () => {
  const config = getI18nConfig("zh-CN");
  assert.equal(config.locale, "zh-CN");
  assert.equal(config.language, "Chinese (Simplified)");
  assert.equal(config.nativeName, "简体中文");
  assert.equal(config.direction, "ltr");
  assert.equal(config.messages.common.save, "保存");
});

test("Missing Simplified Chinese translations use English fallback", () => {
  assert.equal(translate("zh-CN", "unknown.key"), "unknown.key");
  assert.equal(translate("zh-CN", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Nested English translation keys work", () => {
  assert.equal(translate("en", "navigation.dashboard"), "Dashboard");
  assert.equal(translate("en", "characters.create"), "Create character");
});

test("Custom fallback is used for unknown keys", () => {
  assert.equal(translate("en", "unknown.key", "Custom fallback"), "Custom fallback");
});

test("Unknown keys return their key when no fallback exists", () => {
  assert.equal(translate("en", "unknown.key"), "unknown.key");
});

test("Invalid translation keys are handled safely", () => {
  assert.equal(translate("en", ""), "");
  assert.equal(translate("en", null), "");
  assert.equal(translate("en", 123), "");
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
  for (const locale of ["en", "es", "pt-BR", "de", "fr", "ru", "tr", "zh-CN"]) {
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

test("Spanish language configuration is correct", () => {
  const config = getI18nConfig("es");
  assert.equal(config.locale, "es");
  assert.equal(config.language, "Spanish");
  assert.equal(config.nativeName, "Español");
  assert.equal(config.direction, "ltr");
  assert.equal(config.messages.common.save, "Guardar");
});

test("Exactly ten languages are available", () => {
  const languages = getAvailableLanguages();
  assert.equal(languages.length, 10);

  assert.deepEqual(
    languages.map(language => language.code),
    ["en", "es", "pt-BR", "de", "fr", "ru", "fa", "ar", "tr", "zh-CN"]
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
  assert.equal(translate("en", "__proto__.toString"), "__proto__.toString");
});

console.log("\nAll internationalization engine tests passed.");
