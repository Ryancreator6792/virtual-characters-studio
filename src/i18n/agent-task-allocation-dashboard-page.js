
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
    pageTitle: "Agent Task Allocation",
    description: "Review the system's suggested task assignments based on agent roles, availability and permissions.",
    tokenHeading: "Secure administrator access",
    tokenPlaceholder: "Enter administrator token",
    refresh: "Load allocation plan",
    tokenNotice: "The token is not stored in the browser and is used only for this request.",
    totalTasks: "Total tasks reviewed",
    readyTasks: "Ready for review",
    blockedTasks: "Blocked or unauthorized",
    approvalTasks: "Requires owner approval",
    supportedRules: "Supported rules",
    generatedAt: "Report generated",
    readinessTitle: "Allocation readiness report",
    readinessDescription: "Agent availability, required permissions and owner approval requirements are checked again. Readiness does not mean automatic assignment.",
    readinessTotal: "Tasks evaluated",
    readinessReady: "Ready for manual review",
    readinessApproval: "Requires owner approval",
    readinessBlocked: "Blocked",
    safetyTitle: "Safety status and restrictions",
    decisionsTitle: "Task allocation decisions",
    decisionsDescription: "These are allocation policy recommendations. They do not change task ownership or the queue.",
    rulesTitle: "Supported allocation rules",
    rulesDescription: "This list shows only task types that currently have a defined system rule.",
    task: "Task",
    taskType: "Task type",
    recommendedAgent: "Recommended agent",
    currentAgent: "Current agent",
    requiredPermission: "Required permission",
    readiness: "Assignment readiness",
    reason: "Evaluation reason",
    position: "Position",
    priority: "Priority",
    decisionStatus: "Decision status",
    attempts: "Attempts",
    risk: "Risk level",
    agent: "Agent",
    permission: "Permission",
    ownerApproval: "Owner approval required",
    manualReviewOnly: "Ready for manual review only",
    yesManualReview: "Yes; manual review",
    yes: "Yes",
    no: "No",
    noAgent: "No agent",
    notAssigned: "Not assigned",
    unknown: "Unknown",
    notRecorded: "Not recorded",
    noReadiness: "There are no tasks to evaluate for readiness.",
    noDecisions: "There are currently no queued tasks to review.",
    noRules: "No allocation rules have been recorded.",
    enterToken: "Enter the administrator token first.",
    loading: "Loading the secure allocation plan...",
    invalidToken: "The administrator token is invalid.",
    loadFailed: "Failed to load the allocation plan. HTTP",
    missingReadiness: "The allocation readiness report is missing from the server response.",
    loaded: "The plan and readiness report were loaded. No task was assigned or executed.",
    unknownError: "Unknown error",
    safeReadOnly: "Read-only",
    safeNoAutoAssignment: "Automatic assignment disabled",
    safeNoAutoExecution: "Automatic execution disabled",
    safeNoPriorityChanges: "Automatic priority changes disabled",
    safeNoPaidAI: "Paid AI disabled",
    safeNoExternalAI: "External AI calls disabled",
    safeOwnerApproval: "Owner approval required for restricted tasks",
    safePolicy: "Automatic execution disabled by policy",
    safeReadiness: "Readiness evaluation is read-only",
    safeReadinessAssignment: "Automatic assignment disabled in readiness checks",
    safeReadinessExecution: "Automatic execution disabled in readiness checks",
    safeReadinessPaidAI: "Paid AI disabled in readiness checks",
    safeReadinessExternalAI: "External AI calls disabled in readiness checks"
  },
  es: {
    pageTitle: "Asignación de tareas de agentes",
    description: "Revisa las asignaciones sugeridas según los roles, la disponibilidad y los permisos de los agentes.",
    tokenHeading: "Acceso seguro de administrador",
    tokenPlaceholder: "Introduce el token de administrador",
    refresh: "Cargar plan de asignación",
    tokenNotice: "El token no se guarda en el navegador y solo se usa para esta solicitud.",
    totalTasks: "Total de tareas revisadas",
    readyTasks: "Listas para revisión",
    blockedTasks: "Bloqueadas o no autorizadas",
    approvalTasks: "Requieren aprobación del propietario",
    supportedRules: "Reglas compatibles",
    generatedAt: "Informe generado",
    readinessTitle: "Informe de preparación para asignación",
    readinessDescription: "Se vuelven a comprobar la disponibilidad, los permisos y la aprobación necesaria. Estar listo no significa asignación automática.",
    readinessTotal: "Tareas evaluadas",
    readinessReady: "Listas para revisión manual",
    readinessApproval: "Requieren aprobación del propietario",
    readinessBlocked: "Bloqueadas",
    safetyTitle: "Estado y restricciones de seguridad",
    decisionsTitle: "Decisiones de asignación",
    decisionsDescription: "Son recomendaciones de la política de asignación. No cambian la responsabilidad ni la cola.",
    rulesTitle: "Reglas de asignación compatibles",
    rulesDescription: "Esta lista solo muestra tipos de tareas con una regla definida.",
    task: "Tarea",
    taskType: "Tipo de tarea",
    recommendedAgent: "Agente recomendado",
    currentAgent: "Agente actual",
    requiredPermission: "Permiso requerido",
    readiness: "Preparación para asignación",
    reason: "Motivo de evaluación",
    position: "Posición",
    priority: "Prioridad",
    decisionStatus: "Estado de decisión",
    attempts: "Intentos",
    risk: "Nivel de riesgo",
    agent: "Agente",
    permission: "Permiso",
    ownerApproval: "Se requiere aprobación del propietario",
    manualReviewOnly: "Lista solo para revisión manual",
    yesManualReview: "Sí; revisión manual",
    yes: "Sí",
    no: "No",
    noAgent: "Sin agente",
    notAssigned: "Sin asignar",
    unknown: "Desconocido",
    notRecorded: "No registrado",
    noReadiness: "No hay tareas para evaluar.",
    noDecisions: "No hay tareas en cola para revisar.",
    noRules: "No hay reglas de asignación registradas.",
    enterToken: "Introduce primero el token de administrador.",
    loading: "Cargando el plan seguro de asignación...",
    invalidToken: "El token de administrador no es válido.",
    loadFailed: "No se pudo cargar el plan de asignación. HTTP",
    missingReadiness: "Falta el informe de preparación en la respuesta del servidor.",
    loaded: "El plan y el informe se cargaron. No se asignó ni ejecutó ninguna tarea.",
    unknownError: "Error desconocido",
    safeReadOnly: "Solo lectura",
    safeNoAutoAssignment: "Asignación automática desactivada",
    safeNoAutoExecution: "Ejecución automática desactivada",
    safeNoPriorityChanges: "Cambios automáticos de prioridad desactivados",
    safeNoPaidAI: "IA de pago desactivada",
    safeNoExternalAI: "Llamadas externas de IA desactivadas",
    safeOwnerApproval: "Se requiere aprobación para tareas restringidas",
    safePolicy: "La política desactiva la ejecución automática",
    safeReadiness: "La evaluación es de solo lectura",
    safeReadinessAssignment: "Asignación automática desactivada en la evaluación",
    safeReadinessExecution: "Ejecución automática desactivada en la evaluación",
    safeReadinessPaidAI: "IA de pago desactivada en la evaluación",
    safeReadinessExternalAI: "Llamadas externas de IA desactivadas en la evaluación"
  },
  "pt-BR": {
    pageTitle: "Alocação de tarefas dos agentes",
    description: "Revise as sugestões de alocação com base nas funções, disponibilidade e permissões dos agentes.",
    tokenHeading: "Acesso seguro do administrador",
    tokenPlaceholder: "Digite o token do administrador",
    refresh: "Carregar plano de alocação",
    tokenNotice: "O token não é armazenado no navegador e é usado somente nesta solicitação.",
    totalTasks: "Total de tarefas analisadas",
    readyTasks: "Prontas para revisão",
    blockedTasks: "Bloqueadas ou não autorizadas",
    approvalTasks: "Exigem aprovação do proprietário",
    supportedRules: "Regras compatíveis",
    generatedAt: "Relatório gerado",
    readinessTitle: "Relatório de prontidão para alocação",
    readinessDescription: "Disponibilidade, permissões e necessidade de aprovação são verificadas novamente. Prontidão não significa alocação automática.",
    readinessTotal: "Tarefas avaliadas",
    readinessReady: "Prontas para revisão manual",
    readinessApproval: "Exigem aprovação do proprietário",
    readinessBlocked: "Bloqueadas",
    safetyTitle: "Status e restrições de segurança",
    decisionsTitle: "Decisões de alocação de tarefas",
    decisionsDescription: "São recomendações da política de alocação. Não alteram responsáveis nem a fila.",
    rulesTitle: "Regras de alocação compatíveis",
    rulesDescription: "A lista mostra apenas tipos de tarefas com regras definidas.",
    task: "Tarefa",
    taskType: "Tipo de tarefa",
    recommendedAgent: "Agente recomendado",
    currentAgent: "Agente atual",
    requiredPermission: "Permissão necessária",
    readiness: "Prontidão para alocação",
    reason: "Motivo da avaliação",
    position: "Posição",
    priority: "Prioridade",
    decisionStatus: "Status da decisão",
    attempts: "Tentativas",
    risk: "Nível de risco",
    agent: "Agente",
    permission: "Permissão",
    ownerApproval: "Aprovação do proprietário necessária",
    manualReviewOnly: "Pronta apenas para revisão manual",
    yesManualReview: "Sim; revisão manual",
    yes: "Sim",
    no: "Não",
    noAgent: "Sem agente",
    notAssigned: "Não atribuído",
    unknown: "Desconhecido",
    notRecorded: "Não registrado",
    noReadiness: "Não há tarefas para avaliar a prontidão.",
    noDecisions: "Não há tarefas na fila para revisar.",
    noRules: "Nenhuma regra de alocação foi registrada.",
    enterToken: "Digite primeiro o token do administrador.",
    loading: "Carregando o plano seguro de alocação...",
    invalidToken: "O token do administrador é inválido.",
    loadFailed: "Falha ao carregar o plano de alocação. HTTP",
    missingReadiness: "O relatório de prontidão não está presente na resposta do servidor.",
    loaded: "O plano e o relatório foram carregados. Nenhuma tarefa foi alocada ou executada.",
    unknownError: "Erro desconhecido",
    safeReadOnly: "Somente leitura",
    safeNoAutoAssignment: "Alocação automática desativada",
    safeNoAutoExecution: "Execução automática desativada",
    safeNoPriorityChanges: "Alterações automáticas de prioridade desativadas",
    safeNoPaidAI: "IA paga desativada",
    safeNoExternalAI: "Chamadas externas de IA desativadas",
    safeOwnerApproval: "Aprovação necessária para tarefas restritas",
    safePolicy: "Execução automática desativada pela política",
    safeReadiness: "Avaliação de prontidão somente para leitura",
    safeReadinessAssignment: "Alocação automática desativada na avaliação",
    safeReadinessExecution: "Execução automática desativada na avaliação",
    safeReadinessPaidAI: "IA paga desativada na avaliação",
    safeReadinessExternalAI: "Chamadas externas de IA desativadas na avaliação"
  },
  de: {
    pageTitle: "Aufgabenzuweisung der Agenten",
    description: "Prüfen Sie vorgeschlagene Zuweisungen anhand von Rollen, Verfügbarkeit und Berechtigungen.",
    tokenHeading: "Sicherer Administratorzugriff",
    tokenPlaceholder: "Administrator-Token eingeben",
    refresh: "Zuweisungsplan laden",
    tokenNotice: "Das Token wird nicht im Browser gespeichert und nur für diese Anfrage verwendet.",
    totalTasks: "Geprüfte Aufgaben insgesamt",
    readyTasks: "Zur Prüfung bereit",
    blockedTasks: "Blockiert oder nicht autorisiert",
    approvalTasks: "Genehmigung des Eigentümers erforderlich",
    supportedRules: "Unterstützte Regeln",
    generatedAt: "Bericht erstellt",
    readinessTitle: "Bericht zur Zuweisungsbereitschaft",
    readinessDescription: "Verfügbarkeit, Berechtigungen und Genehmigungsbedarf werden erneut geprüft. Bereitschaft bedeutet keine automatische Zuweisung.",
    readinessTotal: "Bewertete Aufgaben",
    readinessReady: "Zur manuellen Prüfung bereit",
    readinessApproval: "Genehmigung erforderlich",
    readinessBlocked: "Blockiert",
    safetyTitle: "Sicherheitsstatus und Einschränkungen",
    decisionsTitle: "Entscheidungen zur Aufgabenzuweisung",
    decisionsDescription: "Dies sind Empfehlungen der Zuweisungsrichtlinie. Zuständigkeiten und Warteschlange bleiben unverändert.",
    rulesTitle: "Unterstützte Zuweisungsregeln",
    rulesDescription: "Die Liste zeigt nur Aufgabentypen mit einer festgelegten Regel.",
    task: "Aufgabe",
    taskType: "Aufgabentyp",
    recommendedAgent: "Empfohlener Agent",
    currentAgent: "Aktueller Agent",
    requiredPermission: "Erforderliche Berechtigung",
    readiness: "Zuweisungsbereitschaft",
    reason: "Bewertungsgrund",
    position: "Position",
    priority: "Priorität",
    decisionStatus: "Entscheidungsstatus",
    attempts: "Versuche",
    risk: "Risikostufe",
    agent: "Agent",
    permission: "Berechtigung",
    ownerApproval: "Genehmigung erforderlich",
    manualReviewOnly: "Nur zur manuellen Prüfung bereit",
    yesManualReview: "Ja; manuelle Prüfung",
    yes: "Ja",
    no: "Nein",
    noAgent: "Kein Agent",
    notAssigned: "Nicht zugewiesen",
    unknown: "Unbekannt",
    notRecorded: "Nicht erfasst",
    noReadiness: "Keine Aufgaben zur Bereitschaftsbewertung vorhanden.",
    noDecisions: "Derzeit gibt es keine Aufgaben in der Warteschlange.",
    noRules: "Keine Zuweisungsregeln erfasst.",
    enterToken: "Geben Sie zuerst das Administrator-Token ein.",
    loading: "Sicherer Zuweisungsplan wird geladen...",
    invalidToken: "Das Administrator-Token ist ungültig.",
    loadFailed: "Zuweisungsplan konnte nicht geladen werden. HTTP",
    missingReadiness: "Der Bereitschaftsbericht fehlt in der Serverantwort.",
    loaded: "Plan und Bericht wurden geladen. Keine Aufgabe wurde zugewiesen oder ausgeführt.",
    unknownError: "Unbekannter Fehler",
    safeReadOnly: "Schreibgeschützt",
    safeNoAutoAssignment: "Automatische Zuweisung deaktiviert",
    safeNoAutoExecution: "Automatische Ausführung deaktiviert",
    safeNoPriorityChanges: "Automatische Prioritätsänderungen deaktiviert",
    safeNoPaidAI: "Kostenpflichtige KI deaktiviert",
    safeNoExternalAI: "Externe KI-Aufrufe deaktiviert",
    safeOwnerApproval: "Genehmigung für eingeschränkte Aufgaben erforderlich",
    safePolicy: "Automatische Ausführung durch Richtlinie deaktiviert",
    safeReadiness: "Bereitschaftsprüfung ist schreibgeschützt",
    safeReadinessAssignment: "Automatische Zuweisung in der Prüfung deaktiviert",
    safeReadinessExecution: "Automatische Ausführung in der Prüfung deaktiviert",
    safeReadinessPaidAI: "Kostenpflichtige KI in der Prüfung deaktiviert",
    safeReadinessExternalAI: "Externe KI-Aufrufe in der Prüfung deaktiviert"
  },
  fr: {
    pageTitle: "Attribution des tâches des agents",
    description: "Consultez les suggestions d’attribution selon les rôles, la disponibilité et les autorisations des agents.",
    tokenHeading: "Accès administrateur sécurisé",
    tokenPlaceholder: "Saisir le jeton administrateur",
    refresh: "Charger le plan d’attribution",
    tokenNotice: "Le jeton n’est pas enregistré dans le navigateur et sert uniquement à cette requête.",
    totalTasks: "Total des tâches examinées",
    readyTasks: "Prêtes à être examinées",
    blockedTasks: "Bloquées ou non autorisées",
    approvalTasks: "Approbation du propriétaire requise",
    supportedRules: "Règles prises en charge",
    generatedAt: "Rapport généré",
    readinessTitle: "Rapport de préparation à l’attribution",
    readinessDescription: "La disponibilité, les autorisations et le besoin d’approbation sont vérifiés à nouveau. Cela ne signifie pas une attribution automatique.",
    readinessTotal: "Tâches évaluées",
    readinessReady: "Prêtes pour un examen manuel",
    readinessApproval: "Approbation requise",
    readinessBlocked: "Bloquées",
    safetyTitle: "État et restrictions de sécurité",
    decisionsTitle: "Décisions d’attribution des tâches",
    decisionsDescription: "Ces décisions sont des recommandations. Elles ne modifient ni les responsables ni la file d’attente.",
    rulesTitle: "Règles d’attribution prises en charge",
    rulesDescription: "Cette liste présente uniquement les types de tâches ayant une règle définie.",
    task: "Tâche",
    taskType: "Type de tâche",
    recommendedAgent: "Agent recommandé",
    currentAgent: "Agent actuel",
    requiredPermission: "Autorisation requise",
    readiness: "Préparation à l’attribution",
    reason: "Motif de l’évaluation",
    position: "Position",
    priority: "Priorité",
    decisionStatus: "État de la décision",
    attempts: "Tentatives",
    risk: "Niveau de risque",
    agent: "Agent",
    permission: "Autorisation",
    ownerApproval: "Approbation du propriétaire requise",
    manualReviewOnly: "Prête uniquement pour un examen manuel",
    yesManualReview: "Oui ; examen manuel",
    yes: "Oui",
    no: "Non",
    noAgent: "Aucun agent",
    notAssigned: "Non attribué",
    unknown: "Inconnu",
    notRecorded: "Non enregistré",
    noReadiness: "Aucune tâche à évaluer.",
    noDecisions: "Aucune tâche en attente à examiner.",
    noRules: "Aucune règle d’attribution enregistrée.",
    enterToken: "Saisissez d’abord le jeton administrateur.",
    loading: "Chargement du plan sécurisé...",
    invalidToken: "Le jeton administrateur est invalide.",
    loadFailed: "Échec du chargement du plan. HTTP",
    missingReadiness: "Le rapport de préparation est absent de la réponse du serveur.",
    loaded: "Le plan et le rapport sont chargés. Aucune tâche n’a été attribuée ni exécutée.",
    unknownError: "Erreur inconnue",
    safeReadOnly: "Lecture seule",
    safeNoAutoAssignment: "Attribution automatique désactivée",
    safeNoAutoExecution: "Exécution automatique désactivée",
    safeNoPriorityChanges: "Changements automatiques de priorité désactivés",
    safeNoPaidAI: "IA payante désactivée",
    safeNoExternalAI: "Appels externes à l’IA désactivés",
    safeOwnerApproval: "Approbation requise pour les tâches restreintes",
    safePolicy: "Exécution automatique désactivée par la politique",
    safeReadiness: "Évaluation en lecture seule",
    safeReadinessAssignment: "Attribution automatique désactivée dans l’évaluation",
    safeReadinessExecution: "Exécution automatique désactivée dans l’évaluation",
    safeReadinessPaidAI: "IA payante désactivée dans l’évaluation",
    safeReadinessExternalAI: "Appels externes à l’IA désactivés dans l’évaluation"
  },
  ru: {
    pageTitle: "Распределение задач агентов",
    description: "Проверяйте предлагаемые назначения с учётом ролей, доступности и разрешений агентов.",
    tokenHeading: "Защищённый доступ администратора",
    tokenPlaceholder: "Введите токен администратора",
    refresh: "Загрузить план распределения",
    tokenNotice: "Токен не сохраняется в браузере и используется только для этого запроса.",
    totalTasks: "Всего проверено задач",
    readyTasks: "Готовы к проверке",
    blockedTasks: "Заблокированы или не разрешены",
    approvalTasks: "Требуется одобрение владельца",
    supportedRules: "Поддерживаемые правила",
    generatedAt: "Отчёт создан",
    readinessTitle: "Отчёт о готовности к распределению",
    readinessDescription: "Доступность агентов, разрешения и необходимость одобрения проверяются повторно. Готовность не означает автоматическое назначение.",
    readinessTotal: "Оценено задач",
    readinessReady: "Готовы к ручной проверке",
    readinessApproval: "Требуется одобрение владельца",
    readinessBlocked: "Заблокированы",
    safetyTitle: "Состояние безопасности и ограничения",
    decisionsTitle: "Решения по распределению задач",
    decisionsDescription: "Это рекомендации политики распределения. Они не меняют ответственных и очередь.",
    rulesTitle: "Поддерживаемые правила распределения",
    rulesDescription: "Здесь показаны только типы задач с заданными правилами.",
    task: "Задача",
    taskType: "Тип задачи",
    recommendedAgent: "Рекомендуемый агент",
    currentAgent: "Текущий агент",
    requiredPermission: "Необходимое разрешение",
    readiness: "Готовность к назначению",
    reason: "Причина оценки",
    position: "Позиция",
    priority: "Приоритет",
    decisionStatus: "Статус решения",
    attempts: "Попытки",
    risk: "Уровень риска",
    agent: "Агент",
    permission: "Разрешение",
    ownerApproval: "Требуется одобрение владельца",
    manualReviewOnly: "Готово только к ручной проверке",
    yesManualReview: "Да; ручная проверка",
    yes: "Да",
    no: "Нет",
    noAgent: "Нет агента",
    notAssigned: "Не назначено",
    unknown: "Неизвестно",
    notRecorded: "Не записано",
    noReadiness: "Нет задач для оценки готовности.",
    noDecisions: "В очереди нет задач для проверки.",
    noRules: "Правила распределения не зарегистрированы.",
    enterToken: "Сначала введите токен администратора.",
    loading: "Загрузка защищённого плана распределения...",
    invalidToken: "Недействительный токен администратора.",
    loadFailed: "Не удалось загрузить план. HTTP",
    missingReadiness: "В ответе сервера отсутствует отчёт о готовности.",
    loaded: "План и отчёт загружены. Ни одна задача не назначена и не запущена.",
    unknownError: "Неизвестная ошибка",
    safeReadOnly: "Только чтение",
    safeNoAutoAssignment: "Автоматическое назначение отключено",
    safeNoAutoExecution: "Автоматическое выполнение отключено",
    safeNoPriorityChanges: "Автоматическое изменение приоритета отключено",
    safeNoPaidAI: "Платный ИИ отключён",
    safeNoExternalAI: "Внешние вызовы ИИ отключены",
    safeOwnerApproval: "Для ограниченных задач требуется одобрение владельца",
    safePolicy: "Политика запрещает автоматическое выполнение",
    safeReadiness: "Оценка готовности доступна только для чтения",
    safeReadinessAssignment: "Автоматическое назначение отключено при оценке",
    safeReadinessExecution: "Автоматическое выполнение отключено при оценке",
    safeReadinessPaidAI: "Платный ИИ отключён при оценке",
    safeReadinessExternalAI: "Внешние вызовы ИИ отключены при оценке"
  },
  fa: {
    pageTitle: "برنامه تخصیص وظایف ایجنت‌ها",
    description: "پیشنهادهای سامانه برای سپردن کارها را بر پایه نقش، دسترس‌پذیری و مجوز ایجنت‌ها بررسی کنید.",
    tokenHeading: "دسترسی امن مدیر",
    tokenPlaceholder: "توکن مدیر را وارد کنید",
    refresh: "دریافت برنامه تخصیص",
    tokenNotice: "توکن در مرورگر نگهداری نمی‌شود و تنها برای همین درخواست به کار می‌رود.",
    totalTasks: "کل کارهای بررسی‌شده",
    readyTasks: "آماده برای بازبینی",
    blockedTasks: "بسته یا بدون مجوز",
    approvalTasks: "نیازمند پذیرش مالک",
    supportedRules: "قواعد پشتیبانی‌شده",
    generatedAt: "زمان ساخت گزارش",
    readinessTitle: "گزارش آمادگی تخصیص",
    readinessDescription: "دسترس‌پذیری ایجنت، مجوزهای لازم و نیاز به پذیرش مالک دوباره بررسی می‌شوند. آمادگی به معنی سپردن خودکار کار نیست.",
    readinessTotal: "کارهای ارزیابی‌شده",
    readinessReady: "آماده برای بازبینی دستی",
    readinessApproval: "نیازمند پذیرش مالک",
    readinessBlocked: "بسته",
    safetyTitle: "وضعیت ایمنی و محدودیت‌ها",
    decisionsTitle: "تصمیم‌های تخصیص کار",
    decisionsDescription: "این‌ها پیشنهادهای سیاست تخصیص هستند و مسئول کار یا صف را دگرگون نمی‌کنند.",
    rulesTitle: "قواعد تخصیص پشتیبانی‌شده",
    rulesDescription: "این فهرست تنها گونه‌های کاری را نشان می‌دهد که برای آن‌ها قانون مشخصی در سامانه هست.",
    task: "کار",
    taskType: "گونه کار",
    recommendedAgent: "ایجنت پیشنهادی",
    currentAgent: "ایجنت کنونی",
    requiredPermission: "مجوز موردنیاز",
    readiness: "آمادگی سپردن کار",
    reason: "دلیل ارزیابی",
    position: "جایگاه",
    priority: "اولویت",
    decisionStatus: "وضعیت تصمیم",
    attempts: "شمار تلاش‌ها",
    risk: "سطح ریسک",
    agent: "ایجنت",
    permission: "مجوز",
    ownerApproval: "پذیرش مالک بایسته است",
    manualReviewOnly: "تنها آماده بازبینی دستی",
    yesManualReview: "بله؛ بازبینی دستی",
    yes: "بله",
    no: "خیر",
    noAgent: "بدون ایجنت",
    notAssigned: "سپرده نشده",
    unknown: "ناشناخته",
    notRecorded: "ثبت نشده",
    noReadiness: "کاری برای سنجش آمادگی وجود ندارد.",
    noDecisions: "اکنون کاری در صف برای بازبینی نیست.",
    noRules: "هیچ قانون تخصیصی ثبت نشده است.",
    enterToken: "نخست توکن مدیر را وارد کنید.",
    loading: "در حال دریافت برنامه امن تخصیص...",
    invalidToken: "توکن مدیر درست نیست.",
    loadFailed: "گرفتن برنامه تخصیص ناکام بود. HTTP",
    missingReadiness: "گزارش آمادگی تخصیص در پاسخ سرور نیست.",
    loaded: "برنامه و گزارش آمادگی دریافت شدند. هیچ کاری سپرده یا اجرا نشد.",
    unknownError: "خطای ناشناخته",
    safeReadOnly: "تنها خواندنی",
    safeNoAutoAssignment: "سپردن خودکار کار خاموش است",
    safeNoAutoExecution: "اجرای خودکار خاموش است",
    safeNoPriorityChanges: "دگرگونی خودکار اولویت خاموش است",
    safeNoPaidAI: "هوش مصنوعی پولی خاموش است",
    safeNoExternalAI: "فراخوانی بیرونی هوش مصنوعی خاموش است",
    safeOwnerApproval: "برای کارهای محدودشده پذیرش مالک بایسته است",
    safePolicy: "سیاست سامانه اجرای خودکار را بسته است",
    safeReadiness: "سنجش آمادگی تنها خواندنی است",
    safeReadinessAssignment: "سپردن خودکار در سنجش آمادگی خاموش است",
    safeReadinessExecution: "اجرای خودکار در سنجش آمادگی خاموش است",
    safeReadinessPaidAI: "هوش مصنوعی پولی در سنجش آمادگی خاموش است",
    safeReadinessExternalAI: "فراخوانی بیرونی هوش مصنوعی در سنجش آمادگی خاموش است"
  },
  ar: {
    pageTitle: "توزيع مهام الوكلاء",
    description: "راجع اقتراحات توزيع المهام وفق الأدوار والتوافر والصلاحيات.",
    tokenHeading: "وصول آمن للمسؤول",
    tokenPlaceholder: "أدخل رمز المسؤول",
    refresh: "تحميل خطة التوزيع",
    tokenNotice: "لا يُحفظ الرمز في المتصفح ويُستخدم لهذا الطلب فقط.",
    totalTasks: "إجمالي المهام التي تمت مراجعتها",
    readyTasks: "جاهزة للمراجعة",
    blockedTasks: "محظورة أو غير مصرح بها",
    approvalTasks: "تتطلب موافقة المالك",
    supportedRules: "القواعد المدعومة",
    generatedAt: "وقت إنشاء التقرير",
    readinessTitle: "تقرير جاهزية التوزيع",
    readinessDescription: "تتم إعادة فحص التوافر والصلاحيات والحاجة إلى موافقة المالك. الجاهزية لا تعني التوزيع التلقائي.",
    readinessTotal: "المهام التي تم تقييمها",
    readinessReady: "جاهزة للمراجعة اليدوية",
    readinessApproval: "تتطلب موافقة المالك",
    readinessBlocked: "محظورة",
    safetyTitle: "حالة الأمان والقيود",
    decisionsTitle: "قرارات توزيع المهام",
    decisionsDescription: "هذه توصيات لسياسة التوزيع ولا تغيّر المسؤوليات أو قائمة الانتظار.",
    rulesTitle: "قواعد التوزيع المدعومة",
    rulesDescription: "تعرض القائمة أنواع المهام التي لها قواعد محددة فقط.",
    task: "مهمة",
    taskType: "نوع المهمة",
    recommendedAgent: "الوكيل المقترح",
    currentAgent: "الوكيل الحالي",
    requiredPermission: "الصلاحية المطلوبة",
    readiness: "جاهزية التوزيع",
    reason: "سبب التقييم",
    position: "الموضع",
    priority: "الأولوية",
    decisionStatus: "حالة القرار",
    attempts: "المحاولات",
    risk: "مستوى المخاطر",
    agent: "وكيل",
    permission: "الصلاحية",
    ownerApproval: "موافقة المالك مطلوبة",
    manualReviewOnly: "جاهزة للمراجعة اليدوية فقط",
    yesManualReview: "نعم؛ مراجعة يدوية",
    yes: "نعم",
    no: "لا",
    noAgent: "لا يوجد وكيل",
    notAssigned: "غير معيّن",
    unknown: "غير معروف",
    notRecorded: "غير مسجل",
    noReadiness: "لا توجد مهام لتقييم جاهزيتها.",
    noDecisions: "لا توجد مهام في قائمة الانتظار للمراجعة.",
    noRules: "لم يتم تسجيل قواعد للتوزيع.",
    enterToken: "أدخل رمز المسؤول أولاً.",
    loading: "جارٍ تحميل خطة التوزيع الآمنة...",
    invalidToken: "رمز المسؤول غير صالح.",
    loadFailed: "تعذر تحميل خطة التوزيع. HTTP",
    missingReadiness: "تقرير الجاهزية غير موجود في استجابة الخادم.",
    loaded: "تم تحميل الخطة والتقرير. لم يتم توزيع أي مهمة أو تنفيذها.",
    unknownError: "خطأ غير معروف",
    safeReadOnly: "للقراءة فقط",
    safeNoAutoAssignment: "التوزيع التلقائي معطل",
    safeNoAutoExecution: "التنفيذ التلقائي معطل",
    safeNoPriorityChanges: "تغيير الأولوية تلقائياً معطل",
    safeNoPaidAI: "الذكاء الاصطناعي المدفوع معطل",
    safeNoExternalAI: "استدعاءات الذكاء الاصطناعي الخارجية معطلة",
    safeOwnerApproval: "موافقة المالك مطلوبة للمهام المقيدة",
    safePolicy: "السياسة تمنع التنفيذ التلقائي",
    safeReadiness: "تقييم الجاهزية للقراءة فقط",
    safeReadinessAssignment: "التوزيع التلقائي معطل في التقييم",
    safeReadinessExecution: "التنفيذ التلقائي معطل في التقييم",
    safeReadinessPaidAI: "الذكاء الاصطناعي المدفوع معطل في التقييم",
    safeReadinessExternalAI: "استدعاءات الذكاء الاصطناعي الخارجية معطلة في التقييم"
  },
  tr: {
    pageTitle: "Ajan görev dağıtımı",
    description: "Ajanların rolleri, uygunluğu ve izinlerine göre önerilen görev dağılımlarını inceleyin.",
    tokenHeading: "Güvenli yönetici erişimi",
    tokenPlaceholder: "Yönetici anahtarını girin",
    refresh: "Dağıtım planını yükle",
    tokenNotice: "Anahtar tarayıcıda saklanmaz ve yalnızca bu istek için kullanılır.",
    totalTasks: "İncelenen toplam görev",
    readyTasks: "İncelemeye hazır",
    blockedTasks: "Engellenmiş veya izinsiz",
    approvalTasks: "Sahip onayı gerekiyor",
    supportedRules: "Desteklenen kurallar",
    generatedAt: "Rapor oluşturulma zamanı",
    readinessTitle: "Dağıtıma hazırlık raporu",
    readinessDescription: "Ajan uygunluğu, gerekli izinler ve sahip onayı gereksinimi yeniden denetlenir. Hazır olmak otomatik atama anlamına gelmez.",
    readinessTotal: "Değerlendirilen görevler",
    readinessReady: "Elle incelemeye hazır",
    readinessApproval: "Sahip onayı gerekiyor",
    readinessBlocked: "Engellendi",
    safetyTitle: "Güvenlik durumu ve kısıtlamalar",
    decisionsTitle: "Görev dağıtım kararları",
    decisionsDescription: "Bunlar dağıtım politikası önerileridir. Görev sorumlularını veya kuyruğu değiştirmez.",
    rulesTitle: "Desteklenen dağıtım kuralları",
    rulesDescription: "Bu liste yalnızca tanımlı kuralı bulunan görev türlerini gösterir.",
    task: "Görev",
    taskType: "Görev türü",
    recommendedAgent: "Önerilen ajan",
    currentAgent: "Mevcut ajan",
    requiredPermission: "Gerekli izin",
    readiness: "Atamaya hazırlık",
    reason: "Değerlendirme nedeni",
    position: "Sıra",
    priority: "Öncelik",
    decisionStatus: "Karar durumu",
    attempts: "Deneme sayısı",
    risk: "Risk düzeyi",
    agent: "Ajan",
    permission: "İzin",
    ownerApproval: "Sahip onayı gerekiyor",
    manualReviewOnly: "Yalnızca elle incelemeye hazır",
    yesManualReview: "Evet; elle inceleme",
    yes: "Evet",
    no: "Hayır",
    noAgent: "Ajan yok",
    notAssigned: "Atanmadı",
    unknown: "Bilinmiyor",
    notRecorded: "Kaydedilmedi",
    noReadiness: "Hazırlığı değerlendirilecek görev yok.",
    noDecisions: "İncelenecek sırada bekleyen görev yok.",
    noRules: "Dağıtım kuralı kaydedilmedi.",
    enterToken: "Önce yönetici anahtarını girin.",
    loading: "Güvenli dağıtım planı yükleniyor...",
    invalidToken: "Yönetici anahtarı geçersiz.",
    loadFailed: "Dağıtım planı yüklenemedi. HTTP",
    missingReadiness: "Sunucu yanıtında hazırlık raporu bulunamadı.",
    loaded: "Plan ve hazırlık raporu yüklendi. Hiçbir görev atanmadı veya yürütülmedi.",
    unknownError: "Bilinmeyen hata",
    safeReadOnly: "Salt okunur",
    safeNoAutoAssignment: "Otomatik atama devre dışı",
    safeNoAutoExecution: "Otomatik yürütme devre dışı",
    safeNoPriorityChanges: "Otomatik öncelik değişiklikleri devre dışı",
    safeNoPaidAI: "Ücretli yapay zekâ devre dışı",
    safeNoExternalAI: "Harici yapay zekâ çağrıları devre dışı",
    safeOwnerApproval: "Kısıtlı görevler için sahip onayı gerekir",
    safePolicy: "Politika otomatik yürütmeyi devre dışı bırakıyor",
    safeReadiness: "Hazırlık değerlendirmesi salt okunurdur",
    safeReadinessAssignment: "Değerlendirmede otomatik atama devre dışı",
    safeReadinessExecution: "Değerlendirmede otomatik yürütme devre dışı",
    safeReadinessPaidAI: "Değerlendirmede ücretli yapay zekâ devre dışı",
    safeReadinessExternalAI: "Değerlendirmede harici yapay zekâ çağrıları devre dışı"
  },
  "zh-CN": {
    pageTitle: "智能体任务分配",
    description: "根据智能体的角色、可用状态和权限，查看系统建议的任务分配方案。",
    tokenHeading: "管理员安全访问",
    tokenPlaceholder: "输入管理员令牌",
    refresh: "加载分配方案",
    tokenNotice: "令牌不会保存在浏览器中，仅用于本次请求。",
    totalTasks: "已检查任务总数",
    readyTasks: "可供审核",
    blockedTasks: "已阻止或未授权",
    approvalTasks: "需要所有者批准",
    supportedRules: "支持的规则",
    generatedAt: "报告生成时间",
    readinessTitle: "分配准备情况报告",
    readinessDescription: "系统会再次检查智能体可用状态、所需权限和所有者批准要求。准备就绪不代表自动分配。",
    readinessTotal: "已评估任务",
    readinessReady: "可供人工审核",
    readinessApproval: "需要所有者批准",
    readinessBlocked: "已阻止",
    safetyTitle: "安全状态与限制",
    decisionsTitle: "任务分配决策",
    decisionsDescription: "这些是分配策略建议，不会更改任务负责人或队列。",
    rulesTitle: "支持的分配规则",
    rulesDescription: "此列表仅显示已定义规则的任务类型。",
    task: "任务",
    taskType: "任务类型",
    recommendedAgent: "建议的智能体",
    currentAgent: "当前智能体",
    requiredPermission: "所需权限",
    readiness: "分配准备情况",
    reason: "评估原因",
    position: "位置",
    priority: "优先级",
    decisionStatus: "决策状态",
    attempts: "尝试次数",
    risk: "风险级别",
    agent: "智能体",
    permission: "权限",
    ownerApproval: "需要所有者批准",
    manualReviewOnly: "仅可进行人工审核",
    yesManualReview: "是；人工审核",
    yes: "是",
    no: "否",
    noAgent: "没有智能体",
    notAssigned: "未分配",
    unknown: "未知",
    notRecorded: "未记录",
    noReadiness: "没有可评估准备情况的任务。",
    noDecisions: "当前没有待审核的排队任务。",
    noRules: "尚未记录分配规则。",
    enterToken: "请先输入管理员令牌。",
    loading: "正在加载安全分配方案...",
    invalidToken: "管理员令牌无效。",
    loadFailed: "加载分配方案失败。HTTP",
    missingReadiness: "服务器响应中缺少分配准备情况报告。",
    loaded: "方案和报告已加载。没有任务被分配或执行。",
    unknownError: "未知错误",
    safeReadOnly: "只读模式",
    safeNoAutoAssignment: "已禁用自动分配",
    safeNoAutoExecution: "已禁用自动执行",
    safeNoPriorityChanges: "已禁用自动更改优先级",
    safeNoPaidAI: "已禁用付费 AI",
    safeNoExternalAI: "已禁用外部 AI 调用",
    safeOwnerApproval: "受限任务需要所有者批准",
    safePolicy: "策略已禁用自动执行",
    safeReadiness: "准备情况评估为只读",
    safeReadinessAssignment: "评估期间已禁用自动分配",
    safeReadinessExecution: "评估期间已禁用自动执行",
    safeReadinessPaidAI: "评估期间已禁用付费 AI",
    safeReadinessExternalAI: "评估期间已禁用外部 AI 调用"
  }
};

const PAGE_ALIASES = [
  ["Agent Task Allocation", "extra.pageTitle"],
  ["Review the system's suggested task assignments based on agent roles, availability and permissions.", "extra.description"],
  ["Secure administrator access", "extra.tokenHeading"],
  ["Administrator token (ADMIN_API_TOKEN)", "token"],
  ["Enter administrator token", "extra.tokenPlaceholder"],
  ["Load allocation plan", "extra.refresh"],
  ["The token is not stored in the browser and is used only for this request.", "extra.tokenNotice"],
  ["Total tasks reviewed", "extra.totalTasks"],
  ["Ready for review", "extra.readyTasks"],
  ["Blocked or unauthorized", "extra.blockedTasks"],
  ["Requires owner approval", "extra.approvalTasks"],
  ["Supported rules", "extra.supportedRules"],
  ["Report generated", "extra.generatedAt"],
  ["Allocation readiness report", "extra.readinessTitle"],
  ["Agent availability, required permissions and owner approval requirements are checked again. Readiness does not mean automatic assignment.", "extra.readinessDescription"],
  ["Tasks evaluated", "extra.readinessTotal"],
  ["Ready for manual review", "extra.readinessReady"],
  ["Blocked", "extra.readinessBlocked"],
  ["Safety status and restrictions", "extra.safetyTitle"],
  ["Task allocation decisions", "extra.decisionsTitle"],
  ["These are allocation policy recommendations. They do not change task ownership or the queue.", "extra.decisionsDescription"],
  ["Supported allocation rules", "extra.rulesTitle"],
  ["This list shows only task types that currently have a defined system rule.", "extra.rulesDescription"],
  ["Task", "extra.task"],
  ["Task type", "extra.taskType"],
  ["Recommended agent", "extra.recommendedAgent"],
  ["Current agent", "extra.currentAgent"],
  ["Required permission", "extra.requiredPermission"],
  ["Assignment readiness", "extra.readiness"],
  ["Evaluation reason", "extra.reason"],
  ["Position", "extra.position"],
  ["Priority", "extra.priority"],
  ["Decision status", "extra.decisionStatus"],
  ["Attempts", "extra.attempts"],
  ["Risk level", "extra.risk"],
  ["Agent", "extra.agent"],
  ["Permission", "extra.permission"],
  ["Owner approval required", "extra.ownerApproval"],
  ["Ready for manual review only", "extra.manualReviewOnly"],
  ["Yes; manual review", "extra.yesManualReview"],
  ["Yes", "extra.yes"],
  ["No", "extra.no"],
  ["No agent", "extra.noAgent"],
  ["Not assigned", "extra.notAssigned"],
  ["Unknown", "extra.unknown"],
  ["Not recorded", "extra.notRecorded"],
  ["There are no tasks to evaluate for readiness.", "extra.noReadiness"],
  ["There are currently no queued tasks to review.", "extra.noDecisions"],
  ["No allocation rules have been recorded.", "extra.noRules"],
  ["Enter the administrator token first.", "extra.enterToken"],
  ["Loading the secure allocation plan...", "extra.loading"],
  ["The administrator token is invalid.", "extra.invalidToken"],
  ["Failed to load the allocation plan. HTTP", "extra.loadFailed"],
  ["The allocation readiness report is missing from the server response.", "extra.missingReadiness"],
  ["The plan and readiness report were loaded. No task was assigned or executed.", "extra.loaded"],
  ["Unknown error", "extra.unknownError"],
  ["Read-only", "extra.safeReadOnly"],
  ["Automatic assignment disabled", "extra.safeNoAutoAssignment"],
  ["Automatic execution disabled", "extra.safeNoAutoExecution"],
  ["Automatic priority changes disabled", "extra.safeNoPriorityChanges"],
  ["Paid AI disabled", "extra.safeNoPaidAI"],
  ["External AI calls disabled", "extra.safeNoExternalAI"],
  ["Owner approval required for restricted tasks", "extra.safeOwnerApproval"],
  ["Automatic execution disabled by policy", "extra.safePolicy"],
  ["Readiness evaluation is read-only", "extra.safeReadiness"],
  ["Automatic assignment disabled in readiness checks", "extra.safeReadinessAssignment"],
  ["Automatic execution disabled in readiness checks", "extra.safeReadinessExecution"],
  ["Paid AI disabled in readiness checks", "extra.safeReadinessPaidAI"],
  ["External AI calls disabled in readiness checks", "extra.safeReadinessExternalAI"],

  ["برنامه تخصیص وظایف ایجنت‌ها", "extra.pageTitle"],
  ["نمایش تصمیم پیشنهادی سیستم برای سپردن هر وظیفه به ایجنت مناسب، بر اساس نقش، وضعیت فعال بودن و مجوزهای ثبت‌شده.", "extra.description"],
  ["دسترسی امن مدیر", "extra.tokenHeading"],
  ["توکن مدیر (ADMIN_API_TOKEN)", "token"],
  ["توکن امنیتی را وارد کن", "extra.tokenPlaceholder"],
  ["دریافت برنامه تخصیص", "extra.refresh"],
  ["توکن در مرورگر ذخیره نمی‌شود و فقط برای درخواست فعلی استفاده می‌شود.", "extra.tokenNotice"],
  ["کل وظایف بررسی‌شده", "extra.totalTasks"],
  ["آماده تخصیص", "extra.readyTasks"],
  ["مسدود یا غیرمجاز", "extra.blockedTasks"],
  ["نیازمند تأیید مدیر", "extra.approvalTasks"],
  ["قواعد پشتیبانی‌شده", "extra.supportedRules"],
  ["زمان تولید گزارش", "extra.generatedAt"],
  ["گزارش آمادگی تخصیص", "extra.readinessTitle"],
  ["این گزارش دوباره فعال بودن ایجنت، مجوزهای لازم و نیاز به تأیید مدیر را بررسی می‌کند. آماده بودن به معنی تخصیص خودکار نیست.", "extra.readinessDescription"],
  ["کل وظایف ارزیابی‌شده", "extra.readinessTotal"],
  ["آماده بازبینی دستی", "extra.readinessReady"],
  ["نیازمند تأیید مالک", "extra.readinessApproval"],
  ["مسدود", "extra.readinessBlocked"],
  ["وضعیت ایمنی و محدودیت‌ها", "extra.safetyTitle"],
  ["تصمیم‌های تخصیص وظایف", "extra.decisionsTitle"],
  ["این تصمیم‌ها پیشنهادهای سیاست تخصیص هستند؛ هیچ تغییری در مسئولیت وظایف یا صف ایجاد نمی‌کنند.", "extra.decisionsDescription"],
  ["قواعد تخصیص پشتیبانی‌شده", "extra.rulesTitle"],
  ["این فهرست فقط نوع وظایفی را نشان می‌دهد که در حال حاضر برای آن‌ها قانون مشخصی در سیستم تعریف شده است.", "extra.rulesDescription"],
  ["وظیفه شماره ", "extra.task"],
  ["نوع وظیفه", "extra.taskType"],
  ["ایجنت پیشنهادی", "extra.recommendedAgent"],
  ["ایجنت فعلی", "extra.currentAgent"],
  ["مجوز موردنیاز", "extra.requiredPermission"],
  ["آمادگی واگذاری", "extra.readiness"],
  ["دلیل ارزیابی", "extra.reason"],
  ["جایگاه", "extra.position"],
  ["اولویت", "extra.priority"],
  ["وضعیت بررسی", "extra.decisionStatus"],
  ["تعداد تلاش‌ها", "extra.attempts"],
  ["سطح ریسک", "extra.risk"],
  ["ایجنت", "extra.agent"],
  ["مجوز", "extra.permission"],
  ["تأیید مالک الزامی است", "extra.ownerApproval"],
  ["فقط آماده بازبینی دستی", "extra.manualReviewOnly"],
  ["بله؛ بازبینی دستی", "extra.yesManualReview"],
  ["بله", "extra.yes"],
  ["خیر", "extra.no"],
  ["بدون ایجنت", "extra.noAgent"],
  ["تعیین نشده", "extra.notAssigned"],
  ["نامشخص", "extra.unknown"],
  ["ثبت نشده", "extra.notRecorded"],
  ["وظیفه‌ای برای ارزیابی آمادگی وجود ندارد.", "extra.noReadiness"],
  ["در حال حاضر وظیفه‌ای برای بررسی در صف وجود ندارد.", "extra.noDecisions"],
  ["قانون تخصیصی ثبت نشده است.", "extra.noRules"],
  ["ابتدا توکن مدیر را وارد کن.", "extra.enterToken"],
  ["در حال دریافت برنامه تخصیص امن...", "extra.loading"],
  ["توکن مدیر معتبر نیست.", "extra.invalidToken"],
  ["دریافت برنامه تخصیص ناموفق بود. HTTP", "extra.loadFailed"],
  ["گزارش آمادگی تخصیص در پاسخ سرور وجود ندارد.", "extra.missingReadiness"],
  ["برنامه و گزارش آمادگی با موفقیت دریافت شدند. هیچ وظیفه‌ای تخصیص یا اجرا نشد.", "extra.loaded"],
  ["خطای ناشناخته", "extra.unknownError"],
  ["فقط‌خواندنی", "extra.safeReadOnly"],
  ["تخصیص خودکار غیرفعال", "extra.safeNoAutoAssignment"],
  ["اجرای خودکار غیرفعال", "extra.safeNoAutoExecution"],
  ["تغییر خودکار اولویت غیرفعال", "extra.safeNoPriorityChanges"],
  ["هوش مصنوعی پولی غیرفعال", "extra.safeNoPaidAI"],
  ["فراخوانی هوش مصنوعی خارجی غیرفعال", "extra.safeNoExternalAI"],
  ["تأیید مدیر برای وظایف محدودشده", "extra.safeOwnerApproval"],
  ["سیاست بدون اجرای خودکار", "extra.safePolicy"],
  ["ارزیابی آمادگی فقط‌خواندنی", "extra.safeReadiness"],
  ["تخصیص خودکار در ارزیابی غیرفعال", "extra.safeReadinessAssignment"],
  ["اجرای خودکار در ارزیابی غیرفعال", "extra.safeReadinessExecution"],
  ["هوش مصنوعی پولی در ارزیابی غیرفعال", "extra.safeReadinessPaidAI"],
  ["فراخوانی هوش مصنوعی خارجی در ارزیابی غیرفعال", "extra.safeReadinessExternalAI"]
];

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function createAgentTaskAllocationLocalizationScript() {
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
        map.set(original.trim(), translated);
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
      if (original.endsWith(" ") && trimmed.startsWith(original.trim())) {
        const translated = map.get(original.trim());

        if (translated) {
          const start = source.match(/^\\s*/)?.[0] || "";
          const end = source.match(/\\s*$/)?.[0] || "";

          return start + translated +
            trimmed.slice(original.trim().length) + end;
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
    if (document.getElementById("agentTaskAllocationLanguage")) return;

    const main = document.querySelector("main");
    if (!main) return;

    const panel = document.createElement("section");
    panel.className = "panel";
    panel.id = "agentTaskAllocationLanguagePanel";

    const label = document.createElement("label");
    label.htmlFor = "agentTaskAllocationLanguage";

    const select = document.createElement("select");
    select.id = "agentTaskAllocationLanguage";
    select.name = "agentTaskAllocationLanguage";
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
      "agentTaskAllocationLanguage"
    );

    if (selector) {
      selector.value = currentLocale;

      const label = document.querySelector(
        'label[for="agentTaskAllocationLanguage"]'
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

export function localizeAgentTaskAllocationDashboardHtml(html) {
  if (typeof html !== "string") {
    throw new TypeError("Dashboard HTML must be a string.");
  }

  const script = createAgentTaskAllocationLocalizationScript();

  if (html.includes("</body>")) {
    return html.replace("</body>", script + "\n</body>");
  }

  return html + script;
}
