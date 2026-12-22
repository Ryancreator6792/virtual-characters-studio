
const ru = Object.freeze({
  app: {
    name: "Virtual Characters Studio",
    tagline: "Создавайте, управляйте и развивайте виртуальных персонажей."
  },

  common: {
    loading: "Загрузка...",
    save: "Сохранить",
    cancel: "Отмена",
    close: "Закрыть",
    back: "Назад",
    next: "Далее",
    search: "Поиск",
    refresh: "Обновить",
    create: "Создать",
    edit: "Изменить",
    delete: "Удалить",
    status: "Статус",
    language: "Язык",
    settings: "Настройки",
    actions: "Действия",
    details: "Подробности",
    noResults: "Ничего не найдено.",
    somethingWentWrong: "Что-то пошло не так.",
    tryAgain: "Попробовать снова"
  },

  navigation: {
    dashboard: "Панель управления",
    characters: "Персонажи",
    content: "Контент",
    agents: "ИИ-агенты",
    tasks: "Задачи",
    history: "История задач",
    settings: "Настройки"
  },

  account: {
    signIn: "Войти",
    signOut: "Выйти",
    administrator: "Администратор",
    securityToken: "Токен безопасности администратора",
    tokenRequired: "Введите токен безопасности, чтобы продолжить."
  },

  characters: {
    title: "Виртуальные персонажи",
    create: "Создать персонажа",
    name: "Имя персонажа",
    type: "Тип персонажа",
    description: "Описание",
    personality: "Характер",
    appearance: "Внешность",
    backstory: "История персонажа",
    voice: "Описание голоса",
    targetAudience: "Целевая аудитория",
    contentLanguage: "Язык контента",
    empty: "Пока не создано ни одного персонажа.",
    created: "Персонаж успешно создан."
  },

  content: {
    title: "Студия контента",
    create: "Создать контент",
    titleField: "Название контента",
    description: "Описание контента",
    format: "Формат контента",
    duration: "Продолжительность",
    targetLanguage: "Целевой язык",
    draft: "Черновик",
    published: "Опубликовано"
  },

  agents: {
    title: "ИИ-агенты",
    taskQueue: "Очередь задач",
    taskHistory: "История задач",
    waiting: "Ожидание",
    processing: "Выполняется",
    completed: "Завершено",
    failed: "Не выполнено",
    readOnly: "Режим просмотра"
  },

  messages: {
    saved: "Изменения сохранены.",
    created: "Успешно создано.",
    deleted: "Успешно удалено.",
    networkError: "Не удалось подключиться к серверу.",
    unauthorized: "Доступ запрещён. Проверьте токен безопасности.",
    unavailable: "Эта функция сейчас недоступна."
  },

  safety: {
    readOnly: "Эта страница доступна только для просмотра.",
    noExecution: "Задачи не будут выполняться.",
    noPaidServices: "Платные услуги не будут использоваться без разрешения.",
    approvalRequired: "Для этого действия требуется одобрение владельца."
  }
});

export default ru;
