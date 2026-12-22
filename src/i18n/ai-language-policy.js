import {
  SUPPORTED_LOCALES,
  isSupportedLocale,
  resolveLocale
} from "./locales.js";

export const AI_LANGUAGE_DEFAULTS = Object.freeze({
  owner_companion: "fa",
  customer_companion: "en",
  platform_agent: "en",
  platform_character: "en"
});

export const AI_SUPPORTED_LOCALES = Object.freeze(
  SUPPORTED_LOCALES.map(locale => locale.code)
);

/**
 * Resolve one independently-owned AI language preference.
 * No parent, owner, agent, or character locale is inherited implicitly.
 */
export function resolveAiLanguagePreference({ scope, locale } = {}) {
  const defaultLocale = AI_LANGUAGE_DEFAULTS[scope];

  if (!defaultLocale) {
    throw new Error("Unsupported AI language scope.");
  }

  const selectedLocale =
    typeof locale === "string" && isSupportedLocale(locale)
      ? resolveLocale(locale)
      : defaultLocale;

  return Object.freeze({
    scope,
    locale: selectedLocale,
    defaultLocale,
    supportedLocales: AI_SUPPORTED_LOCALES
  });
}
