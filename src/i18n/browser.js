
import { SUPPORTED_LOCALES, DEFAULT_LOCALE } from "./locales.js";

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

export function getBrowserI18nData() {
  const languages = SUPPORTED_LOCALES.map(locale => ({
    code: locale.code,
    name: locale.name,
    nativeName: locale.nativeName,
    direction: locale.direction
  }));

  const messages = Object.fromEntries(
    languages.map(language => [
      language.code,
      MESSAGE_CATALOGS[language.code] || en
    ])
  );

  return {
    defaultLocale: DEFAULT_LOCALE,
    languages,
    messages
  };
}

export function serializeBrowserI18nData() {
  return JSON.stringify(getBrowserI18nData())
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}
