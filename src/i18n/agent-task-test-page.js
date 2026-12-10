
const LOCALES = [
  ["en", "English", "ltr"],
  ["es", "Español", "ltr"],
  ["pt-BR", "Português (Brasil)", "ltr"],
  ["de", "Deutsch", "ltr"],
  ["fr", "Français", "ltr"],
  ["ru", "Русский", "ltr"],
  ["fa", "فارسی", "rtl"],
  ["ar", "العربية", "rtl"],
  ["tr", "Türkçe", "ltr"],
  ["zh-CN", "简体中文", "ltr"]
];

const MESSAGES = {
  en: {
    title: "Safe AI Agent Task Test",
    description: "This test creates and runs a sample task for Ragnar.",
    safety: "This test uses the internal deterministic text generator. No paid services, image generation, or content publishing are activated.",
    tokenLabel: "New ADMIN_API_TOKEN security token",
    tokenPlaceholder: "Enter the token here only",
    run: "Create and run Ragnar test",
    ready: "Ready to run the test.",
    missingToken: "Enter the security token first.",
    stageOne: "Step 1 of 2: Creating a task for Ragnar...",
    stageTwo: "Task created. ID: {id}\n\nStep 2 of 2: Running the task with Scriptwriter...",
    created: "Task created, but its ID was not found in the response:\n{id}",
    success: "Test completed successfully.\n\nTask ID: {id}\n\nTask creation response:\n{created}\n\nTask execution response:\n{executed}",
    failure: "Test could not be completed.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  es: {
    title: "Prueba segura de tareas de agentes de IA",
    description: "Esta prueba crea y ejecuta una tarea de ejemplo para Ragnar.",
    safety: "Esta prueba utiliza el generador de texto determinista interno. No se activan servicios de pago, generación de imágenes ni publicación de contenido.",
    tokenLabel: "Nuevo token de seguridad ADMIN_API_TOKEN",
    tokenPlaceholder: "Introduce el token solo aquí",
    run: "Crear y ejecutar la prueba de Ragnar",
    ready: "Listo para ejecutar la prueba.",
    missingToken: "Introduce primero el token de seguridad.",
    stageOne: "Paso 1 de 2: creando una tarea para Ragnar...",
    stageTwo: "Tarea creada. ID: {id}\n\nPaso 2 de 2: ejecutando la tarea con Scriptwriter...",
    created: "La tarea se creó, pero no se encontró su ID en la respuesta:\n{id}",
    success: "Prueba completada correctamente.\n\nID de tarea: {id}\n\nRespuesta de creación:\n{created}\n\nRespuesta de ejecución:\n{executed}",
    failure: "No se pudo completar la prueba.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  "pt-BR": {
    title: "Teste seguro de tarefas de agentes de IA",
    description: "Este teste cria e executa uma tarefa de exemplo para Ragnar.",
    safety: "Este teste usa o gerador interno e determinístico de texto. Nenhum serviço pago, geração de imagens ou publicação de conteúdo é ativado.",
    tokenLabel: "Novo token de segurança ADMIN_API_TOKEN",
    tokenPlaceholder: "Digite o token somente aqui",
    run: "Criar e executar o teste do Ragnar",
    ready: "Pronto para executar o teste.",
    missingToken: "Digite primeiro o token de segurança.",
    stageOne: "Etapa 1 de 2: criando uma tarefa para Ragnar...",
    stageTwo: "Tarefa criada. ID: {id}\n\nEtapa 2 de 2: executando a tarefa com Scriptwriter...",
    created: "A tarefa foi criada, mas o ID não foi encontrado na resposta:\n{id}",
    success: "Teste concluído com sucesso.\n\nID da tarefa: {id}\n\nResposta da criação:\n{created}\n\nResposta da execução:\n{executed}",
    failure: "Não foi possível concluir o teste.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  de: {
    title: "Sicherer KI-Agenten-Aufgabentest",
    description: "Dieser Test erstellt und startet eine Beispielaufgabe für Ragnar.",
    safety: "Dieser Test verwendet den internen deterministischen Textgenerator. Kostenpflichtige Dienste, Bildgenerierung und Veröffentlichung von Inhalten bleiben deaktiviert.",
    tokenLabel: "Neuer Sicherheitstoken ADMIN_API_TOKEN",
    tokenPlaceholder: "Token nur hier eingeben",
    run: "Ragnar-Test erstellen und ausführen",
    ready: "Bereit zum Ausführen des Tests.",
    missingToken: "Bitte zuerst den Sicherheitstoken eingeben.",
    stageOne: "Schritt 1 von 2: Aufgabe für Ragnar wird erstellt...",
    stageTwo: "Aufgabe erstellt. ID: {id}\n\nSchritt 2 von 2: Aufgabe wird mit Scriptwriter ausgeführt...",
    created: "Die Aufgabe wurde erstellt, aber ihre ID fehlt in der Antwort:\n{id}",
    success: "Test erfolgreich abgeschlossen.\n\nAufgaben-ID: {id}\n\nAntwort zur Erstellung:\n{created}\n\nAntwort zur Ausführung:\n{executed}",
    failure: "Der Test konnte nicht abgeschlossen werden.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  fr: {
    title: "Test sécurisé des tâches d’agents IA",
    description: "Ce test crée et exécute une tâche exemple pour Ragnar.",
    safety: "Ce test utilise le générateur de texte déterministe interne. Aucun service payant, aucune génération d’image ni publication de contenu n’est activé.",
    tokenLabel: "Nouveau jeton de sécurité ADMIN_API_TOKEN",
    tokenPlaceholder: "Saisissez le jeton uniquement ici",
    run: "Créer et exécuter le test Ragnar",
    ready: "Prêt à lancer le test.",
    missingToken: "Saisissez d’abord le jeton de sécurité.",
    stageOne: "Étape 1 sur 2 : création d’une tâche pour Ragnar...",
    stageTwo: "Tâche créée. ID : {id}\n\nÉtape 2 sur 2 : exécution avec Scriptwriter...",
    created: "La tâche a été créée, mais son identifiant est absent de la réponse :\n{id}",
    success: "Test terminé avec succès.\n\nID de la tâche : {id}\n\nRéponse de création :\n{created}\n\nRéponse d’exécution :\n{executed}",
    failure: "Le test n’a pas pu être terminé.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  ru: {
    title: "Безопасная проверка задач ИИ-агента",
    description: "Этот тест создаёт и запускает пробную задачу для Ragnar.",
    safety: "Тест использует встроенный детерминированный генератор текста. Платные службы, создание изображений и публикация материалов не включаются.",
    tokenLabel: "Новый защитный токен ADMIN_API_TOKEN",
    tokenPlaceholder: "Введите токен только здесь",
    run: "Создать и запустить тест Ragnar",
    ready: "Готово к запуску теста.",
    missingToken: "Сначала введите защитный токен.",
    stageOne: "Шаг 1 из 2: создание задачи для Ragnar...",
    stageTwo: "Задача создана. ID: {id}\n\nШаг 2 из 2: запуск задачи через Scriptwriter...",
    created: "Задача создана, но её ID не найден в ответе:\n{id}",
    success: "Тест успешно завершён.\n\nID задачи: {id}\n\nОтвет при создании:\n{created}\n\nОтвет при запуске:\n{executed}",
    failure: "Не удалось завершить тест.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  fa: {
    title: "آزمایش امن کارهای کارگزار هوش مصنوعی",
    description: "این آزمایش یک کار نمونه برای Ragnar می‌سازد و آن را اجرا می‌کند.",
    safety: "این آزمایش از سازنده متن درونی و قطعی بهره می‌برد. هیچ سرویس پولی، ساخت تصویر یا انتشار محتوا روشن نمی‌شود.",
    tokenLabel: "توکن امنیتی تازه ADMIN_API_TOKEN",
    tokenPlaceholder: "توکن را فقط همین‌جا بنویس",
    run: "ساخت و اجرای آزمایش Ragnar",
    ready: "آماده اجرای آزمایش.",
    missingToken: "نخست توکن امنیتی را بنویس.",
    stageOne: "گام ۱ از ۲: در حال ساخت کار برای Ragnar...",
    stageTwo: "کار ساخته شد. شناسه: {id}\n\nگام ۲ از ۲: در حال اجرای کار با Scriptwriter...",
    created: "کار ساخته شد، ولی شناسه آن در پاسخ پیدا نشد:\n{id}",
    success: "آزمایش با پیروزی انجام شد.\n\nشناسه کار: {id}\n\nپاسخ ساخت کار:\n{created}\n\nپاسخ اجرای کار:\n{executed}",
    failure: "آزمایش به پایان نرسید.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  ar: {
    title: "اختبار آمن لمهام وكيل الذكاء الاصطناعي",
    description: "ينشئ هذا الاختبار مهمة تجريبية لـ Ragnar وينفذها.",
    safety: "يستخدم هذا الاختبار مولّد النصوص الداخلي الحتمي. لا يتم تفعيل الخدمات المدفوعة أو إنشاء الصور أو نشر المحتوى.",
    tokenLabel: "رمز الأمان الجديد ADMIN_API_TOKEN",
    tokenPlaceholder: "أدخل الرمز هنا فقط",
    run: "إنشاء اختبار Ragnar وتنفيذه",
    ready: "جاهز لتنفيذ الاختبار.",
    missingToken: "أدخل رمز الأمان أولاً.",
    stageOne: "الخطوة 1 من 2: إنشاء مهمة لـ Ragnar...",
    stageTwo: "تم إنشاء المهمة. المعرّف: {id}\n\nالخطوة 2 من 2: تنفيذ المهمة باستخدام Scriptwriter...",
    created: "تم إنشاء المهمة، لكن لم يتم العثور على معرّفها في الاستجابة:\n{id}",
    success: "اكتمل الاختبار بنجاح.\n\nمعرّف المهمة: {id}\n\nاستجابة الإنشاء:\n{created}\n\nاستجابة التنفيذ:\n{executed}",
    failure: "تعذر إكمال الاختبار.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  tr: {
    title: "Güvenli yapay zekâ ajanı görev testi",
    description: "Bu test Ragnar için örnek bir görev oluşturur ve çalıştırır.",
    safety: "Bu test dahili ve deterministik metin oluşturucuyu kullanır. Ücretli hizmetler, görsel üretimi ve içerik yayımlama etkinleştirilmez.",
    tokenLabel: "Yeni ADMIN_API_TOKEN güvenlik anahtarı",
    tokenPlaceholder: "Anahtarı yalnızca buraya girin",
    run: "Ragnar testini oluştur ve çalıştır",
    ready: "Testi çalıştırmaya hazır.",
    missingToken: "Önce güvenlik anahtarını girin.",
    stageOne: "1/2. adım: Ragnar için görev oluşturuluyor...",
    stageTwo: "Görev oluşturuldu. Kimlik: {id}\n\n2/2. adım: Görev Scriptwriter ile çalıştırılıyor...",
    created: "Görev oluşturuldu ancak yanıt içinde kimliği bulunamadı:\n{id}",
    success: "Test başarıyla tamamlandı.\n\nGörev kimliği: {id}\n\nOluşturma yanıtı:\n{created}\n\nÇalıştırma yanıtı:\n{executed}",
    failure: "Test tamamlanamadı.\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  },
  "zh-CN": {
    title: "AI 智能体任务安全测试",
    description: "此测试将为 Ragnar 创建并运行一个示例任务。",
    safety: "此测试使用内部确定性文本生成器。不会启用付费服务、图像生成或内容发布。",
    tokenLabel: "新的 ADMIN_API_TOKEN 安全令牌",
    tokenPlaceholder: "仅在此处输入令牌",
    run: "创建并运行 Ragnar 测试",
    ready: "已准备好运行测试。",
    missingToken: "请先输入安全令牌。",
    stageOne: "第 1 步，共 2 步：正在为 Ragnar 创建任务...",
    stageTwo: "任务已创建。编号：{id}\n\n第 2 步，共 2 步：正在使用 Scriptwriter 运行任务...",
    created: "任务已创建，但响应中未找到任务编号：\n{id}",
    success: "测试成功完成。\n\n任务编号：{id}\n\n创建任务的响应：\n{created}\n\n运行任务的响应：\n{executed}",
    failure: "测试未能完成。\n\n{error}",
    httpError: "HTTP {status}\n{body}"
  }
};

export function createAgentTaskTestLocalizationScript() {
  const payload = JSON.stringify({
    locales: LOCALES,
    messages: MESSAGES
  });

  return `
<script>
(function(){
  "use strict";

  const data = ${payload};
  const params = new URLSearchParams(window.location.search);
  const requested = params.get("lang");
  const supported = data.locales.map(item => item[0]);

  let currentLocale = supported.includes(requested)
    ? requested
    : "en";

  function message(key, values = {}) {
    const catalog = data.messages[currentLocale] || data.messages.en;
    let value = catalog[key] || data.messages.en[key] || key;

    for (const [name, replacement] of Object.entries(values)) {
      value = value.replaceAll("{" + name + "}", String(replacement));
    }

    return value;
  }

  function applyLanguage(locale, updateUrl = true) {
    if (!supported.includes(locale)) locale = "en";
    currentLocale = locale;

    const option = data.locales.find(item => item[0] === locale);
    document.documentElement.lang = option[0];
    document.documentElement.dir = option[2];

    document.querySelectorAll("[data-i18n]").forEach(element => {
      element.textContent = message(element.dataset.i18n);
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
      element.placeholder = message(element.dataset.i18nPlaceholder);
    });

    const title = document.querySelector("title");
    if (title) title.textContent = message("title");

    const selector = document.getElementById("agentTestLanguage");
    if (selector) selector.value = locale;

    if (updateUrl) {
      const next = new URL(window.location.href);
      next.searchParams.set("lang", locale);
      window.history.replaceState({}, "", next);
    }
  }

  function createSelector() {
    const main = document.querySelector("main");
    if (!main || document.getElementById("agentTestLanguage")) return;

    const wrapper = document.createElement("div");
    wrapper.className = "language-control";

    const label = document.createElement("label");
    label.htmlFor = "agentTestLanguage";
    label.textContent = "Language";

    const select = document.createElement("select");
    select.id = "agentTestLanguage";
    select.setAttribute("aria-label", "Language");

    data.locales.forEach(item => {
      const option = document.createElement("option");
      option.value = item[0];
      option.textContent = item[1];
      select.appendChild(option);
    });

    select.addEventListener("change", () => {
      applyLanguage(select.value);
    });

    wrapper.append(label, select);
    main.insertBefore(wrapper, main.firstChild);
  }

  window.agentTestT = message;
  window.agentTestLanguage = () => currentLocale;

  createSelector();
  applyLanguage(currentLocale, false);
})();
</script>`;
}

export function localizeAgentTaskTestPageHtml(html) {
  if (typeof html !== "string") {
    throw new TypeError("HTML must be a string.");
  }

  const script = createAgentTaskTestLocalizationScript();

  if (html.includes("</body>")) {
    return html.replace("</body>", script + "</body>");
  }

  return html + script;
}
