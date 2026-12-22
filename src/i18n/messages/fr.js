
const fr = Object.freeze({
  app: {
    name: "Virtual Characters Studio",
    tagline: "Créez, gérez et développez des personnages virtuels."
  },

  common: {
    loading: "Chargement...",
    save: "Enregistrer",
    cancel: "Annuler",
    close: "Fermer",
    back: "Retour",
    next: "Suivant",
    search: "Rechercher",
    refresh: "Actualiser",
    create: "Créer",
    edit: "Modifier",
    delete: "Supprimer",
    status: "Statut",
    language: "Langue",
    settings: "Paramètres",
    actions: "Actions",
    details: "Détails",
    noResults: "Aucun résultat trouvé.",
    somethingWentWrong: "Une erreur s'est produite.",
    tryAgain: "Réessayer"
  },

  navigation: {
    dashboard: "Tableau de bord",
    characters: "Personnages",
    content: "Contenu",
    agents: "Agents IA",
    tasks: "Tâches",
    history: "Historique des tâches",
    settings: "Paramètres"
  },

  account: {
    signIn: "Se connecter",
    signOut: "Se déconnecter",
    administrator: "Administrateur",
    securityToken: "Jeton de sécurité administrateur",
    tokenRequired: "Saisissez votre jeton de sécurité pour continuer."
  },

  characters: {
    title: "Personnages virtuels",
    create: "Créer un personnage",
    name: "Nom du personnage",
    type: "Type de personnage",
    description: "Description",
    personality: "Personnalité",
    appearance: "Apparence",
    backstory: "Histoire du personnage",
    voice: "Description de la voix",
    targetAudience: "Public cible",
    contentLanguage: "Langue du contenu",
    empty: "Aucun personnage n'a encore été créé.",
    created: "Personnage créé avec succès."
  },

  content: {
    title: "Studio de contenu",
    create: "Créer du contenu",
    titleField: "Titre du contenu",
    description: "Description du contenu",
    format: "Format du contenu",
    duration: "Durée",
    targetLanguage: "Langue cible",
    draft: "Brouillon",
    published: "Publié"
  },

  agents: {
    title: "Agents IA",
    taskQueue: "File d'attente des tâches",
    taskHistory: "Historique des tâches",
    waiting: "En attente",
    processing: "En cours",
    completed: "Terminé",
    failed: "Échec",
    readOnly: "Vue en lecture seule"
  },

  messages: {
    saved: "Modifications enregistrées.",
    created: "Créé avec succès.",
    deleted: "Supprimé avec succès.",
    networkError: "Impossible de se connecter au serveur.",
    unauthorized: "Accès refusé. Vérifiez votre jeton de sécurité.",
    unavailable: "Cette fonctionnalité est actuellement indisponible."
  },

  safety: {
    readOnly: "Cette page est en lecture seule.",
    noExecution: "Aucune tâche ne sera exécutée.",
    noPaidServices: "Aucun service payant ne sera utilisé sans approbation.",
    approvalRequired: "L'approbation du propriétaire est requise pour cette action."
  }
});

export default fr;
