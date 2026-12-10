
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
    title: "Portrait API Test",
    heading: "Image Generation Route Test",
    description: "This test must not generate any paid images.",
    characterId: "Character ID",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "Enter security token",
    run: "Run Safe Test",
    language: "Language",
    invalidId: "Enter a valid character ID.",
    missingToken: "Enter the security token.",
    sending: "Sending secure request...",
    expected: "Expected: HTTP 503 - Image generation is disabled.",
    connectionError: "Connection error: {message}"
  },
  es: {
    title: "Prueba de la API de retratos",
    heading: "Prueba de la ruta de generación de imágenes",
    description: "Esta prueba no debe generar imágenes de pago.",
    characterId: "ID del personaje",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "Introduce el token de seguridad",
    run: "Ejecutar prueba segura",
    language: "Idioma",
    invalidId: "Introduce un ID de personaje válido.",
    missingToken: "Introduce el token de seguridad.",
    sending: "Enviando solicitud segura...",
    expected: "Esperado: HTTP 503 - La generación de imágenes está desactivada.",
    connectionError: "Error de conexión: {message}"
  },
  "pt-BR": {
    title: "Teste da API de retratos",
    heading: "Teste da rota de geração de imagens",
    description: "Este teste não deve gerar imagens pagas.",
    characterId: "ID do personagem",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "Digite o token de segurança",
    run: "Executar teste seguro",
    language: "Idioma",
    invalidId: "Digite um ID de personagem válido.",
    missingToken: "Digite o token de segurança.",
    sending: "Enviando solicitação segura...",
    expected: "Esperado: HTTP 503 - A geração de imagens está desativada.",
    connectionError: "Erro de conexão: {message}"
  },
  de: {
    title: "Portrait-API-Test",
    heading: "Test der Bildgenerierungsroute",
    description: "Dieser Test darf keine kostenpflichtigen Bilder erzeugen.",
    characterId: "Charakter-ID",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "Sicherheitstoken eingeben",
    run: "Sicheren Test ausführen",
    language: "Sprache",
    invalidId: "Bitte eine gültige Charakter-ID eingeben.",
    missingToken: "Bitte den Sicherheitstoken eingeben.",
    sending: "Sichere Anfrage wird gesendet...",
    expected: "Erwartet: HTTP 503 - Die Bildgenerierung ist deaktiviert.",
    connectionError: "Verbindungsfehler: {message}"
  },
  fr: {
    title: "Test de l’API de portrait",
    heading: "Test de la route de génération d’images",
    description: "Ce test ne doit générer aucune image payante.",
    characterId: "ID du personnage",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "Saisissez le jeton de sécurité",
    run: "Lancer le test sécurisé",
    language: "Langue",
    invalidId: "Saisissez un ID de personnage valide.",
    missingToken: "Saisissez le jeton de sécurité.",
    sending: "Envoi de la requête sécurisée...",
    expected: "Attendu : HTTP 503 - La génération d’images est désactivée.",
    connectionError: "Erreur de connexion : {message}"
  },
  ru: {
    title: "Тест API портретов",
    heading: "Проверка маршрута генерации изображений",
    description: "Этот тест не должен создавать платные изображения.",
    characterId: "ID персонажа",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "Введите токен безопасности",
    run: "Запустить безопасный тест",
    language: "Язык",
    invalidId: "Введите правильный ID персонажа.",
    missingToken: "Введите токен безопасности.",
    sending: "Отправка безопасного запроса...",
    expected: "Ожидается: HTTP 503 — генерация изображений отключена.",
    connectionError: "Ошибка соединения: {message}"
  },
  fa: {
    title: "آزمایش API تصویر چهره",
    heading: "آزمایش مسیر ساخت تصویر",
    description: "این آزمایش نباید هیچ تصویر پولی بسازد.",
    characterId: "شناسه کاراکتر",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "توکن امنیتی را وارد کنید",
    run: "اجرای آزمایش امن",
    language: "زبان",
    invalidId: "یک شناسه درست برای کاراکتر وارد کنید.",
    missingToken: "توکن امنیتی را وارد کنید.",
    sending: "درخواست امن در حال فرستادن است...",
    expected: "پاسخ مورد انتظار: HTTP 503 - ساخت تصویر خاموش است.",
    connectionError: "خطای پیوند: {message}"
  },
  ar: {
    title: "اختبار واجهة الصور",
    heading: "اختبار مسار إنشاء الصور",
    description: "يجب ألا ينشئ هذا الاختبار أي صور مدفوعة.",
    characterId: "معرّف الشخصية",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "أدخل رمز الأمان",
    run: "تشغيل الاختبار الآمن",
    language: "اللغة",
    invalidId: "أدخل معرّف شخصية صالحاً.",
    missingToken: "أدخل رمز الأمان.",
    sending: "جارٍ إرسال الطلب الآمن...",
    expected: "المتوقع: HTTP 503 - إنشاء الصور معطّل.",
    connectionError: "خطأ في الاتصال: {message}"
  },
  tr: {
    title: "Portre API Testi",
    heading: "Görsel oluşturma yolu testi",
    description: "Bu test ücretli görsel oluşturmamalıdır.",
    characterId: "Karakter kimliği",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "Güvenlik belirtecini girin",
    run: "Güvenli testi çalıştır",
    language: "Dil",
    invalidId: "Geçerli bir karakter kimliği girin.",
    missingToken: "Güvenlik belirtecini girin.",
    sending: "Güvenli istek gönderiliyor...",
    expected: "Beklenen: HTTP 503 - Görsel oluşturma devre dışı.",
    connectionError: "Bağlantı hatası: {message}"
  },
  "zh-CN": {
    title: "角色肖像 API 测试",
    heading: "图像生成接口测试",
    description: "此测试不得生成任何付费图像。",
    characterId: "角色编号",
    token: "ADMIN_API_TOKEN",
    tokenPlaceholder: "输入安全令牌",
    run: "运行安全测试",
    language: "语言",
    invalidId: "请输入有效的角色编号。",
    missingToken: "请输入安全令牌。",
    sending: "正在发送安全请求...",
    expected: "预期结果：HTTP 503 - 图像生成已禁用。",
    connectionError: "连接错误：{message}"
  }
};

export function createPortraitTestLocalizationScript() {
  const data = JSON.stringify({
    locales: LOCALES,
    messages: MESSAGES,
    defaultLocale: "en"
  });

  return `
<script>
(function(){
  const data = ${data};

  function getLocale(){
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("lang");
    return data.locales.some(item => item[0] === requested)
      ? requested
      : data.defaultLocale;
  }

  let currentLocale = getLocale();

  function translate(key, variables = {}){
    const messages = data.messages[currentLocale]
      || data.messages.en;

    let value = messages[key] || data.messages.en[key] || key;

    return value.replace(/\\{(\\w+)\\}/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(variables, name)
        ? String(variables[name])
        : match
    );
  }

  function applyLanguage(locale){
    const selected = data.locales.find(item => item[0] === locale)
      || data.locales[0];

    currentLocale = selected[0];

    document.documentElement.lang = selected[0];
    document.documentElement.dir = selected[2];
    document.title = translate("title");

    const heading = document.querySelector("main h2");
    if(heading) heading.textContent = translate("heading");

    const description = document.querySelector("main p");
    if(description) description.textContent = translate("description");

    const labels = document.querySelectorAll("main label");
    if(labels[0]) labels[0].textContent = translate("characterId");
    if(labels[1]) labels[1].textContent = translate("token");

    const token = document.getElementById("token");
    if(token) token.placeholder = translate("tokenPlaceholder");

    const button = document.getElementById("testButton");
    if(button) button.textContent = translate("run");

    const selector = document.getElementById("portraitLanguage");
    if(selector) selector.value = currentLocale;

    const result = document.getElementById("result");
    if(result && result.dataset.messageKey){
      result.textContent = translate(
        result.dataset.messageKey,
        result.dataset.messageVariables
          ? JSON.parse(result.dataset.messageVariables)
          : {}
      );
    }

    const url = new URL(window.location.href);
    url.searchParams.set("lang", currentLocale);
    window.history.replaceState({}, "", url);
  }

  function createLanguageSelector(){
    const main = document.querySelector("main");
    if(!main) return;

    const wrapper = document.createElement("div");
    wrapper.style.marginBottom = "18px";

    const label = document.createElement("label");
    label.textContent = translate("language");
    label.htmlFor = "portraitLanguage";

    const selector = document.createElement("select");
    selector.id = "portraitLanguage";
    selector.style.width = "100%";
    selector.style.padding = "12px";
    selector.style.marginTop = "8px";
    selector.style.borderRadius = "8px";

    data.locales.forEach(item => {
      const option = document.createElement("option");
      option.value = item[0];
      option.textContent = item[1];
      selector.appendChild(option);
    });

    selector.addEventListener("change", () => {
      applyLanguage(selector.value);
    });

    wrapper.append(label, selector);
    main.insertBefore(wrapper, main.firstChild);
  }

  window.portraitTestT = translate;

  function initialize(){
    createLanguageSelector();
    applyLanguage(currentLocale);
  }

  if(document.readyState === "loading"){
    document.addEventListener("DOMContentLoaded", initialize);
  }else{
    initialize();
  }
})();
</script>`;
}

export function localizePortraitTestPageHtml(html) {
  if(typeof html !== "string"){
    throw new TypeError("Portrait test page HTML must be a string.");
  }

  if(!html.includes("</body>")){
    throw new Error("Portrait test page must contain a closing body tag.");
  }

  return html.replace(
    "</body>",
    createPortraitTestLocalizationScript() + "</body>"
  );
}
