export type ChangelogItemType = 'new' | 'improved' | 'fixed'

export type ChangelogItem = {
  type: ChangelogItemType
  text: string
}

export const CHANGELOG_REPO_URL = 'https://github.com/Bi-Ders/bi-ders.github.io'

export type ChangelogEntry = {
  version: string
  title: string
  date: string
  major: number
  tag?: string
  items: ChangelogItem[]
}

/**
 * Ana sürüm (V1, V2...) konu başlıkları
 */
export const MAJOR_SERIES_TITLES: Record<number, string> = {
  1: 'Platform Lansmanı & Mobil Deneyim',
}

/**
 * Bi Ders! Sürüm Notları (En güncel sürüm her zaman en üstte yer alır)
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: 'V1.1.0',
    title: 'Mobil Alt Bar, Keşfet & Hızlı Bakış',
    date: '7 Ara 2026',
    major: 1,
    tag: 'v1.1.0',
    items: [
      {
        type: 'new',
        text: 'Mobil ekranlar için sabit alt gezinme çubuğu (Ana Sayfa, Dersler, Forum, Keşfet, Profil) ve profil fotoğrafı desteği eklendi.',
      },
      {
        type: 'new',
        text: 'İkincil eğitim modüllerine, aramaya ve tema değiştiriciye hızlı erişim sağlayan alttan açılan Keşfet çekmecesi eklendi.',
      },
      {
        type: 'new',
        text: 'Masaüstü ana sayfa üst alanına günlük seri, çalışma süresi ve hızlı kısayolları gösteren Hızlı Bakış / Platform Özeti kartı eklendi.',
      },
      {
        type: 'new',
        text: 'Platformdaki güncellemelerin takip edilebileceği Sürüm Notları (/yenilikler) sayfası yayına alındı.',
      },
      {
        type: 'improved',
        text: 'Masaüstü üst barı ferahlatıldı; profil menüsünde kullanıcı adı gösterimine ve sadeleştirilmiş mobil üst bar düzenine geçildi.',
      },
      {
        type: 'improved',
        text: 'Yönetim paneli, bölüm seçici menü ve sunu/materyal kartları mobil ekranlarda daha kompakt hale getirildi.',
      },
    ],
  },
  {
    version: 'V1.0.0',
    title: 'İlk Yayın',
    date: 'Kasım 2026',
    major: 1,
    tag: 'v1.0.0',
    items: [
      {
        type: 'new',
        text: 'Bi Ders! eğitim platformu 8 ana modülle (Forum, Sunular, Ders Notları, Oyun & Etkinlikler, Online Test, Yazılılar, Sınavlar, Evraklar) yayına başladı.',
      },
      {
        type: 'new',
        text: 'Günlük çalışma serisi (Streak) takibi, bildirim sistemi, açık kütüphane/kitap mağazası ve anlık arama önerileri eklendi.',
      },
      {
        type: 'new',
        text: 'Koyu lacivert ve sıcak kâğıt temaları ile öğretmen/yönetici içerik yönetim paneli kullanıma sunuldu.',
      },
    ],
  },
]

export const CURRENT_VERSION = CHANGELOG[0]?.version ?? 'V1.0.0'
