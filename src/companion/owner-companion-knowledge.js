/**
 * Curated, source-grounded knowledge for the Owner Companion.
 *
 * This is a deliberately small index of approved canonical VCS documents,
 * not a crawler and not a generative answer engine. Keep every entry tied to
 * a real document section and update it when that source changes.
 */

const KNOWLEDGE_ENTRIES = Object.freeze([
  {
    id: "companion-role",
    title: "نقش Owner Companion",
    titleEn: "Owner Companion role",
    source: "docs/vcs-ai-companion-architecture.md",
    section: "§1 Product role",
    keywords: ["دستیار", "همراه", "نقش", "مدیریتی", "هماهنگ", "companion", "role", "owner", "administration"],
    fa: "Owner Companion لایه راهنمای مدیریتی و هماهنگ‌کننده VCS است. جایگزین 11 Agent تخصصی نیست؛ اطلاعات مجاز را توضیح می‌دهد، گزارش و پیشنهاد آماده می‌کند و باید مرز دسترسی مالک و مشتری را جدا نگه دارد.",
    en: "Owner Companion is the VCS owner-facing guidance and coordination layer. It does not replace the 11 specialist Agents. It explains permitted information, prepares reports and recommendations, and keeps owner and customer scopes separate."
  },
  {
    id: "language-policy",
    title: "سیاست زبان‌ها",
    titleEn: "Language policy",
    source: "docs/vcs-ai-companion-architecture.md",
    section: "§2 Language policy",
    keywords: ["زبان", "فارسی", "انگلیسی", "ترکی", "عربی", "چینی", "locale", "language", "translation", "fa", "en"],
    fa: "VCS برای تجربه‌های AI ده زبان انتخابی تعریف کرده است. زبان پیش‌فرض Owner Companion فارسی است؛ زبان پیش‌فرض مشتریان، Agentها و کاراکترهای AI انگلیسی است. تغییر زبان Owner Companion نباید تنظیم زبان سایر بخش‌ها را تغییر دهد.",
    en: "VCS defines ten selectable AI locales. Owner Companion defaults to Persian; customer-facing Companion, Agents, and AI characters default to English. Changing the Owner Companion locale must not change other contexts."
  },
  {
    id: "read-only-security",
    title: "حالت فقط‌خواندنی و امنیت",
    titleEn: "Read-only security",
    source: "docs/vcs-ai-companion-architecture.md",
    section: "§6 Capabilities and permission boundaries",
    keywords: ["امنیت", "فقط", "خواندنی", "read", "only", "امن", "دسترسی", "مجوز", "permission", "authorization"],
    fa: "قابلیت‌های اولیه Companion باید فقط‌خواندنی باشند. هر فراخوانی ابزار باید در سمت سرور مجوزسنجی شود. تغییر زیرساخت، تنظیمات امنیتی، انتشار، هزینه‌کرد و عملیات برگشت‌ناپذیر بدون تأیید مشخص مالک مجاز نیست.",
    en: "Initial Companion capabilities must remain read-only. Every tool call must be authorized server-side. Infrastructure or security changes, publishing, spending, and irreversible operations require explicit owner approval."
  },
  {
    id: "approval-boundaries",
    title: "عملیات نیازمند تأیید",
    titleEn: "Approval-gated operations",
    source: "docs/vcs-ai-companion-architecture.md",
    section: "§6 Approval-gated actions",
    keywords: ["تأیید", "اجازه", "انتشار", "پرداخت", "هزینه", "secret", "deploy", "merge", "approval", "publishing", "spending"],
    fa: "برای هزینه‌کرد، خرید اعتبار، فعال‌سازی ارائه‌دهنده پولی، انتشار، ارسال پیام خارجی، تغییر Secret یا مجوز، تغییر Production، ادغام کد و حذف داده، تأیید باید برای همان اقدام، هدف و پارامترهای مهم صادر شود. تأیید کلی قبلی مجوز دائمی نیست.",
    en: "Spending, credit purchases, paid-provider activation, publishing, external messages, secret or permission changes, production changes, code merges, and deletion require approval for the specific action, target, and material parameters. Prior general approval is not blanket authorization."
  },
  {
    id: "eleven-agents",
    title: "رابطه با 11 Agent",
    titleEn: "Relationship with the 11 Agents",
    source: "docs/vcs-ai-companion-architecture.md",
    section: "§7 Relationship with the existing eleven agents",
    keywords: ["11", "یازده", "ایجنت", "عامل", "agent", "agents", "تخصصی", "هماهنگی"],
    fa: "Companion هماهنگ‌کننده و رابط کاربر است، نه جایگزین 11 Agent تخصصی. واگذاری کار باید از مسیر سیستم وظایف و مجوزهای موجود انجام شود و سطح خودمختاری و ابزارهای مجاز هر Agent حفظ شود.",
    en: "Companion is the user-facing coordinator, not a replacement for the 11 specialist Agents. Delegation must use existing task and permission systems while preserving each Agent's autonomy level and allowed tools."
  },
  {
    id: "architecture-modules",
    title: "معماری ماژولار Companion",
    titleEn: "Modular Companion architecture",
    source: "docs/vcs-ai-companion-architecture.md",
    section: "§9 Proposed logical architecture",
    keywords: ["معماری", "ماژول", "ماژولار", "هسته", "درگاه", "gateway", "architecture", "module", "knowledge", "tool", "audit"],
    fa: "معماری پیشنهادی شامل هسته Companion، هویت و نشست، دانش و راهنمایی، موتور رویدادهای پیش‌دستانه، درگاه ابزار، درگاه صدا، نمایش کاراکتر و ممیزی/مشاهده‌پذیری است. هر بخش باید از رابط مشخص استفاده کند و منطق دامنه موجود را دور نزند.",
    en: "The proposed architecture separates Companion Core, identity and session context, knowledge and guidance, proactive events, tool gateway, voice gateway, character presentation, and audit/observability. Modules must use explicit interfaces and must not bypass existing domain logic."
  },
  {
    id: "delivery-phases",
    title: "مراحل توسعه Companion",
    titleEn: "Companion delivery phases",
    source: "docs/vcs-ai-companion-architecture.md",
    section: "§10 Delivery phases",
    keywords: ["مرحله", "فاز", "برنامه", "نقشه", "راه", "توسعه", "phase", "roadmap", "delivery", "text", "voice", "avatar"],
    fa: "نقشه توسعه Companion به‌ترتیب شامل پایه‌ها، گفت‌وگوی متنی، پایش پیش‌دستانه، صدا، نمایش کاراکتر و در نهایت عملیات کنترل‌شده است. عملیات حساس آخرین مرحله است و به مجوز و تأیید جداگانه نیاز دارد.",
    en: "The Companion roadmap proceeds through foundations, text conversation, proactive monitoring, voice, character presentation, and finally controlled actions. Sensitive actions are a later phase and require separate permissions and approvals."
  },
  {
    id: "permission-defaults",
    title: "پیش‌فرض مجوزهای نوشتن",
    titleEn: "Write permission defaults",
    source: "docs/owner-companion-permission-model.md",
    section: "§1 Security defaults and §2 Initial permission catalog",
    keywords: ["مجوز", "نوشتن", "فعال", "غیرفعال", "grant", "write", "default", "toggle", "permission", "disabled"],
    fa: "تمام مجوزهای نوشتن به‌صورت پیش‌فرض خاموش هستند و نبود رکورد نیز به معنی غیرفعال بودن است. فعال‌سازی نیازمند احراز هویت مالک و Feature Flag مشخص است؛ رابط کاربری به‌تنهایی مجوز ایجاد نمی‌کند و Companion نمی‌تواند به خودش مجوز بدهد.",
    en: "All write grants default to off, and a missing grant row means disabled. Enabling requires owner authentication and an explicit feature flag. UI state alone never grants access, and Companion cannot grant permissions to itself."
  },
  {
    id: "permission-catalog",
    title: "دسته‌بندی مجوزها",
    titleEn: "Permission catalog",
    source: "docs/owner-companion-permission-model.md",
    section: "§2 Initial permission catalog",
    keywords: ["پروژه", "کاراکتر", "پیش‌نویس", "وظیفه", "بودجه", "امنیت", "مشتری", "catalog", "project", "character", "draft", "task", "budget", "customer"],
    fa: "مجوزهای کم‌ریسک شامل ویرایش فراداده پروژه، پروفایل کاراکتر و پیش‌نویس منتشرنشده‌اند. ایجاد وظیفه به تأیید همان اقدام نیاز دارد. تنظیم Agent، انتشار، بودجه، امنیت، Production و داده مشتری پرریسک‌اند و تأیید جداگانه می‌خواهند.",
    en: "Lower-risk grants cover project metadata, character profiles, and unpublished drafts. Task creation requires per-action approval. Agent configuration, publishing, budgets, security, production, and customer data are high or critical risk and require separate approval."
  },
  {
    id: "permission-execution",
    title: "شرایط اجرای عملیات مجاز",
    titleEn: "Conditions for an authorized action",
    source: "docs/owner-companion-permission-model.md",
    section: "§3 Approval semantics",
    keywords: ["اجرا", "عملیات", "تأیید", "هدف", "پارامتر", "منقضی", "recheck", "approval", "execution", "target", "parameters"],
    fa: "برای عملیات حساس، مجوز قابلیت باید فعال باشد، عملیات در محدوده دقیق آن قرار بگیرد و تأیید همان اقدام هنوز معتبر باشد. سرور باید درست پیش از اجرا مجوز و تأیید را دوباره بررسی کند؛ تغییر هدف یا پارامترها تأیید قبلی را بی‌اعتبار می‌کند.",
    en: "A sensitive operation requires an enabled capability, an exact scope match, and a still-valid approval for that action. The server must re-check the grant and approval immediately before execution; changed targets or parameters invalidate prior approval."
  }
]);

function tokenize(value) {
  return (String(value || "").toLocaleLowerCase().match(/[\\p{L}\\p{N}]+/gu) || [])
    .filter(token => token.length > 1);
}

export function searchOwnerCompanionKnowledge(query, { locale = "fa", limit = 3 } = {}) {
  const normalizedQuery = String(query || "").trim().toLocaleLowerCase();
  const queryTokens = [...new Set(tokenize(normalizedQuery))];
  if (!queryTokens.length) return [];

  const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 5)) : 3;
  const ranked = KNOWLEDGE_ENTRIES.map(entry => {
    const searchable = tokenize([
      entry.id, entry.title, entry.titleEn, entry.section,
      entry.source, ...entry.keywords, entry.fa, entry.en
    ].join(" "));
    const available = new Set(searchable);
    const matchedTerms = queryTokens.filter(token => available.has(token));
    const phraseMatch = normalizedQuery.length >= 4 &&
      [entry.title, entry.titleEn, entry.section].some(value =>
        value.toLocaleLowerCase().includes(normalizedQuery)
      );
    const score = matchedTerms.length + (phraseMatch ? 3 : 0);
    return { entry, matchedTerms, score };
  }).filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));

  return ranked.slice(0, safeLimit).map(({ entry, matchedTerms, score }) => ({
    id: entry.id,
    title: locale === "fa" ? entry.title : entry.titleEn,
    answer: locale === "fa" ? entry.fa : entry.en,
    source: entry.source,
    section: entry.section,
    matchedTerms,
    score
  }));
}
