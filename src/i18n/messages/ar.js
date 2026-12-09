
const ar = Object.freeze({
  app: {
    name: "Virtual Characters Studio",
    tagline: "أنشئ الشخصيات الافتراضية وأدرها وطوّرها."
  },

  common: {
    loading: "جارٍ التحميل...",
    save: "حفظ",
    cancel: "إلغاء",
    close: "إغلاق",
    back: "رجوع",
    next: "التالي",
    search: "بحث",
    refresh: "تحديث",
    create: "إنشاء",
    edit: "تعديل",
    delete: "حذف",
    status: "الحالة",
    language: "اللغة",
    settings: "الإعدادات",
    actions: "الإجراءات",
    details: "التفاصيل",
    noResults: "لم يتم العثور على نتائج.",
    somethingWentWrong: "حدث خطأ ما.",
    tryAgain: "حاول مرة أخرى"
  },

  navigation: {
    dashboard: "لوحة التحكم",
    characters: "الشخصيات",
    content: "المحتوى",
    agents: "وكلاء الذكاء الاصطناعي",
    tasks: "المهام",
    history: "سجل المهام",
    settings: "الإعدادات"
  },

  account: {
    signIn: "تسجيل الدخول",
    signOut: "تسجيل الخروج",
    administrator: "المسؤول",
    securityToken: "رمز أمان المسؤول",
    tokenRequired: "أدخل رمز الأمان للمتابعة."
  },

  characters: {
    title: "الشخصيات الافتراضية",
    create: "إنشاء شخصية",
    name: "اسم الشخصية",
    type: "نوع الشخصية",
    description: "الوصف",
    personality: "الشخصية والطباع",
    appearance: "المظهر",
    backstory: "خلفية الشخصية",
    voice: "وصف الصوت",
    targetAudience: "الجمهور المستهدف",
    contentLanguage: "لغة المحتوى",
    empty: "لم يتم إنشاء أي شخصية بعد.",
    created: "تم إنشاء الشخصية بنجاح."
  },

  content: {
    title: "استوديو المحتوى",
    create: "إنشاء محتوى",
    titleField: "عنوان المحتوى",
    description: "وصف المحتوى",
    format: "تنسيق المحتوى",
    duration: "المدة",
    targetLanguage: "اللغة المستهدفة",
    draft: "مسودة",
    published: "تم النشر"
  },

  agents: {
    title: "وكلاء الذكاء الاصطناعي",
    taskQueue: "قائمة انتظار المهام",
    taskHistory: "سجل المهام",
    waiting: "قيد الانتظار",
    processing: "قيد المعالجة",
    completed: "مكتملة",
    failed: "فشلت",
    readOnly: "عرض للقراءة فقط"
  },

  messages: {
    saved: "تم حفظ التغييرات.",
    created: "تم الإنشاء بنجاح.",
    deleted: "تم الحذف بنجاح.",
    networkError: "تعذر الاتصال بالخادم.",
    unauthorized: "تم رفض الوصول. تحقق من رمز الأمان.",
    unavailable: "هذه الميزة غير متاحة حاليًا."
  },

  safety: {
    readOnly: "هذه الصفحة مخصصة للعرض فقط.",
    noExecution: "لن يتم تنفيذ أي مهام.",
    noPaidServices: "لن يتم استخدام أي خدمات مدفوعة دون موافقة.",
    approvalRequired: "يتطلب هذا الإجراء موافقة المالك."
  }
});

export default ar;
