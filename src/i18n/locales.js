
export const DEFAULT_LOCALE = "en";

export const SUPPORTED_LOCALES = Object.freeze([
  Object.freeze({
    code: "en",
    name: "English",
    nativeName: "English",
    direction: "ltr"
  }),
  Object.freeze({
    code: "es",
    name: "Spanish",
    nativeName: "Español",
    direction: "ltr"
  }),
  Object.freeze({
    code: "pt-BR",
    name: "Portuguese (Brazil)",
    nativeName: "Português (Brasil)",
    direction: "ltr"
  }),
  Object.freeze({
    code: "de",
    name: "German",
    nativeName: "Deutsch",
    direction: "ltr"
  }),
  Object.freeze({
    code: "fr",
    name: "French",
    nativeName: "Français",
    direction: "ltr"
  }),
  Object.freeze({
    code: "ru",
    name: "Russian",
    nativeName: "Русский",
    direction: "ltr"
  }),
  Object.freeze({
    code: "fa",
    name: "Persian",
    nativeName: "فارسی",
    direction: "rtl"
  }),
  Object.freeze({
    code: "ar",
    name: "Arabic",
    nativeName: "العربية",
    direction: "rtl"
  }),
  Object.freeze({
    code: "tr",
    name: "Turkish",
    nativeName: "Türkçe",
    direction: "ltr"
  }),
  Object.freeze({
    code: "zh-CN",
    name: "Chinese (Simplified)",
    nativeName: "简体中文",
    direction: "ltr"
  })
]);

const LOCALE_LOOKUP = new Map(
  SUPPORTED_LOCALES.map(locale => [
    locale.code.toLowerCase(),
    locale
  ])
);

const LANGUAGE_FALLBACKS = Object.freeze({
  pt: "pt-BR",
  zh: "zh-CN"
});

export function isSupportedLocale(locale) {
  if (typeof locale !== "string") {
    return false;
  }

  const normalized = locale.trim().replace(/_/g, "-").toLowerCase();

  return LOCALE_LOOKUP.has(normalized) ||
    Object.prototype.hasOwnProperty.call(
      LANGUAGE_FALLBACKS,
      normalized
    );
}

export function resolveLocale(locale) {
  if (typeof locale !== "string" || !locale.trim()) {
    return DEFAULT_LOCALE;
  }

  const normalized = locale
    .trim()
    .replace(/_/g, "-")
    .toLowerCase();

  const exactMatch = LOCALE_LOOKUP.get(normalized);

  if (exactMatch) {
    return exactMatch.code;
  }

  const baseLanguage = normalized.split("-")[0];

  const languageFallback = LANGUAGE_FALLBACKS[baseLanguage];

  if (languageFallback) {
    return languageFallback;
  }

  const baseMatch = LOCALE_LOOKUP.get(baseLanguage);

  return baseMatch ? baseMatch.code : DEFAULT_LOCALE;
}

export function getLocaleConfig(locale) {
  const resolvedLocale = resolveLocale(locale);

  return LOCALE_LOOKUP.get(resolvedLocale.toLowerCase());
}

export function getTextDirection(locale) {
  return getLocaleConfig(locale).direction;
}

export function getSupportedLocales() {
  return SUPPORTED_LOCALES.map(locale => ({ ...locale }));
}
