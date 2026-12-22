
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
    pageTitle: "Visual Plan Review",
    heading: "Review and approve visual plan",
    description: "Review the visual production plan for each episode. Approval alone does not authorize image generation, external AI calls or payments.",
    security: "Administrator access",
    adminToken: "Administrator token",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "Load available plans",
    selectPlan: "Select an available visual plan",
    selectPlanFirst: "Load the plan list first",
    selectPlanOption: "Select a plan",
    selectedPlanHint: "Selecting a plan automatically fills its ID below.",
    taskId: "Visual plan task ID",
    taskIdPlaceholder: "For example: 42",
    showPlan: "Show visual plan",
    tokenNotice: "The token is not stored in the browser and is used only for requests on this page.",
    summary: "Plan summary",
    title: "Title",
    scenes: "Scenes",
    shots: "Shots",
    batches: "Batches",
    visualShots: "Visual shots",
    inspectShots: "Review each shot. If changes are needed, write a correction note when rejecting the plan.",
    ownerDecision: "Owner decision",
    decisionNote: "Decision note or reason",
    notePlaceholder: "For example: The character appearance in shot two should match shot one.",
    approve: "Approve plan",
    reject: "Reject and request changes",
    decisionNotice: "This decision is recorded only in the review history. It does not execute any visual task.",
    reviewHistory: "Review history",
    noShots: "No visual shots are recorded in this plan.",
    shot: "Shot",
    assetId: "Shot ID",
    scene: "Scene",
    shotNumber: "Shot number",
    shotType: "Shot type",
    location: "Location",
    timeOfDay: "Time of day",
    aspectRatio: "Aspect ratio",
    characters: "Characters",
    cameraMovement: "Camera movement",
    imagePrompt: "Image prompt",
    status: "Status",
    imageGeneration: "Image generation",
    enabled: "Enabled",
    disabled: "Disabled",
    noReferences: "No references",
    reviewer: "Reviewer",
    approved: "Approved",
    rejected: "Rejected",
    noNote: "No note",
    noReviews: "No decisions have been recorded for this plan yet.",
    notRecorded: "Not recorded",
    loading: "Loading...",
    loadingPlans: "Loading available visual plans...",
    loadingPlan: "Loading plan and review history...",
    loadingDecision: "Recording owner decision...",
    enterToken: "Enter the administrator token first.",
    invalidToken: "The administrator token is invalid.",
    listFailed: "Could not load the plan list.",
    noPlans: "No available visual plans were found.",
    noPlansReady: "There are no visual plans ready yet.",
    invalidList: "The received plan list has an invalid structure.",
    plansReceived: "available plans received. Select one.",
    planSelected: "Plan selected. Now press Show visual plan.",
    invalidTaskId: "The task ID must be a positive whole number.",
    invalidTaskIdValue: "The task ID is invalid.",
    taskFailed: "Could not load the task.",
    invalidPlan: "This ID does not belong to a valid completed visual plan.",
    reviewFailed: "Could not load review history.",
    planLoaded: "The plan and its review history were loaded successfully.",
    reviewLoadFailed: "Could not load the plan.",
    openPlanFirst: "Open a valid plan first.",
    rejectionNoteRequired: "Write a reason or correction request before rejecting the plan.",
    approveConfirmation: "Are you sure you want to approve this visual plan?",
    rejectConfirmation: "Are you sure you want to reject this plan?",
    reviewSaved: "The decision was recorded.",
    approvalSaved: "Plan approval recorded. Image generation remains disabled.",
    rejectionSaved: "Plan rejection and correction note recorded. No images were generated.",
    saveFailed: "Could not record the decision.",
    historyRefreshFailed: "Could not reload the review history.",
    policy: "Review mode: human review only | Image generation: disabled | External AI: disabled | Payments: disabled | Publishing: disabled",
    reviewApproved: "Approval recorded.",
    reviewRejected: "Rejection recorded.",
    taskIdLabel: "ID ",
    sceneCount: " scenes",
    noTitle: "Untitled",
    planOption: "Plan",
    planNumber: "ID",
    reviewOnly: "Human review only",
    noImageCreated: "No images were created."
  },
  es: {
    pageTitle: "Revisión del plan visual",
    heading: "Revisar y aprobar el plan visual",
    description: "Revisa el plan de producción visual de cada episodio. La aprobación no autoriza por sí sola la generación de imágenes, las llamadas a IA externa ni los pagos.",
    security: "Acceso de administrador",
    adminToken: "Token de administrador",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "Cargar planes disponibles",
    selectPlan: "Seleccionar un plan visual disponible",
    selectPlanFirst: "Carga primero la lista de planes",
    selectPlanOption: "Selecciona un plan",
    selectedPlanHint: "Al seleccionar un plan, su ID se completa automáticamente abajo.",
    taskId: "ID de la tarea del plan visual",
    taskIdPlaceholder: "Por ejemplo: 42",
    showPlan: "Mostrar plan visual",
    tokenNotice: "El token no se guarda en el navegador y solo se utiliza para las solicitudes de esta página.",
    summary: "Resumen del plan",
    title: "Título",
    scenes: "Escenas",
    shots: "Planos",
    batches: "Lotes",
    visualShots: "Planos visuales",
    inspectShots: "Revisa cada plano. Si se necesitan cambios, escribe una nota de corrección al rechazar el plan.",
    ownerDecision: "Decisión del propietario",
    decisionNote: "Nota o motivo de la decisión",
    notePlaceholder: "Por ejemplo: La apariencia del personaje en el segundo plano debe coincidir con la del primero.",
    approve: "Aprobar plan",
    reject: "Rechazar y solicitar cambios",
    decisionNotice: "Esta decisión solo se registra en el historial de revisión. No ejecuta ninguna tarea visual.",
    reviewHistory: "Historial de revisión",
    noShots: "Este plan no contiene planos visuales.",
    shot: "Plano",
    assetId: "ID del plano",
    scene: "Escena",
    shotNumber: "Número de plano",
    shotType: "Tipo de plano",
    location: "Ubicación",
    timeOfDay: "Momento del día",
    aspectRatio: "Relación de aspecto",
    characters: "Personajes",
    cameraMovement: "Movimiento de cámara",
    imagePrompt: "Indicaciones para la imagen",
    status: "Estado",
    imageGeneration: "Generación de imágenes",
    enabled: "Activada",
    disabled: "Desactivada",
    noReferences: "Sin referencias",
    reviewer: "Revisor",
    approved: "Aprobado",
    rejected: "Rechazado",
    noNote: "Sin nota",
    noReviews: "Todavía no hay decisiones registradas para este plan.",
    notRecorded: "No registrado",
    loading: "Cargando...",
    loadingPlans: "Cargando planes visuales disponibles...",
    loadingPlan: "Cargando el plan y el historial de revisión...",
    loadingDecision: "Registrando la decisión del propietario...",
    enterToken: "Introduce primero el token de administrador.",
    invalidToken: "El token de administrador no es válido.",
    listFailed: "No se pudo cargar la lista de planes.",
    noPlans: "No se encontraron planes visuales disponibles.",
    noPlansReady: "Todavía no hay planes visuales preparados.",
    invalidList: "La estructura de la lista recibida no es válida.",
    plansReceived: "planes disponibles recibidos. Selecciona uno.",
    planSelected: "Plan seleccionado. Ahora pulsa Mostrar plan visual.",
    invalidTaskId: "El ID de la tarea debe ser un número entero positivo.",
    invalidTaskIdValue: "El ID de la tarea no es válido.",
    taskFailed: "No se pudo cargar la tarea.",
    invalidPlan: "Este ID no corresponde a un plan visual válido y completado.",
    reviewFailed: "No se pudo cargar el historial de revisión.",
    planLoaded: "El plan y su historial de revisión se cargaron correctamente.",
    reviewLoadFailed: "No se pudo cargar el plan.",
    openPlanFirst: "Abre primero un plan válido.",
    rejectionNoteRequired: "Escribe un motivo o una solicitud de corrección antes de rechazar el plan.",
    approveConfirmation: "¿Seguro que quieres aprobar este plan visual?",
    rejectConfirmation: "¿Seguro que quieres rechazar este plan?",
    reviewSaved: "La decisión se ha registrado.",
    approvalSaved: "Aprobación registrada. La generación de imágenes sigue desactivada.",
    rejectionSaved: "Rechazo y nota de corrección registrados. No se generaron imágenes.",
    saveFailed: "No se pudo registrar la decisión.",
    historyRefreshFailed: "No se pudo volver a cargar el historial de revisión.",
    policy: "Modo de revisión: solo revisión humana | Generación de imágenes: desactivada | IA externa: desactivada | Pagos: desactivados | Publicación: desactivada",
    reviewApproved: "Aprobación registrada.",
    reviewRejected: "Rechazo registrado.",
    taskIdLabel: "ID ",
    sceneCount: " escenas",
    noTitle: "Sin título",
    planOption: "Plan",
    planNumber: "ID",
    reviewOnly: "Solo revisión humana",
    noImageCreated: "No se generaron imágenes."
  },
  "pt-BR": {
    pageTitle: "Revisão do plano visual",
    heading: "Revisar e aprovar o plano visual",
    description: "Revise o plano de produção visual de cada episódio. A aprovação, por si só, não autoriza a geração de imagens, chamadas de IA externa ou pagamentos.",
    security: "Acesso do administrador",
    adminToken: "Token do administrador",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "Carregar planos disponíveis",
    selectPlan: "Selecionar um plano visual disponível",
    selectPlanFirst: "Carregue primeiro a lista de planos",
    selectPlanOption: "Selecione um plano",
    selectedPlanHint: "Ao selecionar um plano, seu ID será preenchido automaticamente abaixo.",
    taskId: "ID da tarefa do plano visual",
    taskIdPlaceholder: "Por exemplo: 42",
    showPlan: "Mostrar plano visual",
    tokenNotice: "O token não é armazenado no navegador e é usado apenas nas solicitações desta página.",
    summary: "Resumo do plano",
    title: "Título",
    scenes: "Cenas",
    shots: "Planos",
    batches: "Lotes",
    visualShots: "Planos visuais",
    inspectShots: "Revise cada plano. Se forem necessárias alterações, escreva uma nota de correção ao rejeitar o plano.",
    ownerDecision: "Decisão do proprietário",
    decisionNote: "Nota ou motivo da decisão",
    notePlaceholder: "Por exemplo: A aparência do personagem no segundo plano deve corresponder à do primeiro.",
    approve: "Aprovar plano",
    reject: "Rejeitar e solicitar alterações",
    decisionNotice: "Esta decisão é registrada apenas no histórico de revisão. Ela não executa nenhuma tarefa visual.",
    reviewHistory: "Histórico de revisão",
    noShots: "Nenhum plano visual foi registrado neste plano.",
    shot: "Plano",
    assetId: "ID do plano",
    scene: "Cena",
    shotNumber: "Número do plano",
    shotType: "Tipo de plano",
    location: "Local",
    timeOfDay: "Período do dia",
    aspectRatio: "Proporção da imagem",
    characters: "Personagens",
    cameraMovement: "Movimento de câmera",
    imagePrompt: "Prompt da imagem",
    status: "Status",
    imageGeneration: "Geração de imagens",
    enabled: "Ativada",
    disabled: "Desativada",
    noReferences: "Sem referências",
    reviewer: "Responsável pela revisão",
    approved: "Aprovado",
    rejected: "Rejeitado",
    noNote: "Sem observação",
    noReviews: "Ainda não há decisões registradas para este plano.",
    notRecorded: "Não registrado",
    loading: "Carregando...",
    loadingPlans: "Carregando planos visuais disponíveis...",
    loadingPlan: "Carregando o plano e o histórico de revisão...",
    loadingDecision: "Registrando a decisão do proprietário...",
    enterToken: "Informe primeiro o token do administrador.",
    invalidToken: "O token do administrador é inválido.",
    listFailed: "Não foi possível carregar a lista de planos.",
    noPlans: "Nenhum plano visual disponível foi encontrado.",
    noPlansReady: "Ainda não há planos visuais prontos.",
    invalidList: "A estrutura da lista recebida é inválida.",
    plansReceived: "planos disponíveis recebidos. Selecione um.",
    planSelected: "Plano selecionado. Agora clique em Mostrar plano visual.",
    invalidTaskId: "O ID da tarefa deve ser um número inteiro positivo.",
    invalidTaskIdValue: "O ID da tarefa é inválido.",
    taskFailed: "Não foi possível carregar a tarefa.",
    invalidPlan: "Este ID não corresponde a um plano visual válido e concluído.",
    reviewFailed: "Não foi possível carregar o histórico de revisão.",
    planLoaded: "O plano e seu histórico de revisão foram carregados com sucesso.",
    reviewLoadFailed: "Não foi possível carregar o plano.",
    openPlanFirst: "Abra primeiro um plano válido.",
    rejectionNoteRequired: "Escreva um motivo ou pedido de correção antes de rejeitar o plano.",
    approveConfirmation: "Tem certeza de que deseja aprovar este plano visual?",
    rejectConfirmation: "Tem certeza de que deseja rejeitar este plano?",
    reviewSaved: "A decisão foi registrada.",
    approvalSaved: "A aprovação foi registrada. A geração de imagens continua desativada.",
    rejectionSaved: "A rejeição e a nota de correção foram registradas. Nenhuma imagem foi gerada.",
    saveFailed: "Não foi possível registrar a decisão.",
    historyRefreshFailed: "Não foi possível recarregar o histórico de revisão.",
    policy: "Modo de revisão: somente revisão humana | Geração de imagens: desativada | IA externa: desativada | Pagamentos: desativados | Publicação: desativada",
    reviewApproved: "Aprovação registrada.",
    reviewRejected: "Rejeição registrada.",
    taskIdLabel: "ID ",
    sceneCount: " cenas",
    noTitle: "Sem título",
    planOption: "Plano",
    planNumber: "ID",
    reviewOnly: "Somente revisão humana",
    noImageCreated: "Nenhuma imagem foi gerada."
  },
  de: {
    pageTitle: "Visueller Plan – Überprüfung",
    heading: "Visuellen Plan prüfen und genehmigen",
    description: "Prüfe den visuellen Produktionsplan jeder Episode. Die Genehmigung allein erlaubt weder die Bilderstellung noch externe KI-Aufrufe oder Zahlungen.",
    security: "Administratorzugriff",
    adminToken: "Administrator-Token",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "Verfügbare Pläne laden",
    selectPlan: "Verfügbaren visuellen Plan auswählen",
    selectPlanFirst: "Lade zuerst die Planliste",
    selectPlanOption: "Plan auswählen",
    selectedPlanHint: "Bei der Auswahl eines Plans wird seine ID unten automatisch eingetragen.",
    taskId: "Aufgaben-ID des visuellen Plans",
    taskIdPlaceholder: "Zum Beispiel: 42",
    showPlan: "Visuellen Plan anzeigen",
    tokenNotice: "Das Token wird nicht im Browser gespeichert und nur für Anfragen auf dieser Seite verwendet.",
    summary: "Planübersicht",
    title: "Titel",
    scenes: "Szenen",
    shots: "Einstellungen",
    batches: "Pakete",
    visualShots: "Visuelle Einstellungen",
    inspectShots: "Prüfe jede Einstellung. Falls Änderungen nötig sind, schreibe beim Ablehnen des Plans eine Korrektur.",
    ownerDecision: "Entscheidung des Eigentümers",
    decisionNote: "Entscheidungsnotiz oder Begründung",
    notePlaceholder: "Zum Beispiel: Das Aussehen der Figur in Einstellung zwei muss mit Einstellung eins übereinstimmen.",
    approve: "Plan genehmigen",
    reject: "Ablehnen und Änderungen anfordern",
    decisionNotice: "Diese Entscheidung wird nur im Prüfverlauf gespeichert. Sie führt keine visuellen Aufgaben aus.",
    reviewHistory: "Prüfverlauf",
    noShots: "In diesem Plan sind keine visuellen Einstellungen gespeichert.",
    shot: "Einstellung",
    assetId: "Einstellungs-ID",
    scene: "Szene",
    shotNumber: "Einstellungsnummer",
    shotType: "Einstellungstyp",
    location: "Ort",
    timeOfDay: "Tageszeit",
    aspectRatio: "Seitenverhältnis",
    characters: "Figuren",
    cameraMovement: "Kamerabewegung",
    imagePrompt: "Bildbeschreibung",
    status: "Status",
    imageGeneration: "Bilderstellung",
    enabled: "Aktiviert",
    disabled: "Deaktiviert",
    noReferences: "Keine Referenzen",
    reviewer: "Prüfer",
    approved: "Genehmigt",
    rejected: "Abgelehnt",
    noNote: "Keine Notiz",
    noReviews: "Für diesen Plan wurden noch keine Entscheidungen gespeichert.",
    notRecorded: "Nicht erfasst",
    loading: "Wird geladen...",
    loadingPlans: "Verfügbare visuelle Pläne werden geladen...",
    loadingPlan: "Plan und Prüfverlauf werden geladen...",
    loadingDecision: "Entscheidung des Eigentümers wird gespeichert...",
    enterToken: "Gib zuerst das Administrator-Token ein.",
    invalidToken: "Das Administrator-Token ist ungültig.",
    listFailed: "Die Planliste konnte nicht geladen werden.",
    noPlans: "Keine verfügbaren visuellen Pläne gefunden.",
    noPlansReady: "Es sind noch keine visuellen Pläne bereit.",
    invalidList: "Die empfangene Planliste hat eine ungültige Struktur.",
    plansReceived: "verfügbare Pläne empfangen. Wähle einen aus.",
    planSelected: "Plan ausgewählt. Klicke jetzt auf Visuellen Plan anzeigen.",
    invalidTaskId: "Die Aufgaben-ID muss eine positive ganze Zahl sein.",
    invalidTaskIdValue: "Die Aufgaben-ID ist ungültig.",
    taskFailed: "Die Aufgabe konnte nicht geladen werden.",
    invalidPlan: "Diese ID gehört nicht zu einem gültigen, abgeschlossenen visuellen Plan.",
    reviewFailed: "Der Prüfverlauf konnte nicht geladen werden.",
    planLoaded: "Plan und Prüfverlauf wurden erfolgreich geladen.",
    reviewLoadFailed: "Der Plan konnte nicht geladen werden.",
    openPlanFirst: "Öffne zuerst einen gültigen Plan.",
    rejectionNoteRequired: "Gib vor der Ablehnung einen Grund oder eine Korrekturanforderung ein.",
    approveConfirmation: "Möchtest du diesen visuellen Plan wirklich genehmigen?",
    rejectConfirmation: "Möchtest du diesen Plan wirklich ablehnen?",
    reviewSaved: "Die Entscheidung wurde gespeichert.",
    approvalSaved: "Genehmigung gespeichert. Die Bilderstellung bleibt deaktiviert.",
    rejectionSaved: "Ablehnung und Korrekturhinweis gespeichert. Es wurden keine Bilder erstellt.",
    saveFailed: "Die Entscheidung konnte nicht gespeichert werden.",
    historyRefreshFailed: "Der Prüfverlauf konnte nicht erneut geladen werden.",
    policy: "Prüfmodus: nur menschliche Prüfung | Bilderstellung: deaktiviert | Externe KI: deaktiviert | Zahlungen: deaktiviert | Veröffentlichung: deaktiviert",
    reviewApproved: "Genehmigung gespeichert.",
    reviewRejected: "Ablehnung gespeichert.",
    taskIdLabel: "ID ",
    sceneCount: " Szenen",
    noTitle: "Ohne Titel",
    planOption: "Plan",
    planNumber: "ID",
    reviewOnly: "Nur menschliche Prüfung",
    noImageCreated: "Es wurden keine Bilder erstellt."
  },
  fr: {
    pageTitle: "Révision du plan visuel",
    heading: "Examiner et approuver le plan visuel",
    description: "Examinez le plan de production visuelle de chaque épisode. L’approbation seule n’autorise ni la génération d’images, ni les appels à une IA externe, ni les paiements.",
    security: "Accès administrateur",
    adminToken: "Jeton administrateur",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "Charger les plans disponibles",
    selectPlan: "Sélectionner un plan visuel disponible",
    selectPlanFirst: "Chargez d’abord la liste des plans",
    selectPlanOption: "Sélectionner un plan",
    selectedPlanHint: "La sélection d’un plan renseigne automatiquement son identifiant ci-dessous.",
    taskId: "Identifiant de la tâche du plan visuel",
    taskIdPlaceholder: "Par exemple : 42",
    showPlan: "Afficher le plan visuel",
    tokenNotice: "Le jeton n’est pas enregistré dans le navigateur et sert uniquement aux requêtes de cette page.",
    summary: "Résumé du plan",
    title: "Titre",
    scenes: "Scènes",
    shots: "Plans",
    batches: "Lots",
    visualShots: "Plans visuels",
    inspectShots: "Examinez chaque plan. Si des changements sont nécessaires, rédigez une note de correction lors du rejet.",
    ownerDecision: "Décision du propriétaire",
    decisionNote: "Note ou motif de la décision",
    notePlaceholder: "Par exemple : L’apparence du personnage dans le deuxième plan doit correspondre à celle du premier.",
    approve: "Approuver le plan",
    reject: "Rejeter et demander des modifications",
    decisionNotice: "Cette décision est uniquement ajoutée à l’historique de révision. Elle n’exécute aucune tâche visuelle.",
    reviewHistory: "Historique des révisions",
    noShots: "Aucun plan visuel n’est enregistré dans ce plan.",
    shot: "Plan",
    assetId: "ID du plan",
    scene: "Scène",
    shotNumber: "Numéro du plan",
    shotType: "Type de plan",
    location: "Lieu",
    timeOfDay: "Moment de la journée",
    aspectRatio: "Format d’image",
    characters: "Personnages",
    cameraMovement: "Mouvement de caméra",
    imagePrompt: "Consigne d’image",
    status: "Statut",
    imageGeneration: "Génération d’images",
    enabled: "Activée",
    disabled: "Désactivée",
    noReferences: "Aucune référence",
    reviewer: "Évaluateur",
    approved: "Approuvé",
    rejected: "Rejeté",
    noNote: "Aucune note",
    noReviews: "Aucune décision n’a encore été enregistrée pour ce plan.",
    notRecorded: "Non enregistré",
    loading: "Chargement...",
    loadingPlans: "Chargement des plans visuels disponibles...",
    loadingPlan: "Chargement du plan et de l’historique des révisions...",
    loadingDecision: "Enregistrement de la décision du propriétaire...",
    enterToken: "Saisissez d’abord le jeton administrateur.",
    invalidToken: "Le jeton administrateur est invalide.",
    listFailed: "Impossible de charger la liste des plans.",
    noPlans: "Aucun plan visuel disponible n’a été trouvé.",
    noPlansReady: "Aucun plan visuel n’est encore prêt.",
    invalidList: "La structure de la liste reçue est invalide.",
    plansReceived: "plans disponibles reçus. Sélectionnez-en un.",
    planSelected: "Plan sélectionné. Cliquez maintenant sur Afficher le plan visuel.",
    invalidTaskId: "L’identifiant de tâche doit être un entier positif.",
    invalidTaskIdValue: "L’identifiant de tâche est invalide.",
    taskFailed: "Impossible de charger la tâche.",
    invalidPlan: "Cet identifiant ne correspond pas à un plan visuel valide et terminé.",
    reviewFailed: "Impossible de charger l’historique des révisions.",
    planLoaded: "Le plan et son historique ont été chargés avec succès.",
    reviewLoadFailed: "Impossible de charger le plan.",
    openPlanFirst: "Ouvrez d’abord un plan valide.",
    rejectionNoteRequired: "Indiquez un motif ou une demande de correction avant de rejeter le plan.",
    approveConfirmation: "Voulez-vous vraiment approuver ce plan visuel ?",
    rejectConfirmation: "Voulez-vous vraiment rejeter ce plan ?",
    reviewSaved: "La décision a été enregistrée.",
    approvalSaved: "Approbation enregistrée. La génération d’images reste désactivée.",
    rejectionSaved: "Rejet et note de correction enregistrés. Aucune image n’a été générée.",
    saveFailed: "Impossible d’enregistrer la décision.",
    historyRefreshFailed: "Impossible de recharger l’historique des révisions.",
    policy: "Mode de révision : contrôle humain uniquement | Génération d’images : désactivée | IA externe : désactivée | Paiements : désactivés | Publication : désactivée",
    reviewApproved: "Approbation enregistrée.",
    reviewRejected: "Rejet enregistré.",
    taskIdLabel: "ID ",
    sceneCount: " scènes",
    noTitle: "Sans titre",
    planOption: "Plan",
    planNumber: "ID",
    reviewOnly: "Contrôle humain uniquement",
    noImageCreated: "Aucune image n’a été générée."
  },
  ru: {
    pageTitle: "Проверка визуального плана",
    heading: "Проверка и утверждение визуального плана",
    description: "Проверьте визуальный план производства каждого эпизода. Само по себе утверждение не разрешает создание изображений, обращения к внешнему ИИ или платежи.",
    security: "Доступ администратора",
    adminToken: "Токен администратора",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "Загрузить доступные планы",
    selectPlan: "Выбрать доступный визуальный план",
    selectPlanFirst: "Сначала загрузите список планов",
    selectPlanOption: "Выберите план",
    selectedPlanHint: "После выбора плана его ID автоматически появится ниже.",
    taskId: "ID задачи визуального плана",
    taskIdPlaceholder: "Например: 42",
    showPlan: "Показать визуальный план",
    tokenNotice: "Токен не сохраняется в браузере и используется только для запросов на этой странице.",
    summary: "Сводка плана",
    title: "Название",
    scenes: "Сцены",
    shots: "Кадры",
    batches: "Пакеты",
    visualShots: "Визуальные кадры",
    inspectShots: "Проверьте каждый кадр. Если нужны изменения, укажите замечание при отклонении плана.",
    ownerDecision: "Решение владельца",
    decisionNote: "Примечание или причина решения",
    notePlaceholder: "Например: внешний вид персонажа во втором кадре должен совпадать с первым.",
    approve: "Утвердить план",
    reject: "Отклонить и запросить изменения",
    decisionNotice: "Решение записывается только в историю проверки. Оно не запускает визуальные задачи.",
    reviewHistory: "История проверок",
    noShots: "В этом плане нет записанных визуальных кадров.",
    shot: "Кадр",
    assetId: "ID кадра",
    scene: "Сцена",
    shotNumber: "Номер кадра",
    shotType: "Тип кадра",
    location: "Место",
    timeOfDay: "Время суток",
    aspectRatio: "Соотношение сторон",
    characters: "Персонажи",
    cameraMovement: "Движение камеры",
    imagePrompt: "Описание изображения",
    status: "Статус",
    imageGeneration: "Создание изображений",
    enabled: "Включено",
    disabled: "Выключено",
    noReferences: "Нет ссылок",
    reviewer: "Проверяющий",
    approved: "Утверждено",
    rejected: "Отклонено",
    noNote: "Без примечания",
    noReviews: "Для этого плана пока нет записанных решений.",
    notRecorded: "Не записано",
    loading: "Загрузка...",
    loadingPlans: "Загрузка доступных визуальных планов...",
    loadingPlan: "Загрузка плана и истории проверок...",
    loadingDecision: "Запись решения владельца...",
    enterToken: "Сначала введите токен администратора.",
    invalidToken: "Токен администратора недействителен.",
    listFailed: "Не удалось загрузить список планов.",
    noPlans: "Доступные визуальные планы не найдены.",
    noPlansReady: "Пока нет готовых визуальных планов.",
    invalidList: "Полученный список планов имеет неверную структуру.",
    plansReceived: "доступных планов получено. Выберите один.",
    planSelected: "План выбран. Теперь нажмите Показать визуальный план.",
    invalidTaskId: "ID задачи должен быть положительным целым числом.",
    invalidTaskIdValue: "Недопустимый ID задачи.",
    taskFailed: "Не удалось загрузить задачу.",
    invalidPlan: "Этот ID не относится к действительному завершённому визуальному плану.",
    reviewFailed: "Не удалось загрузить историю проверок.",
    planLoaded: "План и история проверок успешно загружены.",
    reviewLoadFailed: "Не удалось загрузить план.",
    openPlanFirst: "Сначала откройте действительный план.",
    rejectionNoteRequired: "Перед отклонением плана укажите причину или запрос на исправление.",
    approveConfirmation: "Вы уверены, что хотите утвердить этот визуальный план?",
    rejectConfirmation: "Вы уверены, что хотите отклонить этот план?",
    reviewSaved: "Решение записано.",
    approvalSaved: "Утверждение записано. Создание изображений по-прежнему выключено.",
    rejectionSaved: "Отклонение и замечание записаны. Изображения не создавались.",
    saveFailed: "Не удалось записать решение.",
    historyRefreshFailed: "Не удалось обновить историю проверок.",
    policy: "Режим проверки: только проверка человеком | Создание изображений: выключено | Внешний ИИ: выключен | Платежи: выключены | Публикация: выключена",
    reviewApproved: "Утверждение записано.",
    reviewRejected: "Отклонение записано.",
    taskIdLabel: "ID ",
    sceneCount: " сцен",
    noTitle: "Без названия",
    planOption: "План",
    planNumber: "ID",
    reviewOnly: "Только проверка человеком",
    noImageCreated: "Изображения не создавались."
  },
  fa: {
    pageTitle: "بازبینی طرح تصویری",
    heading: "بازبینی و پذیرش طرح تصویری",
    description: "در این صفحه می‌توانی برنامه تصویری هر بخش را بررسی کنی. پذیرش این طرح به‌تنهایی اجازه ساخت تصویر، فراخوانی هوش مصنوعی بیرونی یا پرداخت هزینه نمی‌دهد.",
    security: "دسترسی امن مدیر",
    adminToken: "توکن مدیر",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "دریافت فهرست طرح‌های آماده",
    selectPlan: "گزینش طرح تصویری آماده",
    selectPlanFirst: "نخست فهرست طرح‌ها را دریافت کن",
    selectPlanOption: "یک طرح را برگزین",
    selectedPlanHint: "با گزینش یک طرح، شناسه آن خودکار در کادر پایین نوشته می‌شود.",
    taskId: "شناسه کار طرح تصویری",
    taskIdPlaceholder: "برای نمونه: 42",
    showPlan: "نمایش طرح تصویری",
    tokenNotice: "توکن در مرورگر نگهداری نمی‌شود و تنها برای درخواست‌های همین صفحه به کار می‌رود.",
    summary: "چکیده طرح",
    title: "عنوان",
    scenes: "صحنه‌ها",
    shots: "نماها",
    batches: "بسته‌ها",
    visualShots: "نماهای تصویری",
    inspectShots: "هر نما را بررسی کن. اگر نیاز به دگرگونی دارد، هنگام رد طرح یادداشت اصلاحی بنویس.",
    ownerDecision: "تصمیم مالک",
    decisionNote: "یادداشت یا چرایی تصمیم",
    notePlaceholder: "برای نمونه: چهره کاراکتر در نمای دوم باید با نمای نخست هماهنگ باشد.",
    approve: "پذیرش طرح",
    reject: "رد و درخواست بازنگری",
    decisionNotice: "این تصمیم تنها در پیشینه بازبینی ثبت می‌شود و هیچ کار تصویری را اجرا نمی‌کند.",
    reviewHistory: "پیشینه بازبینی",
    noShots: "هیچ نمای تصویری در این طرح ثبت نشده است.",
    shot: "نما",
    assetId: "شناسه نما",
    scene: "صحنه",
    shotNumber: "شماره نما",
    shotType: "گونه نما",
    location: "جایگاه",
    timeOfDay: "زمان روز",
    aspectRatio: "نسبت تصویر",
    characters: "کاراکترها",
    cameraMovement: "جنبش دوربین",
    imagePrompt: "راهنمای تصویر",
    status: "وضعیت",
    imageGeneration: "ساخت تصویر",
    enabled: "روشن",
    disabled: "خاموش",
    noReferences: "بدون ارجاع",
    reviewer: "بازبین",
    approved: "پذیرفته‌شده",
    rejected: "ردشده",
    noNote: "بدون یادداشت",
    noReviews: "هنوز هیچ تصمیمی برای این طرح ثبت نشده است.",
    notRecorded: "ثبت نشده",
    loading: "در حال بارگذاری...",
    loadingPlans: "در حال دریافت فهرست طرح‌های تصویری آماده...",
    loadingPlan: "در حال دریافت طرح و پیشینه بازبینی...",
    loadingDecision: "در حال ثبت تصمیم مالک...",
    enterToken: "نخست توکن مدیر را وارد کن.",
    invalidToken: "توکن مدیر درست نیست.",
    listFailed: "دریافت فهرست طرح‌ها انجام نشد.",
    noPlans: "هیچ طرح تصویری آماده‌ای پیدا نشد.",
    noPlansReady: "هنوز طرح تصویری آماده‌ای وجود ندارد.",
    invalidList: "ساختار فهرست دریافتی درست نیست.",
    plansReceived: "طرح آماده دریافت شد. یکی را برگزین.",
    planSelected: "طرح برگزیده شد. اکنون دکمه نمایش طرح تصویری را بزن.",
    invalidTaskId: "شناسه کار باید یک عدد صحیح بزرگ‌تر از صفر باشد.",
    invalidTaskIdValue: "شناسه کار درست نیست.",
    taskFailed: "دریافت کار انجام نشد.",
    invalidPlan: "این شناسه به یک برنامه تصویری کامل و درست تعلق ندارد.",
    reviewFailed: "دریافت پیشینه بازبینی انجام نشد.",
    planLoaded: "طرح و پیشینه بازبینی آن با موفقیت دریافت شد.",
    reviewLoadFailed: "دریافت طرح انجام نشد.",
    openPlanFirst: "نخست یک طرح درست را باز کن.",
    rejectionNoteRequired: "برای رد طرح، چرایی یا درخواست بازنگری را بنویس.",
    approveConfirmation: "آیا از پذیرش این طرح تصویری اطمینان داری؟",
    rejectConfirmation: "آیا می‌خواهی این طرح را رد کنی؟",
    reviewSaved: "تصمیم ثبت شد.",
    approvalSaved: "پذیرش طرح ثبت شد. ساخت تصویر همچنان خاموش است.",
    rejectionSaved: "رد طرح و یادداشت بازنگری ثبت شد. هیچ تصویری ساخته نشد.",
    saveFailed: "ثبت تصمیم انجام نشد.",
    historyRefreshFailed: "دریافت دوباره پیشینه بازبینی انجام نشد.",
    policy: "شیوه بازبینی: تنها بررسی انسانی | ساخت تصویر: خاموش | هوش مصنوعی بیرونی: خاموش | پرداخت: خاموش | انتشار: خاموش",
    reviewApproved: "پذیرش ثبت شد.",
    reviewRejected: "رد طرح ثبت شد.",
    taskIdLabel: "شناسه ",
    sceneCount: " صحنه",
    noTitle: "بدون عنوان",
    planOption: "طرح",
    planNumber: "شناسه",
    reviewOnly: "تنها بررسی انسانی",
    noImageCreated: "هیچ تصویری ساخته نشد."
  },
  ar: {
    pageTitle: "مراجعة الخطة المرئية",
    heading: "مراجعة الخطة المرئية واعتمادها",
    description: "يمكنك مراجعة خطة الإنتاج المرئي لكل حلقة. الاعتماد وحده لا يسمح بإنشاء الصور أو استخدام الذكاء الاصطناعي الخارجي أو إجراء المدفوعات.",
    security: "دخول المسؤول",
    adminToken: "رمز المسؤول",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "تحميل الخطط المتاحة",
    selectPlan: "اختيار خطة مرئية متاحة",
    selectPlanFirst: "حمّل قائمة الخطط أولاً",
    selectPlanOption: "اختر خطة",
    selectedPlanHint: "عند اختيار خطة، سيُملأ معرّفها تلقائياً أدناه.",
    taskId: "معرّف مهمة الخطة المرئية",
    taskIdPlaceholder: "مثال: 42",
    showPlan: "عرض الخطة المرئية",
    tokenNotice: "لا يُحفظ الرمز في المتصفح ويُستخدم فقط لطلبات هذه الصفحة.",
    summary: "ملخص الخطة",
    title: "العنوان",
    scenes: "المشاهد",
    shots: "اللقطات",
    batches: "المجموعات",
    visualShots: "اللقطات المرئية",
    inspectShots: "راجع كل لقطة. إذا كانت هناك حاجة إلى تعديلات، فاكتب ملاحظة عند رفض الخطة.",
    ownerDecision: "قرار المالك",
    decisionNote: "ملاحظة القرار أو سببه",
    notePlaceholder: "مثال: يجب أن يتطابق مظهر الشخصية في اللقطة الثانية مع اللقطة الأولى.",
    approve: "اعتماد الخطة",
    reject: "رفض وطلب تعديلات",
    decisionNotice: "يُسجل هذا القرار في سجل المراجعة فقط، ولا ينفذ أي مهمة مرئية.",
    reviewHistory: "سجل المراجعة",
    noShots: "لا توجد لقطات مرئية مسجلة في هذه الخطة.",
    shot: "لقطة",
    assetId: "معرّف اللقطة",
    scene: "المشهد",
    shotNumber: "رقم اللقطة",
    shotType: "نوع اللقطة",
    location: "الموقع",
    timeOfDay: "وقت اليوم",
    aspectRatio: "نسبة العرض إلى الارتفاع",
    characters: "الشخصيات",
    cameraMovement: "حركة الكاميرا",
    imagePrompt: "وصف الصورة",
    status: "الحالة",
    imageGeneration: "إنشاء الصور",
    enabled: "مفعّل",
    disabled: "معطّل",
    noReferences: "لا توجد مراجع",
    reviewer: "المراجع",
    approved: "تم الاعتماد",
    rejected: "مرفوض",
    noNote: "لا توجد ملاحظة",
    noReviews: "لم تُسجل أي قرارات لهذه الخطة بعد.",
    notRecorded: "غير مسجل",
    loading: "جارٍ التحميل...",
    loadingPlans: "جارٍ تحميل الخطط المرئية المتاحة...",
    loadingPlan: "جارٍ تحميل الخطة وسجل المراجعة...",
    loadingDecision: "جارٍ تسجيل قرار المالك...",
    enterToken: "أدخل رمز المسؤول أولاً.",
    invalidToken: "رمز المسؤول غير صالح.",
    listFailed: "تعذر تحميل قائمة الخطط.",
    noPlans: "لم يتم العثور على خطط مرئية متاحة.",
    noPlansReady: "لا توجد خطط مرئية جاهزة بعد.",
    invalidList: "بنية قائمة الخطط المستلمة غير صالحة.",
    plansReceived: "تم استلام الخطط المتاحة. اختر واحدة.",
    planSelected: "تم اختيار الخطة. اضغط الآن على عرض الخطة المرئية.",
    invalidTaskId: "يجب أن يكون معرّف المهمة عدداً صحيحاً موجباً.",
    invalidTaskIdValue: "معرّف المهمة غير صالح.",
    taskFailed: "تعذر تحميل المهمة.",
    invalidPlan: "هذا المعرّف لا يشير إلى خطة مرئية مكتملة وصالحة.",
    reviewFailed: "تعذر تحميل سجل المراجعة.",
    planLoaded: "تم تحميل الخطة وسجل المراجعة بنجاح.",
    reviewLoadFailed: "تعذر تحميل الخطة.",
    openPlanFirst: "افتح خطة صالحة أولاً.",
    rejectionNoteRequired: "اكتب سبباً أو طلب تعديل قبل رفض الخطة.",
    approveConfirmation: "هل أنت متأكد من اعتماد هذه الخطة المرئية؟",
    rejectConfirmation: "هل تريد رفض هذه الخطة؟",
    reviewSaved: "تم تسجيل القرار.",
    approvalSaved: "تم تسجيل الاعتماد. لا يزال إنشاء الصور معطلاً.",
    rejectionSaved: "تم تسجيل الرفض وملاحظة التعديل. لم يتم إنشاء أي صور.",
    saveFailed: "تعذر تسجيل القرار.",
    historyRefreshFailed: "تعذر إعادة تحميل سجل المراجعة.",
    policy: "وضع المراجعة: مراجعة بشرية فقط | إنشاء الصور: معطّل | الذكاء الاصطناعي الخارجي: معطّل | المدفوعات: معطّلة | النشر: معطّل",
    reviewApproved: "تم تسجيل الاعتماد.",
    reviewRejected: "تم تسجيل الرفض.",
    taskIdLabel: "المعرّف ",
    sceneCount: " مشاهد",
    noTitle: "بلا عنوان",
    planOption: "خطة",
    planNumber: "المعرّف",
    reviewOnly: "مراجعة بشرية فقط",
    noImageCreated: "لم يتم إنشاء أي صور."
  },
  tr: {
    pageTitle: "Görsel plan incelemesi",
    heading: "Görsel planı incele ve onayla",
    description: "Her bölümün görsel üretim planını inceleyebilirsin. Onay tek başına görsel üretimine, harici yapay zekâ çağrılarına veya ödemelere izin vermez.",
    security: "Yönetici erişimi",
    adminToken: "Yönetici anahtarı",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "Kullanılabilir planları yükle",
    selectPlan: "Kullanılabilir bir görsel plan seç",
    selectPlanFirst: "Önce plan listesini yükle",
    selectPlanOption: "Bir plan seç",
    selectedPlanHint: "Bir plan seçildiğinde kimliği aşağıya otomatik olarak yazılır.",
    taskId: "Görsel plan görev kimliği",
    taskIdPlaceholder: "Örneğin: 42",
    showPlan: "Görsel planı göster",
    tokenNotice: "Anahtar tarayıcıda saklanmaz ve yalnızca bu sayfadaki isteklerde kullanılır.",
    summary: "Plan özeti",
    title: "Başlık",
    scenes: "Sahneler",
    shots: "Çekimler",
    batches: "Gruplar",
    visualShots: "Görsel çekimler",
    inspectShots: "Her çekimi incele. Değişiklik gerekiyorsa planı reddederken düzeltme notu yaz.",
    ownerDecision: "Sahip kararı",
    decisionNote: "Karar notu veya nedeni",
    notePlaceholder: "Örneğin: İkinci çekimdeki karakter görünümü ilk çekimle aynı olmalı.",
    approve: "Planı onayla",
    reject: "Reddet ve değişiklik iste",
    decisionNotice: "Bu karar yalnızca inceleme geçmişine kaydedilir. Herhangi bir görsel görevi çalıştırmaz.",
    reviewHistory: "İnceleme geçmişi",
    noShots: "Bu planda kayıtlı görsel çekim yok.",
    shot: "Çekim",
    assetId: "Çekim kimliği",
    scene: "Sahne",
    shotNumber: "Çekim numarası",
    shotType: "Çekim türü",
    location: "Konum",
    timeOfDay: "Günün saati",
    aspectRatio: "En-boy oranı",
    characters: "Karakterler",
    cameraMovement: "Kamera hareketi",
    imagePrompt: "Görsel istemi",
    status: "Durum",
    imageGeneration: "Görsel üretimi",
    enabled: "Açık",
    disabled: "Kapalı",
    noReferences: "Referans yok",
    reviewer: "İnceleyen",
    approved: "Onaylandı",
    rejected: "Reddedildi",
    noNote: "Not yok",
    noReviews: "Bu plan için henüz karar kaydedilmedi.",
    notRecorded: "Kaydedilmedi",
    loading: "Yükleniyor...",
    loadingPlans: "Kullanılabilir görsel planlar yükleniyor...",
    loadingPlan: "Plan ve inceleme geçmişi yükleniyor...",
    loadingDecision: "Sahip kararı kaydediliyor...",
    enterToken: "Önce yönetici anahtarını gir.",
    invalidToken: "Yönetici anahtarı geçersiz.",
    listFailed: "Plan listesi yüklenemedi.",
    noPlans: "Kullanılabilir görsel plan bulunamadı.",
    noPlansReady: "Henüz hazır görsel plan yok.",
    invalidList: "Alınan plan listesinin yapısı geçersiz.",
    plansReceived: "kullanılabilir plan alındı. Birini seç.",
    planSelected: "Plan seçildi. Şimdi Görsel planı göster düğmesine bas.",
    invalidTaskId: "Görev kimliği pozitif bir tam sayı olmalıdır.",
    invalidTaskIdValue: "Görev kimliği geçersiz.",
    taskFailed: "Görev yüklenemedi.",
    invalidPlan: "Bu kimlik geçerli ve tamamlanmış bir görsel plana ait değil.",
    reviewFailed: "İnceleme geçmişi yüklenemedi.",
    planLoaded: "Plan ve inceleme geçmişi başarıyla yüklendi.",
    reviewLoadFailed: "Plan yüklenemedi.",
    openPlanFirst: "Önce geçerli bir plan aç.",
    rejectionNoteRequired: "Planı reddetmeden önce bir neden veya düzeltme isteği yaz.",
    approveConfirmation: "Bu görsel planı onaylamak istediğinden emin misin?",
    rejectConfirmation: "Bu planı reddetmek istiyor musun?",
    reviewSaved: "Karar kaydedildi.",
    approvalSaved: "Plan onayı kaydedildi. Görsel üretimi hâlâ kapalı.",
    rejectionSaved: "Ret kararı ve düzeltme notu kaydedildi. Hiçbir görsel üretilmedi.",
    saveFailed: "Karar kaydedilemedi.",
    historyRefreshFailed: "İnceleme geçmişi yeniden yüklenemedi.",
    policy: "İnceleme modu: yalnızca insan incelemesi | Görsel üretimi: kapalı | Harici yapay zekâ: kapalı | Ödemeler: kapalı | Yayınlama: kapalı",
    reviewApproved: "Onay kaydedildi.",
    reviewRejected: "Ret kaydedildi.",
    taskIdLabel: "Kimlik ",
    sceneCount: " sahne",
    noTitle: "Başlıksız",
    planOption: "Plan",
    planNumber: "Kimlik",
    reviewOnly: "Yalnızca insan incelemesi",
    noImageCreated: "Hiçbir görsel üretilmedi."
  },
  "zh-CN": {
    pageTitle: "视觉方案审核",
    heading: "审核并批准视觉方案",
    description: "在此查看每集的视觉制作方案。批准本身不会授权生成图像、调用外部 AI 或进行付款。",
    security: "管理员访问",
    adminToken: "管理员令牌",
    tokenPlaceholder: "ADMIN_API_TOKEN",
    listPlans: "加载可用方案",
    selectPlan: "选择可用的视觉方案",
    selectPlanFirst: "请先加载方案列表",
    selectPlanOption: "选择一个方案",
    selectedPlanHint: "选择方案后，其 ID 将自动填入下方。",
    taskId: "视觉方案任务 ID",
    taskIdPlaceholder: "例如：42",
    showPlan: "显示视觉方案",
    tokenNotice: "令牌不会保存在浏览器中，仅用于本页面的请求。",
    summary: "方案摘要",
    title: "标题",
    scenes: "场景",
    shots: "镜头",
    batches: "批次",
    visualShots: "视觉镜头",
    inspectShots: "请检查每个镜头。如需修改，请在拒绝方案时填写修改说明。",
    ownerDecision: "所有者决定",
    decisionNote: "决定说明或原因",
    notePlaceholder: "例如：第二个镜头中的角色外观应与第一个镜头保持一致。",
    approve: "批准方案",
    reject: "拒绝并请求修改",
    decisionNotice: "此决定仅记录在审核历史中，不会执行任何视觉任务。",
    reviewHistory: "审核历史",
    noShots: "此方案中没有记录视觉镜头。",
    shot: "镜头",
    assetId: "镜头 ID",
    scene: "场景",
    shotNumber: "镜头编号",
    shotType: "镜头类型",
    location: "地点",
    timeOfDay: "时间",
    aspectRatio: "宽高比",
    characters: "角色",
    cameraMovement: "摄像机运动",
    imagePrompt: "图像提示词",
    status: "状态",
    imageGeneration: "图像生成",
    enabled: "已启用",
    disabled: "已关闭",
    noReferences: "没有引用",
    reviewer: "审核人",
    approved: "已批准",
    rejected: "已拒绝",
    noNote: "没有备注",
    noReviews: "此方案尚未记录任何决定。",
    notRecorded: "未记录",
    loading: "正在加载...",
    loadingPlans: "正在加载可用的视觉方案...",
    loadingPlan: "正在加载方案和审核历史...",
    loadingDecision: "正在记录所有者决定...",
    enterToken: "请先输入管理员令牌。",
    invalidToken: "管理员令牌无效。",
    listFailed: "无法加载方案列表。",
    noPlans: "未找到可用的视觉方案。",
    noPlansReady: "目前还没有准备好的视觉方案。",
    invalidList: "收到的方案列表结构无效。",
    plansReceived: "个可用方案已收到。请选择一个。",
    planSelected: "已选择方案。现在请点击显示视觉方案。",
    invalidTaskId: "任务 ID 必须是正整数。",
    invalidTaskIdValue: "任务 ID 无效。",
    taskFailed: "无法加载任务。",
    invalidPlan: "此 ID 不属于有效且已完成的视觉方案。",
    reviewFailed: "无法加载审核历史。",
    planLoaded: "方案及其审核历史已成功加载。",
    reviewLoadFailed: "无法加载方案。",
    openPlanFirst: "请先打开一个有效方案。",
    rejectionNoteRequired: "拒绝方案前，请填写原因或修改请求。",
    approveConfirmation: "确定要批准此视觉方案吗？",
    rejectConfirmation: "确定要拒绝此方案吗？",
    reviewSaved: "决定已记录。",
    approvalSaved: "方案批准已记录。图像生成仍处于关闭状态。",
    rejectionSaved: "拒绝决定和修改说明已记录。没有生成任何图像。",
    saveFailed: "无法记录决定。",
    historyRefreshFailed: "无法重新加载审核历史。",
    policy: "审核模式：仅人工审核 | 图像生成：关闭 | 外部 AI：关闭 | 付款：关闭 | 发布：关闭",
    reviewApproved: "批准已记录。",
    reviewRejected: "拒绝已记录。",
    taskIdLabel: "ID ",
    sceneCount: " 个场景",
    noTitle: "无标题",
    planOption: "方案",
    planNumber: "ID",
    reviewOnly: "仅人工审核",
    noImageCreated: "没有生成任何图像。"
  }
};

const PAGE_ALIASES = [
  ["بازبینی و تأیید طرح تصویری", "extra.heading"],
  ["در این صفحه می‌توانی برنامهٔ تصویری هر قسمت را بررسی کنی.\nتأیید این طرح به‌تنهایی اجازهٔ ساخت تصویر، تماس با هوش مصنوعی بیرونی\nیا پرداخت هزینه نمی‌دهد.", "extra.description"],
  ["دسترسی امن مدیر", "extra.security"],
  ["توکن مدیر", "extra.adminToken"],
  ["ADMIN_API_TOKEN", "extra.tokenPlaceholder"],
  ["دریافت فهرست طرح‌های آماده", "extra.listPlans"],
  ["انتخاب طرح تصویری آماده", "extra.selectPlan"],
  ["ابتدا فهرست طرح‌ها را دریافت کن", "extra.selectPlanFirst"],
  ["با انتخاب یک طرح، شناسهٔ آن به‌طور خودکار در کادر پایین قرار می‌گیرد.", "extra.selectedPlanHint"],
  ["شناسهٔ وظیفهٔ برنامهٔ تصویری", "extra.taskId"],
  ["برای نمونه: 42", "extra.taskIdPlaceholder"],
  ["نمایش طرح تصویری", "extra.showPlan"],
  ["توکن در مرورگر ذخیره نمی‌شود و فقط برای درخواست‌های همین صفحه به کار می‌رود.", "extra.tokenNotice"],
  ["خلاصهٔ طرح", "extra.summary"],
  ["عنوان", "extra.title"],
  ["صحنه‌ها", "extra.scenes"],
  ["نماها", "extra.shots"],
  ["بسته‌ها", "extra.batches"],
  ["نماهای تصویری", "extra.visualShots"],
  ["متن هر نما را بررسی کن. در صورت نیاز، یادداشت اصلاحی را هنگام رد طرح بنویس.", "extra.inspectShots"],
  ["ثبت تصمیم مالک", "extra.ownerDecision"],
  ["یادداشت یا دلیل تصمیم", "extra.decisionNote"],
  ["برای نمونه: ظاهر شخصیت در نمای دوم باید با نمای اول هماهنگ شود.", "extra.notePlaceholder"],
  ["تأیید طرح", "extra.approve"],
  ["رد و درخواست اصلاح", "extra.reject"],
  ["این تصمیم فقط در سابقهٔ بازبینی ثبت می‌شود و هیچ کار تصویری را اجرا نمی‌کند.", "extra.decisionNotice"],
  ["سابقهٔ بازبینی", "extra.reviewHistory"],
  ["نمای تصویری در این طرح ثبت نشده است.", "extra.noShots"],
  ["شناسه نما", "extra.assetId"],
  ["صحنه", "extra.scene"],
  ["شماره نما", "extra.shotNumber"],
  ["نوع نما", "extra.shotType"],
  ["مکان", "extra.location"],
  ["زمان", "extra.timeOfDay"],
  ["نسبت تصویر", "extra.aspectRatio"],
  ["کاراکترها", "extra.characters"],
  ["حرکت دوربین: ", "extra.cameraMovement"],
  ["متن راهنمای تصویر", "extra.imagePrompt"],
  ["وضعیت: ", "extra.status"],
  [" | ساخت تصویر: ", "extra.imageGeneration"],
  ["روشن", "extra.enabled"],
  ["خاموش", "extra.disabled"],
  ["بدون ارجاع", "extra.noReferences"],
  ["ثبت‌کننده: ", "extra.reviewer"],
  ["تأیید شده", "extra.approved"],
  ["رد شده", "extra.rejected"],
  ["بدون یادداشت", "extra.noNote"],
  ["هنوز تصمیمی برای این طرح ثبت نشده است.", "extra.noReviews"],
  ["ثبت نشده", "extra.notRecorded"],
  ["در حال دریافت فهرست...", "extra.loading"],
  ["در حال دریافت فهرست طرح‌های تصویری آماده...", "extra.loadingPlans"],
  ["در حال دریافت طرح و سابقهٔ بازبینی...", "extra.loadingPlan"],
  ["در حال ثبت تصمیم مالک...", "extra.loadingDecision"],
  ["ابتدا توکن مدیر را وارد کن.", "extra.enterToken"],
  ["توکن مدیر معتبر نیست.", "extra.invalidToken"],
  ["دریافت فهرست ناموفق بود", "extra.listFailed"],
  ["هنوز طرح تصویری آماده‌ای وجود ندارد", "extra.noPlansReady"],
  ["هیچ طرح تصویری آماده‌ای پیدا نشد.", "extra.noPlans"],
  ["ساختار فهرست دریافتی معتبر نیست.", "extra.invalidList"],
  ["یک طرح را انتخاب کن", "extra.selectPlanOption"],
  ["طرح‌های آماده دریافت شد. یکی را انتخاب کن.", "extra.plansReceived"],
  ["طرح انتخاب شد. حالا دکمهٔ نمایش طرح تصویری را بزن.", "extra.planSelected"],
  ["شناسهٔ وظیفه باید یک عدد صحیح مثبت باشد.", "extra.invalidTaskId"],
  ["شناسهٔ وظیفه معتبر نیست.", "extra.invalidTaskIdValue"],
  ["دریافت وظیفه ناموفق بود.", "extra.taskFailed"],
  ["این شناسه مربوط به یک برنامهٔ تصویری کامل‌شده و معتبر نیست.", "extra.invalidPlan"],
  ["دریافت سابقهٔ بازبینی ناموفق بود.", "extra.reviewFailed"],
  ["طرح و سابقهٔ آن با موفقیت دریافت شد.", "extra.planLoaded"],
  ["دریافت طرح ناموفق بود.", "extra.reviewLoadFailed"],
  ["ابتدا یک طرح معتبر را باز کن.", "extra.openPlanFirst"],
  ["برای رد طرح، دلیل یا درخواست اصلاح را بنویس.", "extra.rejectionNoteRequired"],
  ["آیا از تأیید این طرح تصویری مطمئنی؟", "extra.approveConfirmation"],
  ["آیا می‌خواهی این طرح را رد کنی؟", "extra.rejectConfirmation"],
  ["در حال ثبت تصمیم مالک...", "extra.loadingDecision"],
  ["تأیید طرح ثبت شد. ساخت تصویر همچنان خاموش است.", "extra.approvalSaved"],
  ["رد طرح و یادداشت اصلاح ثبت شد. هیچ تصویری ساخته نشد.", "extra.rejectionSaved"],
  ["ثبت تصمیم ناموفق بود.", "extra.saveFailed"],
  ["سابقهٔ بازبینی دوباره دریافت نشد.", "extra.historyRefreshFailed"],
  ["حالت بازبینی: فقط بررسی انسانی | ", "extra.reviewOnly"],
  ["ساخت تصویر: خاموش | هوش مصنوعی بیرونی: خاموش | پرداخت: خاموش | انتشار: خاموش", "extra.policy"],
  ["شناسه ", "extra.taskIdLabel"],
  [" صحنه", "extra.sceneCount"],
  ["بدون عنوان", "extra.noTitle"]
];

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function createVisualExecutionPlanReviewLocalizationScript() {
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
      const key = original.trim();

      if (
        original.endsWith(" ") &&
        trimmed.startsWith(key)
      ) {
        const translated = map.get(key);

        if (translated) {
          const start = source.match(/^\\s*/)?.[0] || "";
          const end = source.match(/\\s*$/)?.[0] || "";

          return start + translated +
            trimmed.slice(key.length) + end;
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
    if (document.getElementById("visualPlanReviewLanguage")) return;

    const main = document.querySelector("main");
    if (!main) return;

    const panel = document.createElement("section");
    panel.className = "panel";
    panel.id = "visualPlanReviewLanguagePanel";

    const label = document.createElement("label");
    label.htmlFor = "visualPlanReviewLanguage";

    const select = document.createElement("select");
    select.id = "visualPlanReviewLanguage";
    select.name = "visualPlanReviewLanguage";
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
      "visualPlanReviewLanguage"
    );

    if (selector) {
      selector.value = currentLocale;

      const label = document.querySelector(
        'label[for="visualPlanReviewLanguage"]'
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

export function localizeVisualExecutionPlanReviewDashboardHtml(html) {
  if (typeof html !== "string") {
    throw new TypeError("Dashboard HTML must be a string.");
  }

  const script =
    createVisualExecutionPlanReviewLocalizationScript();

  if (html.includes("</body>")) {
    return html.replace("</body>", script + "\\n</body>");
  }

  return html + script;
}
