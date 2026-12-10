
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

const PAGE_ALIASES = [
  ["گزارش زنده و فقط‌خواندنی سیستم Virtual Characters Studio", "subtitle"],
  ["توکن مدیر (ADMIN_API_TOKEN)", "token"],
  ["توکن امنیتی را وارد کن", "tokenPlaceholder"],
  ["دریافت گزارش سیستم", "refresh"],
  ["توکن در مرورگر ذخیره نمی‌شود و فقط برای درخواست فعلی استفاده می‌شود.", "tokenNotice"],
  ["وضعیت سیستم", "systemStatus"],
  ["کل ایجنت‌ها", "totalAgents"],
  ["ایجنت‌های فعال", "activeAgents"],
  ["کل وظایف", "totalTasks"],
  ["وظایف تکرارشده", "retriedTasks"],
  ["وظایف معطل‌مانده", "staleTasks"],
  ["هشدارها", "warnings"],
  ["وضعیت ایجنت‌ها", "agents"],
  ["صف وظایف", "taskQueue"],
  ["جزئیات وظایف معطل‌مانده", "staleDetails"],
  ["وظیفه در صف بیش از ۲۴ ساعت یا وظیفه در حال اجرا بیش از ۳۰ دقیقه، در این بخش نمایش داده می‌شود. این گزارش فقط‌خواندنی است.", "staleExplanation"],
  ["کارنامه عملکرد ایجنت‌ها", "performance"],
  ["آمار تجمیعی وظایف، نرخ موفقیت، نرخ شکست و میانگین زمان انجام کار. این بخش فقط گزارش می‌دهد و هیچ وظیفه‌ای را اجرا یا تغییر نمی‌دهد.", "performanceExplanation"],
  ["کل وظایف ثبت‌شده", "total"],
  ["وظایف موفق", "completedTasks"],
  ["وظایف ناموفق", "failedTasks"],
  ["نرخ موفقیت کل", "successRate"],
  ["نرخ شکست کل", "failureRate"],
  ["وظایف در صف", "queuedTasks"],
  ["وظایف در حال اجرا", "processingTasks"],
  ["تعداد ایجنت‌های دارای سابقه", "agentsWithHistory"],
  ["رتبه‌بندی و ارزیابی ایجنت‌ها", "ranking"],
  ["رتبه‌بندی بر پایه نرخ موفقیت، تلاش مجدد و وظایف معطل‌مانده محاسبه می‌شود. حداقل ۵ وظیفه تکمیل‌شده یا ناموفق برای دریافت رتبه لازم است. این ارزیابی فقط‌خواندنی است و هیچ سطح دسترسی یا تنظیمی را تغییر نمی‌دهد.", "rankingExplanation"],
  ["ایجنت‌های ارزیابی‌شده", "evaluatedAgents"],
  ["ایجنت‌های برتر", "topAgents"],
  ["ایجنت‌های عادی", "regularAgents"],
  ["نیازمند بازبینی", "needsReview"],
  ["داده ناکافی", "insufficientData"],
  ["بررسی‌های سلامت", "healthChecks"],
  ["یافته‌ها و هشدارها", "findings"],
  ["گزارش خام", "rawReport"],
  ["ابتدا توکن مدیر را وارد کن.", "enterToken"],
  ["در حال دریافت گزارش امن...", "loading"],
  ["گزارش با موفقیت دریافت شد.", "loaded"],
  ["موردی برای نمایش وجود ندارد.", "noItems"],
  ["در حال حاضر جزئیات وظیفه معطل‌مانده‌ای برای نمایش وجود ندارد.", "noStale"],
  ["اطلاعات عملکرد ایجنت‌ها در دسترس نیست.", "noPerformance"],
  ["هنوز سابقه‌ای برای نمایش عملکرد ایجنت‌ها ثبت نشده است.", "noHistory"],
  ["هنوز داده‌ای برای رتبه‌بندی ایجنت‌ها وجود ندارد.", "noRanking"],
  ["دلیل بازبینی ثبت نشده است.", "noReviewReason"],
  ["نامشخص", "unknown"],
  ["ثبت نشده", "recorded"],
  ["داده کافی نیست", "insufficient"],
  ["توکن مدیر معتبر نیست.", "invalidToken"],
  ["وظیفه شماره ", "taskNumber"],
  ["شناسه ایجنت", "agentId"],
  ["نوع وظیفه", "taskType"],
  ["زمان ایجاد", "createdAt"],
  ["زمان آغاز اجرا", "startedAt"],
  ["از چه زمانی معطل است", "staleSince"],
  ["بخش: ", "department"],
  ["سطح اختیار: ", "autonomy"],
  ["قابلیت‌ها: ", "capabilities"],
  ["فعال", "active"],
  ["غیرفعال", "inactive"],
  ["تعداد: ", "count"],
  ["تلاش مجدد: ", "retries"],
  ["وظایف معطل‌مانده: ", "staleTasks"],
  ["ثانیه", "seconds"],
  ["دقیقه و ", "minutes"],
  ["عملکرد قابل قبول", "solid"],
  ["بدون رتبه", "unranked"],
  ["رتبه ", "rank"],
  ["ایجنت برتر", "topPerformer"],
  ["در صف", "queued"],
  ["در حال اجرا", "processing"],
  ["ناموفق", "failedStatus"]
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
  const catalogs = escapeScriptJson(OBSERVER_DASHBOARD_MESSAGES);
  const options = escapeScriptJson(LOCALE_OPTIONS);
  const aliases = escapeScriptJson(PAGE_ALIASES);

  return `
<script>
(() => {
  "use strict";

  const catalogs = ${catalogs};
  const options = ${options};
  const aliases = ${aliases};
  const defaultLocale = "en";
  const rtlLocales = new Set(["fa", "ar"]);

  const originalText = new WeakMap();
  const originalAttributes = new WeakMap();

  function getInitialLocale() {
    try {
      const params = new URLSearchParams(window.location.search);
      const requested = params.get("lang");
      return catalogs[requested] ? requested : defaultLocale;
    } catch {
      return defaultLocale;
    }
  }

  let currentLocale = getInitialLocale();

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

    for (const [original, key] of aliases) {
      if (typeof target[key] === "string") {
        map.set(original, target[key]);
      }
    }

    return map;
  }

  function translateValue(value, map) {
    const trimmed = String(value ?? "").trim();

    if (!trimmed) return value;

    if (map.has(trimmed)) {
      const translated = map.get(trimmed);
      const start = String(value).match(/^\\s*/)?.[0] || "";
      const end = String(value).match(/\\s*$/)?.[0] || "";
      return start + translated + end;
    }

    for (const [source, key] of aliases) {
      if (
        source.endsWith(" ") &&
        trimmed.startsWith(source.trimEnd()) &&
        trimmed.startsWith(source)
      ) {
        const suffix = trimmed.slice(source.length);
        const translated = map.get(source);

        if (translated) {
          const start = String(value).match(/^\\s*/)?.[0] || "";
          const end = String(value).match(/\\s*$/)?.[0] || "";
          return start + translated + suffix + end;
        }
      }
    }

    return value;
  }

  function translateTextNode(node, map) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;

    if (!originalText.has(node)) {
      originalText.set(node, node.nodeValue);
    }

    const source = originalText.get(node);
    const translated = translateValue(source, map);

    if (node.nodeValue !== translated) {
      node.nodeValue = translated;
    }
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
      let saved = originalAttributes.get(element);

      if (!saved) {
        saved = new Map();
        originalAttributes.set(element, saved);
      }

      for (const attribute of [
        "placeholder",
        "aria-label",
        "title"
      ]) {
        if (!element.hasAttribute(attribute)) continue;

        if (!saved.has(attribute)) {
          saved.set(attribute, element.getAttribute(attribute));
        }

        const source = saved.get(attribute);
        const translated = translateValue(source, map);

        if (element.getAttribute(attribute) !== translated) {
          element.setAttribute(attribute, translated);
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

    if (
      root.nodeType !== Node.ELEMENT_NODE &&
      root.nodeType !== Node.DOCUMENT_NODE
    ) {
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
    if (document.getElementById("observerLanguage")) return;

    const main = document.querySelector("main");
    if (!main) return;

    const panel = document.createElement("section");
    panel.className = "panel";
    panel.id = "observerLanguagePanel";

    const label = document.createElement("label");
    label.htmlFor = "observerLanguage";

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
      updateAddressLanguage(select.value);
    });

    panel.append(label, select);
    main.insertBefore(panel, main.firstChild);
  }

  function updateAddressLanguage(locale) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set("lang", locale);

      window.history.replaceState(
        null,
        "",
        url.pathname + url.search + url.hash
      );
    } catch {
      // The selected language remains active for this page session.
    }
  }

  function applyLocale(locale) {
    currentLocale = catalogs[locale] ? locale : defaultLocale;

    const map = buildTranslationMap(currentLocale);

    document.documentElement.lang = currentLocale;
    document.documentElement.dir =
      rtlLocales.has(currentLocale) ? "rtl" : "ltr";

    const selector = document.getElementById("observerLanguage");

    if (selector) {
      selector.value = currentLocale;

      const label = document.querySelector(
        'label[for="observerLanguage"]'
      );

      if (label) {
        label.textContent = getMessages(currentLocale).language;
      }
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
