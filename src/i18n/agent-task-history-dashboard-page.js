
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
    pageTitle: "Agent Task History",
    description: "View recently recorded tasks, including agent, task type, status and execution times. This page is read-only.",
    searchFilter: "Search and filter",
    searchLabel: "Search by ID, agent or task type",
    searchPlaceholder: "For example: visual_director",
    statusFilter: "Filter by status",
    allStatuses: "All statuses",
    taskList: "Task history",
    receivedTasks: "Tasks received",
    completedTasks: "Completed tasks",
    queuedTasks: "Queued tasks",
    failedTasks: "Failed tasks",
    fetchLimit: "Fetch limit",
    reportTime: "Report generated",
    projectId: "Project ID",
    characterId: "Character ID",
    contentId: "Content ID",
    priority: "Priority",
    attempts: "Attempts",
    endedAt: "Completed at",
    safetyTitle: "Safety restrictions",
    safetyGood: "Read-only mode. Task execution, AI calls and paid services are disabled.",
    safetyWarning: "The server response does not meet all expected safety conditions.",
    noMatches: "No tasks match these filters.",
    noTasks: "No tasks are available.",
    responseInvalid: "The history response has an invalid structure.",
    unknownError: "Unknown error",
    taskPrefix: "Task",
    agent: "Agent",
    notAssigned: "Not assigned"
  },
  es: {
    pageTitle: "Historial de tareas de agentes",
    description: "Consulta las tareas recientes, sus agentes, tipos, estados y horarios. Esta página es de solo lectura.",
    searchFilter: "Buscar y filtrar",
    searchLabel: "Buscar por ID, agente o tipo de tarea",
    searchPlaceholder: "Por ejemplo: visual_director",
    statusFilter: "Filtrar por estado",
    allStatuses: "Todos los estados",
    taskList: "Historial de tareas",
    receivedTasks: "Tareas recibidas",
    completedTasks: "Tareas completadas",
    queuedTasks: "Tareas en cola",
    failedTasks: "Tareas fallidas",
    fetchLimit: "Límite de consulta",
    reportTime: "Informe generado",
    projectId: "ID del proyecto",
    characterId: "ID del personaje",
    contentId: "ID del contenido",
    priority: "Prioridad",
    attempts: "Intentos",
    endedAt: "Finalizada",
    safetyTitle: "Restricciones de seguridad",
    safetyGood: "Modo de solo lectura. La ejecución, las llamadas de IA y los servicios de pago están desactivados.",
    safetyWarning: "La respuesta del servidor no cumple todas las condiciones de seguridad esperadas.",
    noMatches: "Ninguna tarea coincide con estos filtros.",
    noTasks: "No hay tareas disponibles.",
    responseInvalid: "La estructura de la respuesta del historial no es válida.",
    unknownError: "Error desconocido",
    taskPrefix: "Tarea",
    agent: "Agente",
    notAssigned: "Sin asignar"
  },
  "pt-BR": {
    pageTitle: "Histórico de tarefas dos agentes",
    description: "Consulte as tarefas recentes, seus agentes, tipos, status e horários. Esta página é somente para leitura.",
    searchFilter: "Pesquisar e filtrar",
    searchLabel: "Pesquisar por ID, agente ou tipo de tarefa",
    searchPlaceholder: "Por exemplo: visual_director",
    statusFilter: "Filtrar por status",
    allStatuses: "Todos os status",
    taskList: "Histórico de tarefas",
    receivedTasks: "Tarefas recebidas",
    completedTasks: "Tarefas concluídas",
    queuedTasks: "Tarefas na fila",
    failedTasks: "Tarefas com falha",
    fetchLimit: "Limite de consulta",
    reportTime: "Relatório gerado",
    projectId: "ID do projeto",
    characterId: "ID do personagem",
    contentId: "ID do conteúdo",
    priority: "Prioridade",
    attempts: "Tentativas",
    endedAt: "Concluída em",
    safetyTitle: "Restrições de segurança",
    safetyGood: "Modo somente leitura. Execução de tarefas, chamadas de IA e serviços pagos estão desativados.",
    safetyWarning: "A resposta do servidor não atende a todas as condições de segurança esperadas.",
    noMatches: "Nenhuma tarefa corresponde a estes filtros.",
    noTasks: "Não há tarefas disponíveis.",
    responseInvalid: "A estrutura da resposta do histórico é inválida.",
    unknownError: "Erro desconhecido",
    taskPrefix: "Tarefa",
    agent: "Agente",
    notAssigned: "Não atribuído"
  },
  de: {
    pageTitle: "Aufgabenverlauf der Agenten",
    description: "Zeigt zuletzt erfasste Aufgaben mit Agent, Aufgabentyp, Status und Zeiten. Diese Seite ist schreibgeschützt.",
    searchFilter: "Suchen und filtern",
    searchLabel: "Nach ID, Agent oder Aufgabentyp suchen",
    searchPlaceholder: "Zum Beispiel: visual_director",
    statusFilter: "Nach Status filtern",
    allStatuses: "Alle Status",
    taskList: "Aufgabenverlauf",
    receivedTasks: "Empfangene Aufgaben",
    completedTasks: "Abgeschlossene Aufgaben",
    queuedTasks: "Wartende Aufgaben",
    failedTasks: "Fehlgeschlagene Aufgaben",
    fetchLimit: "Abruflimit",
    reportTime: "Bericht erstellt",
    projectId: "Projekt-ID",
    characterId: "Charakter-ID",
    contentId: "Inhalts-ID",
    priority: "Priorität",
    attempts: "Versuche",
    endedAt: "Abgeschlossen am",
    safetyTitle: "Sicherheitsbeschränkungen",
    safetyGood: "Schreibgeschützter Modus. Aufgabenausführung, KI-Aufrufe und kostenpflichtige Dienste sind deaktiviert.",
    safetyWarning: "Die Serverantwort erfüllt nicht alle erwarteten Sicherheitsbedingungen.",
    noMatches: "Keine Aufgaben entsprechen diesen Filtern.",
    noTasks: "Keine Aufgaben verfügbar.",
    responseInvalid: "Die Struktur der Verlaufsantwort ist ungültig.",
    unknownError: "Unbekannter Fehler",
    taskPrefix: "Aufgabe",
    agent: "Agent",
    notAssigned: "Nicht zugewiesen"
  },
  fr: {
    pageTitle: "Historique des tâches des agents",
    description: "Consultez les tâches récentes, leurs agents, types, états et horaires. Cette page est en lecture seule.",
    searchFilter: "Rechercher et filtrer",
    searchLabel: "Rechercher par ID, agent ou type de tâche",
    searchPlaceholder: "Par exemple : visual_director",
    statusFilter: "Filtrer par état",
    allStatuses: "Tous les états",
    taskList: "Historique des tâches",
    receivedTasks: "Tâches reçues",
    completedTasks: "Tâches terminées",
    queuedTasks: "Tâches en attente",
    failedTasks: "Tâches échouées",
    fetchLimit: "Limite de récupération",
    reportTime: "Rapport généré",
    projectId: "ID du projet",
    characterId: "ID du personnage",
    contentId: "ID du contenu",
    priority: "Priorité",
    attempts: "Tentatives",
    endedAt: "Terminée le",
    safetyTitle: "Restrictions de sécurité",
    safetyGood: "Mode lecture seule. L’exécution des tâches, les appels IA et les services payants sont désactivés.",
    safetyWarning: "La réponse du serveur ne respecte pas toutes les conditions de sécurité attendues.",
    noMatches: "Aucune tâche ne correspond à ces filtres.",
    noTasks: "Aucune tâche disponible.",
    responseInvalid: "La structure de la réponse d’historique est invalide.",
    unknownError: "Erreur inconnue",
    taskPrefix: "Tâche",
    agent: "Agent",
    notAssigned: "Non attribué"
  },
  ru: {
    pageTitle: "История задач агентов",
    description: "Просмотр недавних задач, агентов, типов, статусов и времени выполнения. Страница доступна только для чтения.",
    searchFilter: "Поиск и фильтрация",
    searchLabel: "Поиск по ID, агенту или типу задачи",
    searchPlaceholder: "Например: visual_director",
    statusFilter: "Фильтр по статусу",
    allStatuses: "Все статусы",
    taskList: "История задач",
    receivedTasks: "Полученные задачи",
    completedTasks: "Завершённые задачи",
    queuedTasks: "Задачи в очереди",
    failedTasks: "Неудачные задачи",
    fetchLimit: "Лимит загрузки",
    reportTime: "Время создания отчёта",
    projectId: "ID проекта",
    characterId: "ID персонажа",
    contentId: "ID содержимого",
    priority: "Приоритет",
    attempts: "Попытки",
    endedAt: "Завершено",
    safetyTitle: "Ограничения безопасности",
    safetyGood: "Режим только для чтения. Выполнение задач, вызовы ИИ и платные услуги отключены.",
    safetyWarning: "Ответ сервера не соответствует всем ожидаемым условиям безопасности.",
    noMatches: "Нет задач, соответствующих этим фильтрам.",
    noTasks: "Нет доступных задач.",
    responseInvalid: "Неверная структура ответа истории.",
    unknownError: "Неизвестная ошибка",
    taskPrefix: "Задача",
    agent: "Агент",
    notAssigned: "Не назначено"
  },
  fa: {
    pageTitle: "تاریخچه کارهای ایجنت‌ها",
    description: "نمایش کارهای تازه ثبت‌شده، ایجنت‌ها، گونه کار، وضعیت و زمان انجام. این صفحه فقط‌خواندنی است.",
    searchFilter: "جست‌وجو و پالایش",
    searchLabel: "جست‌وجو با شناسه، ایجنت یا گونه کار",
    searchPlaceholder: "برای نمونه: visual_director",
    statusFilter: "پالایش بر پایه وضعیت",
    allStatuses: "همه وضعیت‌ها",
    taskList: "فهرست کارها",
    receivedTasks: "کارهای دریافت‌شده",
    completedTasks: "کارهای انجام‌شده",
    queuedTasks: "کارهای در صف",
    failedTasks: "کارهای ناموفق",
    fetchLimit: "سقف دریافت",
    reportTime: "زمان ساخت گزارش",
    projectId: "شناسه پروژه",
    characterId: "شناسه کاراکتر",
    contentId: "شناسه محتوا",
    priority: "اولویت",
    attempts: "تعداد تلاش",
    endedAt: "زمان پایان",
    safetyTitle: "محدودیت‌های ایمنی",
    safetyGood: "حالت فقط‌خواندنی؛ اجرای کار، فراخوانی هوش مصنوعی و خدمات پولی خاموش هستند.",
    safetyWarning: "پاسخ سرور همه شرط‌های ایمنی مورد انتظار را ندارد.",
    noMatches: "کاری با این ویژگی‌ها پیدا نشد.",
    noTasks: "کاری در دسترس نیست.",
    responseInvalid: "ساختار پاسخ تاریخچه درست نیست.",
    unknownError: "خطای ناشناخته",
    taskPrefix: "کار",
    agent: "ایجنت",
    notAssigned: "تعیین نشده"
  },
  ar: {
    pageTitle: "سجل مهام الوكلاء",
    description: "عرض المهام المسجلة حديثاً والوكلاء والأنواع والحالات وأوقات التنفيذ. هذه الصفحة للقراءة فقط.",
    searchFilter: "البحث والتصفية",
    searchLabel: "البحث حسب المعرّف أو الوكيل أو نوع المهمة",
    searchPlaceholder: "مثال: visual_director",
    statusFilter: "التصفية حسب الحالة",
    allStatuses: "كل الحالات",
    taskList: "سجل المهام",
    receivedTasks: "المهام المستلمة",
    completedTasks: "المهام المكتملة",
    queuedTasks: "المهام في قائمة الانتظار",
    failedTasks: "المهام الفاشلة",
    fetchLimit: "حد الاسترجاع",
    reportTime: "وقت إنشاء التقرير",
    projectId: "معرّف المشروع",
    characterId: "معرّف الشخصية",
    contentId: "معرّف المحتوى",
    priority: "الأولوية",
    attempts: "المحاولات",
    endedAt: "وقت الإكمال",
    safetyTitle: "قيود الأمان",
    safetyGood: "وضع القراءة فقط. تنفيذ المهام واستدعاءات الذكاء الاصطناعي والخدمات المدفوعة معطلة.",
    safetyWarning: "استجابة الخادم لا تستوفي جميع شروط الأمان المتوقعة.",
    noMatches: "لا توجد مهام تطابق عوامل التصفية.",
    noTasks: "لا توجد مهام متاحة.",
    responseInvalid: "بنية استجابة السجل غير صالحة.",
    unknownError: "خطأ غير معروف",
    taskPrefix: "مهمة",
    agent: "وكيل",
    notAssigned: "غير معيّن"
  },
  tr: {
    pageTitle: "Ajan görev geçmişi",
    description: "Son kaydedilen görevleri, ajanları, görev türlerini, durumları ve işlem zamanlarını görüntüler. Bu sayfa salt okunurdur.",
    searchFilter: "Ara ve filtrele",
    searchLabel: "Kimlik, ajan veya görev türüne göre ara",
    searchPlaceholder: "Örneğin: visual_director",
    statusFilter: "Duruma göre filtrele",
    allStatuses: "Tüm durumlar",
    taskList: "Görev geçmişi",
    receivedTasks: "Alınan görevler",
    completedTasks: "Tamamlanan görevler",
    queuedTasks: "Kuyruktaki görevler",
    failedTasks: "Başarısız görevler",
    fetchLimit: "Alım sınırı",
    reportTime: "Rapor oluşturulma zamanı",
    projectId: "Proje kimliği",
    characterId: "Karakter kimliği",
    contentId: "İçerik kimliği",
    priority: "Öncelik",
    attempts: "Deneme sayısı",
    endedAt: "Tamamlanma zamanı",
    safetyTitle: "Güvenlik kısıtlamaları",
    safetyGood: "Salt okunur mod. Görev yürütme, yapay zekâ çağrıları ve ücretli hizmetler kapalıdır.",
    safetyWarning: "Sunucu yanıtı beklenen güvenlik koşullarının tümünü karşılamıyor.",
    noMatches: "Bu filtrelerle eşleşen görev bulunamadı.",
    noTasks: "Kullanılabilir görev yok.",
    responseInvalid: "Görev geçmişi yanıtının yapısı geçersiz.",
    unknownError: "Bilinmeyen hata",
    taskPrefix: "Görev",
    agent: "Ajan",
    notAssigned: "Atanmadı"
  },
  "zh-CN": {
    pageTitle: "智能体任务历史",
    description: "查看近期记录的任务、智能体、任务类型、状态和执行时间。本页面为只读模式。",
    searchFilter: "搜索和筛选",
    searchLabel: "按 ID、智能体或任务类型搜索",
    searchPlaceholder: "例如：visual_director",
    statusFilter: "按状态筛选",
    allStatuses: "所有状态",
    taskList: "任务历史",
    receivedTasks: "已接收任务",
    completedTasks: "已完成任务",
    queuedTasks: "排队中的任务",
    failedTasks: "失败任务",
    fetchLimit: "获取上限",
    reportTime: "报告生成时间",
    projectId: "项目 ID",
    characterId: "角色 ID",
    contentId: "内容 ID",
    priority: "优先级",
    attempts: "尝试次数",
    endedAt: "完成时间",
    safetyTitle: "安全限制",
    safetyGood: "只读模式。任务执行、AI 调用和付费服务均已关闭。",
    safetyWarning: "服务器响应未满足所有预期的安全条件。",
    noMatches: "没有符合这些筛选条件的任务。",
    noTasks: "没有可用任务。",
    responseInvalid: "历史记录响应结构无效。",
    unknownError: "未知错误",
    taskPrefix: "任务",
    agent: "智能体",
    notAssigned: "未分配"
  }
};

const PAGE_ALIASES = [
  ["تاریخچهٔ کارهای ایجنت‌ها", "extra.pageTitle"],
  ["نمایش آخرین کارهای ثبت‌شده در سامانه، همراه با نام ایجنت، گونهٔ کار، وضعیت و زمان انجام. این صفحه فقط‌خواندنی است و هیچ کاری را اجرا یا تغییر نمی‌دهد.", "extra.description"],
  ["دسترسی امن مدیر", "token"],
  ["توکن مدیر (ADMIN_API_TOKEN)", "token"],
  ["توکن امنیتی را وارد کن", "tokenPlaceholder"],
  ["دریافت تاریخچهٔ کارها", "refresh"],
  ["توکن فقط برای درخواست کنونی استفاده می‌شود و در مرورگر ذخیره نمی‌شود.", "tokenNotice"],
  ["تعداد کارهای دریافت‌شده", "extra.receivedTasks"],
  ["کارهای انجام‌شده", "extra.completedTasks"],
  ["کارهای در صف", "extra.queuedTasks"],
  ["کارهای ناموفق", "extra.failedTasks"],
  ["سقف دریافت", "extra.fetchLimit"],
  ["زمان دریافت گزارش", "extra.reportTime"],
  ["جست‌وجو و پالایش", "extra.searchFilter"],
  ["جست‌وجو بر پایه شناسه، ایجنت یا گونهٔ کار", "extra.searchLabel"],
  ["برای نمونه: visual_director", "extra.searchPlaceholder"],
  ["نمایش بر پایه وضعیت", "extra.statusFilter"],
  ["همهٔ وضعیت‌ها", "extra.allStatuses"],
  ["انجام‌شده", "completed"],
  ["در صف", "queued"],
  ["در حال انجام", "processing"],
  ["ناموفق", "failedStatus"],
  ["فهرست کارها", "extra.taskList"],
  ["محدودیت‌های ایمنی", "extra.safetyTitle"],
  ["کاری با این ویژگی‌ها پیدا نشد.", "extra.noMatches"],
  ["ثبت نشده", "recorded"],
  ["نامشخص", "unknown"],
  ["ابتدا توکن مدیر را وارد کن.", "enterToken"],
  ["در حال دریافت تاریخچهٔ امن...", "loading"],
  ["توکن مدیر معتبر نیست.", "invalidToken"],
  ["دریافت تاریخچه ناموفق بود.", "loadFailed"],
  ["ساختار پاسخ تاریخچه معتبر نیست.", "extra.responseInvalid"],
  ["خطای ناشناخته", "extra.unknownError"],
  ["کار شماره ", "extra.taskPrefix"],
  ["ایجنت", "extra.agent"],
  ["گونهٔ کار", "taskType"],
  ["شناسه پروژه", "extra.projectId"],
  ["شناسه کاراکتر", "extra.characterId"],
  ["شناسه محتوا", "extra.contentId"],
  ["اولویت", "extra.priority"],
  ["تعداد تلاش", "extra.attempts"],
  ["زمان ثبت", "createdAt"],
  ["زمان آغاز", "startedAt"],
  ["زمان پایان", "extra.endedAt"],
  ["فیلترها فقط روی داده‌های دریافت‌شده کار می‌کنند و در پایگاه داده تغییری نمی‌دهند.", "extra.description"],
  ["✓ فقط‌خواندنی؛ اجرای کار، فراخوانی هوش مصنوعی و خدمات پولی خاموش هستند.", "extra.safetyGood"],
  ["⚠ پاسخ سرور همهٔ شرط‌های ایمنی مورد انتظار را ندارد.", "extra.safetyWarning"],
  ["تاریخچه با موفقیت دریافت شد. هیچ کاری اجرا یا تغییر نکرد.", "loaded"]
];

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function createAgentTaskHistoryLocalizationScript() {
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

    for (const source of [catalogs.en, catalogs.fa]) {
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
      if (original.endsWith(" ") && trimmed.startsWith(original)) {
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
    if (document.getElementById("agentTaskHistoryLanguage")) return;

    const main = document.querySelector("main");
    if (!main) return;

    const panel = document.createElement("section");
    panel.className = "panel";
    panel.id = "agentTaskHistoryLanguagePanel";

    const label = document.createElement("label");
    label.htmlFor = "agentTaskHistoryLanguage";

    const select = document.createElement("select");
    select.id = "agentTaskHistoryLanguage";
    select.name = "agentTaskHistoryLanguage";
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
      "agentTaskHistoryLanguage"
    );

    if (selector) {
      selector.value = currentLocale;

      const label = document.querySelector(
        'label[for="agentTaskHistoryLanguage"]'
      );

      if (label) {
        label.textContent = getMessages(currentLocale).language;
      }
    }

    translateTree(document.body, map);

    document.title =
      getExtraMessages(currentLocale).pageTitle +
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

export function localizeAgentTaskHistoryDashboardHtml(html) {
  if (typeof html !== "string") {
    throw new TypeError("Dashboard HTML must be a string.");
  }

  const script = createAgentTaskHistoryLocalizationScript();

  if (html.includes("</body>")) {
    return html.replace("</body>", script + "\n</body>");
  }

  return html + script;
}
