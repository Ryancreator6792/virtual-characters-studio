
import en from "./messages/en.js";
import es from "./messages/es.js";
import ptBR from "./messages/pt-BR.js";
import de from "./messages/de.js";
import fr from "./messages/fr.js";
import ru from "./messages/ru.js";
import fa from "./messages/fa.js";
import ar from "./messages/ar.js";
import tr from "./messages/tr.js";
import zhCN from "./messages/zh-CN.js";

import {
  DEFAULT_LOCALE,
  resolveLocale,
  getLocaleConfig,
  getTextDirection,
  getSupportedLocales
} from "./locales.js";

const MESSAGE_CATALOGS = Object.freeze({
  en,
  es,
  "pt-BR": ptBR,
  de,
  fr,
  ru,
  fa,
  ar,
  tr,
  "zh-CN": zhCN
});

function readMessage(catalog, key) {
  if (
    !catalog ||
    typeof key !== "string" ||
    !key.trim()
  ) {
    return undefined;
  }

  const parts = key.split(".");
  let current = catalog;

  for (const part of parts) {
    if (
      !current ||
      typeof current !== "object" ||
      !Object.prototype.hasOwnProperty.call(current, part)
    ) {
      return undefined;
    }

    current = current[part];
  }

  return typeof current === "string" ? current : undefined;
}

export function getMessages(locale = DEFAULT_LOCALE) {
  const resolvedLocale = resolveLocale(locale);

  return MESSAGE_CATALOGS[resolvedLocale] || en;
}

export function translate(
  locale,
  key,
  fallback
) {
  const resolvedLocale = resolveLocale(locale);

  const localizedCatalog =
    MESSAGE_CATALOGS[resolvedLocale] || en;

  const localizedMessage = readMessage(
    localizedCatalog,
    key
  );

  if (localizedMessage !== undefined) {
    return localizedMessage;
  }

  const englishMessage = readMessage(en, key);

  if (englishMessage !== undefined) {
    return englishMessage;
  }

  if (typeof fallback === "string") {
    return fallback;
  }

  return typeof key === "string" ? key : "";
}

export function createTranslator(locale = DEFAULT_LOCALE) {
  const resolvedLocale = resolveLocale(locale);

  return function t(key, fallback) {
    return translate(resolvedLocale, key, fallback);
  };
}

export function getI18nConfig(locale = DEFAULT_LOCALE) {
  const resolvedLocale = resolveLocale(locale);
  const localeConfig = getLocaleConfig(resolvedLocale);

  return {
    locale: resolvedLocale,
    direction: getTextDirection(resolvedLocale),
    language: localeConfig.name,
    nativeName: localeConfig.nativeName,
    messages: getMessages(resolvedLocale)
  };
}

export function getAvailableLanguages() {
  return getSupportedLocales();
}

export {
  DEFAULT_LOCALE,
  resolveLocale,
  getLocaleConfig,
  getTextDirection
};
