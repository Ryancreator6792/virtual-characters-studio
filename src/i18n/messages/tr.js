
const tr = Object.freeze({
  app: {
    name: "Virtual Characters Studio",
    tagline: "Sanal karakterler oluşturun, yönetin ve geliştirin."
  },

  common: {
    loading: "Yükleniyor...",
    save: "Kaydet",
    cancel: "İptal",
    close: "Kapat",
    back: "Geri",
    next: "İleri",
    search: "Ara",
    refresh: "Yenile",
    create: "Oluştur",
    edit: "Düzenle",
    delete: "Sil",
    status: "Durum",
    language: "Dil",
    settings: "Ayarlar",
    actions: "İşlemler",
    details: "Ayrıntılar",
    noResults: "Sonuç bulunamadı.",
    somethingWentWrong: "Bir sorun oluştu.",
    tryAgain: "Tekrar dene"
  },

  navigation: {
    dashboard: "Kontrol Paneli",
    characters: "Karakterler",
    content: "İçerik",
    agents: "Yapay Zekâ Ajanları",
    tasks: "Görevler",
    history: "Görev Geçmişi",
    settings: "Ayarlar"
  },

  account: {
    signIn: "Giriş Yap",
    signOut: "Çıkış Yap",
    administrator: "Yönetici",
    securityToken: "Yönetici Güvenlik Anahtarı",
    tokenRequired: "Devam etmek için güvenlik anahtarınızı girin."
  },

  characters: {
    title: "Sanal Karakterler",
    create: "Karakter Oluştur",
    name: "Karakter Adı",
    type: "Karakter Türü",
    description: "Açıklama",
    personality: "Kişilik",
    appearance: "Görünüm",
    backstory: "Karakter Geçmişi",
    voice: "Ses Tanımı",
    targetAudience: "Hedef Kitle",
    contentLanguage: "İçerik Dili",
    empty: "Henüz hiç karakter oluşturulmadı.",
    created: "Karakter başarıyla oluşturuldu."
  },

  content: {
    title: "İçerik Stüdyosu",
    create: "İçerik Oluştur",
    titleField: "İçerik Başlığı",
    description: "İçerik Açıklaması",
    format: "İçerik Biçimi",
    duration: "Süre",
    targetLanguage: "Hedef Dil",
    draft: "Taslak",
    published: "Yayımlandı"
  },

  agents: {
    title: "Yapay Zekâ Ajanları",
    taskQueue: "Görev Kuyruğu",
    taskHistory: "Görev Geçmişi",
    waiting: "Bekliyor",
    processing: "İşleniyor",
    completed: "Tamamlandı",
    failed: "Başarısız",
    readOnly: "Salt okunur görünüm"
  },

  messages: {
    saved: "Değişiklikler kaydedildi.",
    created: "Başarıyla oluşturuldu.",
    deleted: "Başarıyla silindi.",
    networkError: "Sunucuya bağlanılamadı.",
    unauthorized: "Erişim reddedildi. Güvenlik anahtarınızı kontrol edin.",
    unavailable: "Bu özellik şu anda kullanılamıyor."
  },

  safety: {
    readOnly: "Bu sayfa yalnızca görüntüleme içindir.",
    noExecution: "Hiçbir görev çalıştırılmayacak.",
    noPaidServices: "Onayınız olmadan ücretli hizmet kullanılmayacak.",
    approvalRequired: "Bu işlem için yönetici onayı gerekiyor."
  }
});

export default tr;
