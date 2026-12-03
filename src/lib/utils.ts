import type { BookPaymentProvider, ContentType, Difficulty, ResourceModuleKey, Role } from '../types'

export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(' ')
}

const dateFmt = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
const dateTimeFmt = new Intl.DateTimeFormat('tr-TR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})
const istanbulDateFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const rtf = new Intl.RelativeTimeFormat('tr-TR', { numeric: 'auto' })

/** Europe/Istanbul saat diliminde YYYY-MM-DD biçiminde gün döner */
export function getIstanbulDateKey(date: Date = new Date()): string {
  return istanbulDateFmt.format(date)
}

/** Son seri gününe göre bugün veya dün aktifse mevcut seriyi, aksi halde 0 döner */
export function getEffectiveStreak(
  target: { current_streak?: number | null; last_streak_date?: string | null } | null | undefined,
  now: Date = new Date(),
): number {
  const raw =
    typeof target?.current_streak === 'number' && Number.isFinite(target.current_streak)
      ? Math.max(0, Math.floor(target.current_streak))
      : 0
  if (raw <= 0) return 0
  const last = target?.last_streak_date?.slice(0, 10)
  if (!last) return raw
  const yesterday = getIstanbulDateKey(new Date(now.getTime() - 86_400_000))
  return last >= yesterday ? raw : 0
}

export type StreakStage = 0 | 1 | 2 | 3 | 4 | 5

/** Gün sayısına göre 0..5 arası alev aşamasını döner (5 = 5+ gün mavi alev) */
export function getStreakStage(days: number): StreakStage {
  const safe = Number.isFinite(days) ? Math.max(0, Math.floor(days)) : 0
  if (safe === 0) return 0
  if (safe === 1) return 1
  if (safe === 2) return 2
  if (safe === 3) return 3
  if (safe === 4) return 4
  return 5
}

/** Gün sayısına karşılık gelen seri aşama başlığını döner */
export function getStreakStageLabel(days: number): string {
  const stage = getStreakStage(days)
  switch (stage) {
    case 0:
      return 'Sönük kor'
    case 1:
      return 'İlk kıvılcım'
    case 2:
      return 'Isınan alev'
    case 3:
      return 'Parlayan alev'
    case 4:
      return 'Güçlü altın alev'
    case 5:
      return 'Mavi alev serisi'
  }
}

export function formatDate(value: string | null | undefined) {
  if (!value) return ''
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d)
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return ''
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? '' : dateTimeFmt.format(d)
}

/** Kullanıcının aktif bir ban/kısıtlama kaydı var mı? */
export function isBanActive(
  target: { is_banned?: boolean | null; banned_until?: string | null } | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!target?.is_banned) return false
  if (!target.banned_until) return true
  const untilMs = new Date(target.banned_until).getTime()
  if (Number.isNaN(untilMs)) return true
  return untilMs > nowMs
}

/** Kalan ban süresini okunabilir Türkçe metin olarak döner (ör. "2 gün 5 saat kaldı" veya "Süresiz") */
export function formatRemainingBanTime(bannedUntil: string | null | undefined, nowMs = Date.now()): string {
  if (!bannedUntil) return 'Süresiz'
  const untilMs = new Date(bannedUntil).getTime()
  if (Number.isNaN(untilMs)) return 'Süresiz'
  const diffMs = untilMs - nowMs
  if (diffMs <= 0) return 'Süresi doldu'

  const totalMinutes = Math.ceil(diffMs / 60_000)
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60

  if (days > 0) {
    return hours > 0 ? `${days} gün ${hours} saat kaldı` : `${days} gün kaldı`
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours} saat ${minutes} dakika kaldı` : `${hours} saat kaldı`
  }
  return `${Math.max(1, minutes)} dakika kaldı`
}

export function timeAgo(value: string | null | undefined) {
  if (!value) return ''
  const diff = (new Date(value).getTime() - Date.now()) / 1000
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ['year', 31536000],
    ['month', 2592000],
    ['week', 604800],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ]
  for (const [unit, secs] of units) {
    if (Math.abs(diff) >= secs) return rtf.format(Math.round(diff / secs), unit)
  }
  return 'az önce'
}

export function formatNumber(n: number) {
  return new Intl.NumberFormat('tr-TR').format(n)
}

/** Türk Lirası biçimlendirme (0 veya boş ise Ücretsiz) */
export function formatPrice(price: number | null | undefined) {
  if (price == null || Number.isNaN(price) || price <= 0) return 'Ücretsiz'
  const hasDecimals = Math.round(price * 100) % 100 !== 0
  return `${new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(price)} ₺`
}

const PDF_DATA_URL_RE = /^data:application\/pdf;base64,([A-Za-z0-9+/=\s]+)$/i
const RASTER_IMAGE_DATA_URL_RE = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/i

/** Yalnızca güvenli HTTPS URL kontrolü */
export function isSafeHttpsUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim())
    return u.protocol === 'https:'
  } catch {
    return false
  }
}

/** Güvenli HTTP/HTTPS URL kontrolü */
export function isSafeHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim())
    return u.protocol === 'https:' || u.protocol === 'http:'
  } catch {
    return false
  }
}

/** Tek eğik çizgi (/) ile başlayan güvenli kök-bağıl yol kontrolü (// ve .. engellenir) */
export function isSafeRootRelativePath(raw: string): boolean {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return false
  if (trimmed.includes('..') || /[\p{Cc}\\]/u.test(trimmed)) return false
  return true
}

/** SVG hariç güvenli raster görsel Data URL kontrolü (Demo Modu kapakları için) */
export function isSafeRasterImageDataUrl(raw: string | null | undefined): boolean {
  if (!raw) return false
  return RASTER_IMAGE_DATA_URL_RE.test(raw.trim())
}

/** İlk 4 baytta %PDF (0x25 0x50 0x44 0x46) sihirli bayt imzasını doğrular */
export function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  )
}

/** Sadece %PDF sihirli bayt doğrulamasından geçen data:application/pdf;base64, kontrolü */
export function isSafePdfDataUrl(raw: string | null | undefined): boolean {
  if (!raw) return false
  const match = raw.trim().match(PDF_DATA_URL_RE)
  if (!match?.[1]) return false
  const b64 = match[1].replace(/\s+/g, '')
  if (b64.length < 8 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    return false
  }
  try {
    const headBin = atob(b64.slice(0, 8))
    return (
      headBin.length >= 4 &&
      headBin.charCodeAt(0) === 0x25 &&
      headBin.charCodeAt(1) === 0x50 &&
      headBin.charCodeAt(2) === 0x44 &&
      headBin.charCodeAt(3) === 0x46
    )
  } catch {
    return false
  }
}

/**
 * data:application/pdf;base64, verisini çözümler ve %PDF sihirli baytlarını doğrular.
 * Doğrulamadan geçemeyen veriler için null döner (blob: XSS önlemi).
 */
export function decodeSafePdfDataUrl(raw: string | null | undefined): Uint8Array<ArrayBuffer> | null {
  if (!raw) return null
  const match = raw.trim().match(PDF_DATA_URL_RE)
  if (!match?.[1]) return null
  const b64 = match[1].replace(/\s+/g, '')
  if (b64.length < 8 || b64.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    return null
  }
  try {
    const headBin = atob(b64.slice(0, 8))
    if (
      headBin.length < 4 ||
      headBin.charCodeAt(0) !== 0x25 ||
      headBin.charCodeAt(1) !== 0x50 ||
      headBin.charCodeAt(2) !== 0x44 ||
      headBin.charCodeAt(3) !== 0x46
    ) {
      return null
    }
    const binary = atob(b64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return hasPdfMagicBytes(bytes) ? bytes : null
  } catch {
    return null
  }
}

/** PDF kaynakları için yalnızca güvenli https://, / ve %PDF imzalı data:application/pdf;base64, izni */
export function isSafePdfUrl(raw: string | null | undefined): boolean {
  if (!raw) return false
  const trimmed = raw.trim()
  if (!trimmed) return false
  return isSafeHttpsUrl(trimmed) || isSafeRootRelativePath(trimmed) || isSafePdfDataUrl(trimmed)
}

/** public/ altındaki varlıkları BASE_URL ile uyumlu hale getirir; blob: ve güvensiz şemaları reddeder */
export function assetUrl(path: string | null | undefined): string | null {
  if (!path) return null
  const trimmed = path.trim()
  if (!trimmed) return null
  if (isSafeHttpsUrl(trimmed)) return trimmed
  if (isSafePdfDataUrl(trimmed) || isSafeRasterImageDataUrl(trimmed)) return trimmed
  if (isSafeRootRelativePath(trimmed)) {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
    return `${base}${trimmed}`
  }
  return null
}

/** window.open ve harici bağlantılar için yalnızca güvenli http(s):// veya / yerel yol döner */
export function resolveSafeOpenUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  if (isSafeHttpUrl(trimmed)) return trimmed
  if (isSafeRootRelativePath(trimmed)) return assetUrl(trimmed)
  return null
}

export const DEFAULT_CARD_GRADIENT = 'from-blue-600 via-indigo-600 to-cyan-500'

export const ALLOWED_CARD_GRADIENTS: ReadonlySet<string> = new Set([
  'from-amber-500 via-orange-500 to-rose-500',
  'from-amber-600 via-orange-600 to-rose-600',
  'from-amber-600 via-yellow-600 to-orange-600',
  'from-amber-700 via-yellow-600 to-orange-500',
  'from-blue-600 via-indigo-600 to-cyan-500',
  'from-blue-600 via-indigo-600 to-violet-600',
  'from-blue-700 via-indigo-700 to-violet-600',
  'from-blue-800 via-cyan-800 to-teal-700',
  'from-cyan-600 via-blue-600 to-indigo-600',
  'from-cyan-700 via-teal-700 to-emerald-600',
  'from-emerald-600 via-green-600 to-teal-500',
  'from-emerald-600 via-teal-600 to-cyan-500',
  'from-emerald-600 via-teal-600 to-cyan-600',
  'from-emerald-700 via-green-700 to-lime-600',
  'from-emerald-800 via-teal-700 to-sky-700',
  'from-fuchsia-600 via-purple-600 to-indigo-600',
  'from-green-600 via-emerald-600 to-lime-600',
  'from-indigo-600 via-blue-600 to-sky-500',
  'from-indigo-600 via-blue-700 to-sky-600',
  'from-indigo-900 via-violet-800 to-purple-700',
  'from-orange-500 via-rose-500 to-pink-600',
  'from-orange-600 via-amber-600 to-red-500',
  'from-purple-600 via-fuchsia-600 to-pink-500',
  'from-rose-600 via-red-600 to-amber-500',
  'from-rose-600 via-red-600 to-orange-500',
  'from-rose-700 via-red-600 to-amber-600',
  'from-sky-600 via-cyan-600 to-blue-600',
  'from-slate-700 via-indigo-700 to-blue-600',
  'from-slate-700 via-teal-800 to-emerald-700',
  'from-slate-800 via-blue-900 to-indigo-800',
  'from-teal-500 via-emerald-600 to-cyan-600',
  'from-teal-700 via-emerald-700 to-green-600',
  'from-violet-600 via-purple-600 to-fuchsia-500',
])

/** Kart başlık gradyanını beyaz listedeki güvenli Tailwind sınıflarıyla sınırlar */
export function sanitizeCardGradient(
  gradient: string | null | undefined,
  fallback: string = DEFAULT_CARD_GRADIENT,
): string {
  const trimmed = gradient?.trim() ?? ''
  if (ALLOWED_CARD_GRADIENTS.has(trimmed)) return trimmed
  return ALLOWED_CARD_GRADIENTS.has(fallback) ? fallback : DEFAULT_CARD_GRADIENT
}

/** Harici ödeme linkinden sağlayıcı algılama (Shopier / iyzico / Diğer) */
export function detectPaymentProvider(url: string | null | undefined): { key: BookPaymentProvider; label: string } {
  if (!url) return { key: 'other', label: 'Harici Ödeme' }
  const lower = url.toLowerCase()
  if (lower.includes('shopier')) return { key: 'shopier', label: 'Shopier' }
  if (lower.includes('iyzi')) return { key: 'iyzico', label: 'iyzico' }
  return { key: 'other', label: 'Güvenli Ödeme' }
}

/** Bayt değerini okunabilir dosya boyutuna çevirir */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Saniye cinsinden çalışma süresini "1 sa 24 dk" veya "45 dk" biçimine çevirir */
export function formatStudyDuration(seconds: number | null | undefined): string {
  const safeSeconds = typeof seconds === 'number' && Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  if (safeSeconds <= 0) return '0 dk'
  if (safeSeconds < 60) return '1 dk'
  const totalMinutes = Math.floor(safeSeconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes} dk`
  if (minutes === 0) return `${hours} sa`
  return `${hours} sa ${minutes} dk`
}

/** Türkçe karakterleri dönüştürerek URL dostu kısa ad üretir */
export function slugify(text: string) {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ş: 's', ü: 'u' }
  return text
    .replace(/[çğıİöşü]/gi, (c) => map[c] ?? map[c.toLowerCase()] ?? c)
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Türkçe duyarlı, büyük/küçük harf ve aksan bağımsız arama eşleşmesi */
export function matches(haystack: Array<string | null | undefined>, needle: string) {
  const n = normalize(needle)
  if (!n) return true
  return haystack.some((h) => h && normalize(h).includes(n))
}

function normalize(s: string) {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

export function initials(name: string | null | undefined) {
  if (!name) return '?'
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toLocaleUpperCase('tr-TR'))
    .join('')
}

export const roleLabels: Record<Role, string> = {
  student: 'Öğrenci',
  teacher: 'Öğretmen',
  admin: 'Yönetici',
}

export const difficultyLabels: Record<Difficulty, string> = {
  easy: 'Kolay',
  medium: 'Orta',
  hard: 'Zor',
}

export const contentTypeLabels: Record<ContentType, string> = {
  lesson: 'Konu Anlatımı',
  article: 'Makale',
  video: 'Video',
  document: 'Doküman',
}

export const resourceModuleLabels: Record<ResourceModuleKey, string> = {
  'ders-notlari': 'Ders Notları',
  sunular: 'Sunular',
  yazililar: 'Yazılılar',
  sinavlar: 'Sınavlar',
  evraklar: 'Evraklar',
}

export const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim())
