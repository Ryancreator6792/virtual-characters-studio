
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

const EXTRA_MESSAGES = {
  en: {
    limit: "Fetch limit",
    highestPriority: "Highest priority",
    queuePosition: "Queue position",
    priority: "Priority",
    noWaiting: "There are currently no tasks waiting for execution.",
    sortExplanation: "Tasks are ordered by highest priority, then oldest creation time, then smallest identifier."
  },
  es: {
    limit: "Límite de consulta",
    highestPriority: "Prioridad más alta",
    queuePosition: "Posición en la cola",
    priority: "Prioridad",
    noWaiting: "Actualmente no hay tareas esperando ejecución.",
    sortExplanation: "Las tareas se ordenan por prioridad más alta, luego por fecha de creación más antigua y después por el identificador más pequeño."
  },
  "pt-BR": {
    limit: "Limite de consulta",
    highestPriority: "Prioridade mais alta",
    queuePosition: "Posição na fila",
    priority: "Prioridade",
    noWaiting: "Não há tarefas aguardando execução no momento.",
    sortExplanation: "As tarefas são ordenadas pela maior prioridade, depois pela data de criação mais antiga e, por fim, pelo menor identificador."
  },
  de: {
    limit: "Abruflimit",
    highestPriority: "Höchste Priorität",
    queuePosition: "Position in der Warteschlange",
    priority: "Priorität",
    noWaiting: "Derzeit warten keine Aufgaben auf die Ausführung.",
    sortExplanation: "Die Reihenfolge richtet sich nach höchster Priorität, ältestem Erstellungszeitpunkt und anschließend der kleinsten Kennung."
  },
  fr: {
    limit: "Limite de récupération",
    highestPriority: "Priorité la plus élevée",
    queuePosition: "Position dans la file",
    priority: "Priorité",
    noWaiting: "Aucune tâche n'attend actuellement son exécution.",
    sortExplanation: "Les tâches sont classées par priorité décroissante, puis par date de création la plus ancienne et enfin par identifiant croissant."
  },
  ru: {
    limit: "Лимит загрузки",
    highestPriority: "Наивысший приоритет",
    queuePosition: "Место в очереди",
    priority: "Приоритет",
    noWaiting: "Сейчас нет задач, ожидающих выполнения.",
    sortExplanation: "Сначала показываются задачи с наивысшим приоритетом, затем самые старые, а после них задачи с наименьшим идентификатором."
  },
  fa: {
    limit: "سقف دریافت",
    highestPriority: "بالاترین اولویت",
    queuePosition: "جایگاه در صف",
    priority: "اولویت",
    noWaiting: "اکنون هیچ کاری در انتظار اجرا نیست.",
    sortExplanation: "چیدمان بر پایه اولویت بالاتر، زمان ساخت قدیمی‌تر و سپس شناسه کوچک‌تر انجام می‌شود."
  },
  ar: {
    limit: "حد الاسترجاع",
    highestPriority: "أعلى أولوية",
    queuePosition: "الموضع في قائمة الانتظار",
    priority: "الأولوية",
    noWaiting: "لا توجد مهام تنتظر التنفيذ حالياً.",
    sortExplanation: "يتم ترتيب المهام حسب الأولوية الأعلى، ثم الأقدم في وقت الإنشاء، ثم أصغر معرّف."
  },
  tr: {
    limit: "Alım sınırı",
    highestPriority: "En yüksek öncelik",
    queuePosition: "Kuyruktaki konum",
    priority: "Öncelik",
    noWaiting: "Şu anda yürütülmeyi bekleyen görev yok.",
    sortExplanation: "Görevler önce en yüksek önceliğe, ardından en eski oluşturulma zamanına ve son olarak en küçük kimliğe göre sıralanır."
  },
  "zh-CN": {
    limit: "获取上限",
    highestPriority: "最高优先级",
    queuePosition: "队列位置",
    priority: "优先级",
    noWaiting: "目前没有等待执行的任务。",
    sortExplanation: "任务按优先级从高到低、创建时间从早到晚以及标识符从小到大排序。"
  }
};

const PAGE_ALIASES = [
  ["مدیریت صف وظایف ایجنت‌ها", "taskQueue"],
  ["نمایش وظایف منتظر اجرا بر اساس اولویت تعیین‌شده در سیستم. این صفحه فقط‌خواندنی است و هیچ وظیفه‌ای را اجرا یا تغییر نمی‌دهد.", "subtitle"],
  ["دسترسی امن مدیر", "token"],
  ["توکن مدیر (ADMIN_API_TOKEN)", "token"],
  ["توکن امنیتی را وارد کن", "tokenPlaceholder"],
  ["دریافت صف وظایف", "refresh"],
  ["توکن فقط برای درخواست فعلی استفاده می‌شود و در مرورگر ذخیره نمی‌شود.", "tokenNotice"],
  ["تعداد وظایف نمایش‌داده‌شده", "totalTasks"],
  ["سقف دریافت", "extra.limit"],
  ["بالاترین اولویت", "extra.highestPriority"],
  ["زمان دریافت گزارش", "createdAt"],
  ["فهرست اولویت‌بندی‌شده", "taskQueue"],
  ["ترتیب نمایش: اولویت بالاتر، سپس زمان ثبت قدیمی‌تر، سپس شناسه کوچک‌تر.", "extra.sortExplanation"],
  ["وظیفه شماره ", "taskNumber"],
  ["اولویت ", "extra.priority"],
  ["جایگاه در صف", "extra.queuePosition"],
  ["ایجنت مسئول", "agentId"],
  ["نوع وظیفه", "taskType"],
  ["وضعیت", "status"],
  ["تعداد تلاش‌ها", "retries"],
  ["زمان ثبت وظیفه", "createdAt"],
  ["ثبت نشده", "recorded"],
  ["در حال حاضر وظیفه منتظر اجرایی وجود ندارد.", "extra.noWaiting"],
  ["ابتدا توکن مدیر را وارد کن.", "enterToken"],
  ["در حال دریافت صف امن وظایف...", "loading"],
  ["توکن مدیر معتبر نیست.", "invalidToken"],
  ["دریافت صف وظایف ناموفق بود.", "loadFailed"],
  ["صف وظایف با موفقیت دریافت شد. هیچ وظیفه‌ای اجرا یا تغییر نکرد.", "loaded"]
];

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function createAgentTaskQueueLocalizationScript() {
  const catalogs = escapeScriptJson(OBSERVER_DASHBOARD_MESSAGES);
  const extras = escapeScriptJson(EXTRA_MESSAGES);
  const options = escapeScriptJson(LOCALE_OPTIONS);
  const aliases = escapeScriptJson(PAGE_ALIASES);

  return `
<script>
(() => {
  "use strict";

  const catalogs = ${catalogs};
  const extras = ${extras};
  const options = ${options};
  const aliases = ${aliases};
  const defaultLocale = "en";
  const rtlLocales = new Set(["fa", "ar"]);

  const originalText = new WeakMap();
  const originalAttributes = new WeakMap();

  function getInitialLocale() {
    try {
      const requested =
        new URLSearchParams(window.location.search).get("lang");

      return catalogs[requested] ? requested : defaultLocale;
    } catch {
      return defaultLocale;
    }
  }

  let currentLocale = getInitialLocale();

  function getMessages(locale) {
    return catalogs[locale] || catalogs[defaultLocale];
  }

  function getExtraMessages(locale) {
    return extras[locale] || extras[defaultLocale];
  }

  function buildTranslationMap(locale) {
    const target = getMessages(locale);
    const extra = getExtraMessages(locale);
    const map = new Map();

    // The page is authored in English, so English is the primary source.
    // Persian aliases are also retained for any older page text.
    const sourceCatalogs = [
      catalogs.en,
      catalogs.fa
    ];

    for (const source of sourceCatalogs) {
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
    }

    for (const [original, key] of aliases) {
      const translated = key.startsWith("extra.")
        ? extra[key.slice(6)]
        : target[key];

      if (typeof translated === "string") {
        map.set(original, translated);
      }
    }

    return map;
  }

  function translateValue(value, map) {
    const source = String(value ?? "");
    const trimmed = source.trim();

    if (!trimmed) return value;

    if (map.has(trimmed)) {
      const translated = map.get(trimmed);
      const start = source.match(/^\\s*/)?.[0] || "";
      const end = source.match(/\\s*$/)?.[0] || "";

      return start + translated + end;
    }

    for (const [original] of aliases) {
      if (
        original.endsWith(" ") &&
        trimmed.startsWith(original)
      ) {
        const translated = map.get(original);

        if (translated) {
          const start = source.match(/^\\s*/)?.[0] || "";
          const end = source.match(/\\s*$/)?.[0] || "";

          return start + translated +
            trimmed.slice(original.length) + end;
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

    const translated = translateValue(
      originalText.get(node),
      map
    );

    if (node.nodeValue !== translated) {
      node.nodeValue = translated;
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

        const translated = translateValue(
          saved.get(attribute),
          map
        );

        if (element.getAttribute(attribute) !== translated) {
          element.setAttribute(attribute, translated);
        }
      }
    }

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
    if (document.getElementById("agentTaskQueueLanguage")) return;

    const main = document.querySelector("main");
    if (!main) return;

    const panel = document.createElement("section");
    panel.className = "panel";
    panel.id = "agentTaskQueueLanguagePanel";

    const label = document.createElement("label");
    label.htmlFor = "agentTaskQueueLanguage";

    const select = document.createElement("select");
    select.id = "agentTaskQueueLanguage";
    select.name = "agentTaskQueueLanguage";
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

    const selector = document.getElementById(
      "agentTaskQueueLanguage"
    );

    if (selector) {
      selector.value = currentLocale;

      const label = document.querySelector(
        'label[for="agentTaskQueueLanguage"]'
      );

      if (label) {
        label.textContent = getMessages(currentLocale).language;
      }
    }

    translateTree(document.body, map);

    document.title =
      getMessages(currentLocale).taskQueue +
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

export function localizeAgentTaskQueueDashboardHtml(html) {
  if (typeof html !== "string") {
    throw new TypeError("Dashboard HTML must be a string.");
  }

  const script = createAgentTaskQueueLocalizationScript();

  if (html.includes("</body>")) {
    return html.replace("</body>", script + "\\n</body>");
  }

  return html + script;
}
