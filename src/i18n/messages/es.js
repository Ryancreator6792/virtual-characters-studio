
const es = Object.freeze({
  app: {
    name: "Virtual Characters Studio",
    tagline: "Crea, administra y desarrolla personajes virtuales."
  },

  common: {
    loading: "Cargando...",
    save: "Guardar",
    cancel: "Cancelar",
    close: "Cerrar",
    back: "Atrás",
    next: "Siguiente",
    search: "Buscar",
    refresh: "Actualizar",
    create: "Crear",
    edit: "Editar",
    delete: "Eliminar",
    status: "Estado",
    language: "Idioma",
    settings: "Configuración",
    actions: "Acciones",
    details: "Detalles",
    noResults: "No se encontraron resultados.",
    somethingWentWrong: "Algo salió mal.",
    tryAgain: "Intentar de nuevo"
  },

  navigation: {
    dashboard: "Panel principal",
    characters: "Personajes",
    content: "Contenido",
    agents: "Agentes de IA",
    tasks: "Tareas",
    history: "Historial de tareas",
    settings: "Configuración"
  },

  account: {
    signIn: "Iniciar sesión",
    signOut: "Cerrar sesión",
    administrator: "Administrador",
    securityToken: "Token de seguridad del administrador",
    tokenRequired: "Introduce tu token de seguridad para continuar."
  },

  characters: {
    title: "Personajes virtuales",
    create: "Crear personaje",
    name: "Nombre del personaje",
    type: "Tipo de personaje",
    description: "Descripción",
    personality: "Personalidad",
    appearance: "Apariencia",
    backstory: "Historia del personaje",
    voice: "Descripción de la voz",
    targetAudience: "Público objetivo",
    contentLanguage: "Idioma del contenido",
    empty: "Todavía no se ha creado ningún personaje.",
    created: "El personaje se ha creado correctamente."
  },

  content: {
    title: "Estudio de contenido",
    create: "Crear contenido",
    titleField: "Título del contenido",
    description: "Descripción del contenido",
    format: "Formato del contenido",
    duration: "Duración",
    targetLanguage: "Idioma de destino",
    draft: "Borrador",
    published: "Publicado"
  },

  agents: {
    title: "Agentes de IA",
    taskQueue: "Cola de tareas",
    taskHistory: "Historial de tareas",
    waiting: "En espera",
    processing: "En proceso",
    completed: "Completado",
    failed: "Fallido",
    readOnly: "Vista de solo lectura"
  },

  messages: {
    saved: "Los cambios se han guardado.",
    created: "Creado correctamente.",
    deleted: "Eliminado correctamente.",
    networkError: "No se puede conectar con el servidor.",
    unauthorized: "Acceso denegado. Comprueba tu token de seguridad.",
    unavailable: "Esta función no está disponible actualmente."
  },

  safety: {
    readOnly: "Esta página es de solo lectura.",
    noExecution: "No se ejecutará ninguna tarea.",
    noPaidServices: "No se utilizarán servicios de pago sin aprobación.",
    approvalRequired: "Se necesita la aprobación del propietario para esta acción."
  }
});

export default es;
