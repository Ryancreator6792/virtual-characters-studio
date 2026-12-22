
const de = Object.freeze({
  app: {
    name: "Virtual Characters Studio",
    tagline: "Erstelle, verwalte und entwickle virtuelle Charaktere."
  },

  common: {
    loading: "Wird geladen...",
    save: "Speichern",
    cancel: "Abbrechen",
    close: "Schließen",
    back: "Zurück",
    next: "Weiter",
    search: "Suchen",
    refresh: "Aktualisieren",
    create: "Erstellen",
    edit: "Bearbeiten",
    delete: "Löschen",
    status: "Status",
    language: "Sprache",
    settings: "Einstellungen",
    actions: "Aktionen",
    details: "Details",
    noResults: "Keine Ergebnisse gefunden.",
    somethingWentWrong: "Etwas ist schiefgelaufen.",
    tryAgain: "Erneut versuchen"
  },

  navigation: {
    dashboard: "Übersicht",
    characters: "Charaktere",
    content: "Inhalte",
    agents: "KI-Agenten",
    tasks: "Aufgaben",
    history: "Aufgabenverlauf",
    settings: "Einstellungen"
  },

  account: {
    signIn: "Anmelden",
    signOut: "Abmelden",
    administrator: "Administrator",
    securityToken: "Sicherheitstoken des Administrators",
    tokenRequired: "Gib dein Sicherheitstoken ein, um fortzufahren."
  },

  characters: {
    title: "Virtuelle Charaktere",
    create: "Charakter erstellen",
    name: "Charaktername",
    type: "Charaktertyp",
    description: "Beschreibung",
    personality: "Persönlichkeit",
    appearance: "Aussehen",
    backstory: "Hintergrundgeschichte",
    voice: "Stimmbeschreibung",
    targetAudience: "Zielgruppe",
    contentLanguage: "Inhaltssprache",
    empty: "Es wurden noch keine Charaktere erstellt.",
    created: "Charakter erfolgreich erstellt."
  },

  content: {
    title: "Content-Studio",
    create: "Inhalt erstellen",
    titleField: "Inhaltstitel",
    description: "Inhaltsbeschreibung",
    format: "Inhaltsformat",
    duration: "Dauer",
    targetLanguage: "Zielsprache",
    draft: "Entwurf",
    published: "Veröffentlicht"
  },

  agents: {
    title: "KI-Agenten",
    taskQueue: "Aufgabenwarteschlange",
    taskHistory: "Aufgabenverlauf",
    waiting: "Wartend",
    processing: "In Bearbeitung",
    completed: "Abgeschlossen",
    failed: "Fehlgeschlagen",
    readOnly: "Schreibgeschützte Ansicht"
  },

  messages: {
    saved: "Änderungen gespeichert.",
    created: "Erfolgreich erstellt.",
    deleted: "Erfolgreich gelöscht.",
    networkError: "Verbindung zum Server nicht möglich.",
    unauthorized: "Zugriff verweigert. Überprüfe dein Sicherheitstoken.",
    unavailable: "Diese Funktion ist derzeit nicht verfügbar."
  },

  safety: {
    readOnly: "Diese Seite ist schreibgeschützt.",
    noExecution: "Es werden keine Aufgaben ausgeführt.",
    noPaidServices: "Ohne Genehmigung werden keine kostenpflichtigen Dienste verwendet.",
    approvalRequired: "Für diese Aktion ist die Genehmigung des Eigentümers erforderlich."
  }
});

export default de;
