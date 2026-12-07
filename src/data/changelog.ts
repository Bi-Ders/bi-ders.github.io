export type ChangelogItemType = 'new' | 'improved' | 'fixed'

export type ChangelogItem = {
  type: ChangelogItemType
  text: string
}

export type ChangelogEntry = {
  version: string
  date: string
  major: number
  minor: number
  items: ChangelogItem[]
}

/**
 * Ana sürüm (v1.x, v2.x...) konu başlıkları
 */
export const MAJOR_SERIES_TITLES: Record<number, string> = {
  1: 'Platform Lansmanı & Mobil Deneyim',
}

/**
 * Ara sürüm serisi (v1.1.x, v1.0.x...) konu başlıkları — anahtar: `${major}.${minor}`
 */
export const MINOR_SERIES_TITLES: Record<string, string> = {
  '1.1': 'Mobil Alt Bar, Keşfet & Hızlı Bakış',
  '1.0': 'İlk Yayın',
}

/**
 * Bi Ders! Sürüm Notları (En güncel sürüm her zaman en üstte yer alır)
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: 'v1.1.0',
    date: '7 Aralık 2026',
    major: 1,
    minor: 1,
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
    version: 'v1.0.0',
    date: 'Kasım 2026',
    major: 1,
    minor: 0,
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

export const CURRENT_VERSION = CHANGELOG[0]?.version ?? 'v1.0.0'
