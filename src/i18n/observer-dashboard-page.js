
import {
  OBSERVER_DASHBOARD_MESSAGES
} from "./observer-dashboard.js";

const LOCALE_OPTIONS = [
  ["en", "English"],
  ["es", "Español"],
  ["pt-BR", "Português (Brasil)"],
  ["de", "Deutsch"],
  ["fr", "Français"],
  ["ru", "Русский"],
  ["fa", "فارسی"],
  ["ar", "العربية"],
  ["tr", "Türkçe"],
  ["zh-CN", "简体中文"]
];

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function createObserverDashboardLocalizationScript() {
  const catalogs = escapeScriptJson(
    OBSERVER_DASHBOARD_MESSAGES
  );

  const options = escapeScriptJson(LOCALE_OPTIONS);

  return `
<script>
(() => {
  "use strict";

  const catalogs = ${catalogs};
  const options = ${options};
  const defaultLocale = "en";
  const storageKey = "vcs_locale";
  const rtlLocales = new Set(["fa", "ar"]);

  function getSavedLocale() {
    try {
      const saved = localStorage.getItem(storageKey);
      return catalogs[saved] ? saved : defaultLocale;
    } catch {
      return defaultLocale;
    }
  }

  let currentLocale = getSavedLocale();

  function getMessages(locale) {
    return catalogs[locale] || catalogs[defaultLocale];
  }

  function buildTranslationMap(locale) {
    const source = catalogs.fa;
    const target = getMessages(locale);
    const map = new Map();

    for (const key of Object.keys(source)) {
      const original = source[key];
      const translated = target[key];

      if (
        typeof original === "string" &&
        typeof translated === "string" &&
        original.trim()
      ) {
        map.set(original.trim(), translated);
      }
    }

    return map;
  }

  function translateTextNode(node, map) {
    if (!node || node.nodeType !== Node.TEXT_NODE) {
      return;
    }

    const original = node.nodeValue;
    const trimmed = original.trim();

    if (!trimmed || !map.has(trimmed)) {
      return;
    }

    const translated = map.get(trimmed);
    const start = original.match(/^\\s*/)?.[0] || "";
    const end = original.match(/\\s*$/)?.[0] || "";

    node.nodeValue = start + translated + end;
  }

  function translateAttributes(root, map) {
    const elements = [];

    if (root.nodeType === Node.ELEMENT_NODE) {
      elements.push(root);
    }

    if (root.querySelectorAll) {
      elements.push(...root.querySelectorAll(
        "[placeholder], [aria-label], [title]"
      ));
    }

    for (const element of elements) {
      for (const attribute of [
        "placeholder",
        "aria-label",
        "title"
      ]) {
        if (!element.hasAttribute(attribute)) {
          continue;
        }

        const original = element.getAttribute(attribute).trim();

        if (map.has(original)) {
          element.setAttribute(attribute, map.get(original));
        }
      }
    }
  }

  function translateTree(root, map) {
    if (!root) return;

    if (root.nodeType === Node.TEXT_NODE) {
      translateTextNode(root, map);
      return;
    }

    if (root.nodeType !== Node.ELEMENT_NODE &&
        root.nodeType !== Node.DOCUMENT_NODE) {
      return;
    }

    translateAttributes(root, map);

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT
    );

    const nodes = [];
    let node;

    while ((node = walker.nextNode())) {
      nodes.push(node);
    }

    for (const textNode of nodes) {
      translateTextNode(textNode, map);
    }
  }

  function createLanguageSelector() {
    if (document.getElementById("observerLanguage")) {
      return;
    }

    const main = document.querySelector("main");
    if (!main) return;

    const panel = document.createElement("section");
    panel.className = "panel";
    panel.id = "observerLanguagePanel";

    const label = document.createElement("label");
    label.htmlFor = "observerLanguage";
    label.textContent = "Language";

    const select = document.createElement("select");
    select.id = "observerLanguage";
    select.name = "observerLanguage";
    select.style.cssText =
      "width:100%;padding:12px;border-radius:9px;" +
      "background:#0b1020;color:white;border:1px solid #344362;" +
      "font-size:15px;margin-top:10px;";

    for (const [code, name] of options) {
      const option = document.createElement("option");
      option.value = code;
      option.textContent = name;
      select.appendChild(option);
    }

    select.value = currentLocale;
    select.addEventListener("change", () => {
      applyLocale(select.value);
    });

    panel.append(label, select);
    main.insertBefore(panel, main.firstChild);
  }

  function applyLocale(locale) {
    currentLocale = catalogs[locale] ? locale : defaultLocale;

    const map = buildTranslationMap(currentLocale);

    document.documentElement.lang = currentLocale;
    document.documentElement.dir =
      rtlLocales.has(currentLocale) ? "rtl" : "ltr";

    try {
      localStorage.setItem(storageKey, currentLocale);
    } catch {
      // Language selection still works for this page session.
    }

    const selector = document.getElementById("observerLanguage");

    if (selector && selector.value !== currentLocale) {
      selector.value = currentLocale;
    }

    translateTree(document.body, map);

    document.title =
      getMessages(currentLocale).title +
      " | Virtual Characters Studio";
  }

  function initialize() {
    createLanguageSelector();
    applyLocale(currentLocale);

    const observer = new MutationObserver(records => {
      const map = buildTranslationMap(currentLocale);

      for (const record of records) {
        if (record.type === "characterData") {
          translateTextNode(record.target, map);
          continue;
        }

        for (const node of record.addedNodes) {
          translateTree(node, map);
        }
      }
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });

    window.addEventListener("storage", event => {
      if (event.key === storageKey && catalogs[event.newValue]) {
        applyLocale(event.newValue);
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, {
      once: true
    });
  } else {
    initialize();
  }
})();
</script>`;
}

export function localizeObserverDashboardHtml(html) {
  if (typeof html !== "string") {
    throw new TypeError("Dashboard HTML must be a string.");
  }

  const script = createObserverDashboardLocalizationScript();

  if (html.includes("</body>")) {
    return html.replace("</body>", script + "\n</body>");
  }

  return html + script;
}
