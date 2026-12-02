/**
 * Veri erişim katmanı
 * ------------------------------------------------------------
 * Tüm bileşenler veriyi yalnızca bu dosya üzerinden okur/yazar.
 * Supabase yapılandırılmışsa gerçek veritabanı, değilse
 * src/data/mockData.ts + src/data/mockResources.ts + localStorage
 * kullanılır (Demo Modu).
 */
import { supabase } from '../lib/supabase'
import {
  detectPaymentProvider,
  getEffectiveStreak,
  getIstanbulDateKey,
  isBanActive,
  matches,
  sanitizeCardGradient,
  slugify,
} from '../lib/utils'
import { compressAvatarImageFile, compressImageToWebPFile } from '../components/admin/fileHelpers'
import {
  mockBooks,
  mockCategories,
  mockContactMessages,
  mockContents,
  mockFavorites,
  mockForumReplies,
  mockForumTopics,
  mockNotifications,
  mockProfiles,
  mockQuizResults,
  mockQuizzes,
  mockReports,
} from '../data/mockData'
import { mockActivities, mockModuleResources, mockQuizQuestions } from '../data/mockResources'
import type {
  ActivityKind,
  ActivityProvider,
  AdminStats,
  AppNotification,
  AuthorSummary,
  Book,
  BookSamplePage,
  Category,
  ContactInput,
  ContactMessage,
  Content,
  ContentReport,
  ContentType,
  CreateReportInput,
  Difficulty,
  DocumentFormat,
  FavoriteItemType,
  FavoriteResolved,
  ForumItemType,
  ForumReply,
  ForumTopic,
  InteractiveActivity,
  ModuleResource,
  NotificationType,
  PendingForumItem,
  Profile,
  PublicProfile,
  PublicProfileRecentQuiz,
  Quiz,
  QuizQuestion,
  QuizResult,
  QuizSubmissionDetail,
  QuizSubmissionResult,
  ReportStatus,
  ReportTargetType,
  ResourceModuleKey,
  ResourcePreviewSection,
  Role,
  SearchResults,
  StudyProgressUpdate,
} from '../types'

/** Demo modunda yükleme durumlarını (skeleton) görebilmek için kısa gecikme */
const demoDelay = (ms = 220 + Math.random() * 200) => new Promise((r) => setTimeout(r, ms))

const AUTHOR = 'author:profiles(id, full_name, avatar_url, role)'
const CATEGORY = 'category:categories(*)'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isUuid(value: string | null | undefined): value is string {
  return Boolean(value && UUID_RE.test(value))
}

function toUuidOrNull(value: string | null | undefined): string | null {
  return isUuid(value) ? value : null
}

/**
 * PostgREST filtre (.or / .ilike) enjeksiyonunu ve joker karakter kötüye kullanımını
 * önlemek için arama terimini merkezi olarak temizler.
 */
export function sanitizeSearchTerm(raw: string | null | undefined, maxLen = 100): string {
  if (!raw) return ''
  return raw
    .replace(/[\p{Cc}%,()*_\\"']/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
    .trim()
}

function makeSafeSlug(title: string, fallbackPrefix = 'icerik'): string {
  const raw = slugify(title)
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  const base = (raw.length >= 2 ? raw : fallbackPrefix).slice(0, 200).replace(/-+$/, '')
  const suffix = Math.random().toString(36).slice(2, 8).padEnd(4, '0')
  return `${base || fallbackPrefix}-${suffix}`
}

async function resolveSupabaseUserId(options: { required?: boolean } = {}): Promise<string | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  let session = data.session
  if (session) {
    const expiresAt = session.expires_at ?? 0
    const nowSec = Math.floor(Date.now() / 1000)
    if (!session.access_token || (expiresAt > 0 && expiresAt - nowSec < 60)) {
      const { data: refreshed } = await supabase.auth.refreshSession()
      session = refreshed.session ?? session
    }
  }
  const uid = session?.user?.id ?? null
  if (!uid && options.required) {
    throw new Error('Bu işlem için hesabınıza giriş yapmalısınız.')
  }
  return uid
}

async function requireSupabaseUserId(fallbackId?: string | null): Promise<string> {
  if (!supabase) return fallbackId ?? 'admin'
  const uid = (await resolveSupabaseUserId()) ?? (isUuid(fallbackId) ? fallbackId : null)
  if (!uid) {
    throw new Error('Bu işlem için geçerli bir öğretmen veya yönetici oturumu ile giriş yapmalısınız.')
  }
  return uid
}

function fail(error: { message: string; code?: string; details?: string; hint?: string } | null): never | void {
  if (!error) return
  if (import.meta.env.DEV) {
    console.error('[Bi Ders! Supabase Hatası]', error)
  }
  const msgLower = error.message.toLowerCase()
  if (
    error.code === '42501' ||
    msgLower.includes('row-level security') ||
    msgLower.includes('permission denied')
  ) {
    if (msgLower.includes('giriş yapmalısınız')) {
      throw new Error('Bu işlem için hesabınıza giriş yapmalısınız.')
    }
    if (msgLower.includes('kısıtlan')) {
      throw new Error('Hesabınız kısıtlandığı için bu işlemi gerçekleştiremezsiniz.')
    }
    throw new Error(
      'Bu işlem için yetkiniz yok veya hesabınız kısıtlanmış olabilir.',
    )
  }
  if (error.code === 'P0001') {
    throw new Error('Çok sık işlem yapıyorsunuz. Lütfen bir dakika bekleyip tekrar deneyin.')
  }
  if (error.code === 'P0002') {
    throw new Error('İstenen kayıt bulunamadı.')
  }
  if (error.code === '23505') {
    throw new Error('Bu kayıt zaten mevcut.')
  }
  if (error.code === '23514') {
    throw new Error('Girilen bilgiler geçerli biçim veya güvenlik kurallarına uymuyor.')
  }
  if (error.code === '23503') {
    throw new Error('İlişkili kayıt bulunamadı veya işlem tamamlanamadı.')
  }
  if (error.code === '22023' || error.code === '22P02') {
    if (msgLower.includes('kendi hesabını')) {
      throw new Error(error.message)
    }
    throw new Error('Gönderilen veri biçimi geçersiz.')
  }
  throw new Error('İşlem sırasında bir hata oluştu. Lütfen bilgilerinizi kontrol edip tekrar deneyin.')
}

/** Demo modunda yapılan değişiklikleri tarayıcıda (localStorage) saklar */
const demoStore = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`biders:demo:${key}`)
      return raw ? (JSON.parse(raw) as T) : fallback
    } catch {
      return fallback
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(`biders:demo:${key}`, JSON.stringify(value))
    } catch {
      /* depolama kapalıysa sessizce yok say */
    }
  },
  setStrict(key: string, value: unknown) {
    try {
      localStorage.setItem(`biders:demo:${key}`, JSON.stringify(value))
    } catch {
      throw new Error(
        'Tarayıcı yerel depolama alanı (localStorage) doldu. Daha küçük bir dosya yükleyin veya harici dosya linki (PDF/Drive URL) kullanın.',
      )
    }
  },
}

// ---------------------------------------------------------------
// Dosya Yükleme & Silme Katmanı (Cloudflare R2 Worker / Demo Modu)
// ---------------------------------------------------------------
export const MAX_R2_UPLOAD_BYTES = 25 * 1024 * 1024 // 25 MB
/** Canlı (Supabase bağlı) ortamlarda VITE_UPLOAD_API_URL boşsa kullanılan varsayılan R2 Worker adresi */
export const DEFAULT_UPLOAD_API_URL = 'https://upload.biders.org'

export type UploadedFileResult = {
  url: string
  key: string | null
  size: number
  contentType: string
  fileName: string
  provider: 'r2' | 'demo'
}

/**
 * Aktif Cloudflare R2 Worker adresini döner.
 * - Demo Modu'nda (Supabase bağlı değilken) boş string döner (JWT olmadığı için R2 çağrılmaz).
 * - Canlı modda önce VITE_UPLOAD_API_URL, boşsa DEFAULT_UPLOAD_API_URL (https://upload.biders.org) kullanılır.
 */
export function getUploadApiUrl(): string {
  if (!supabase) return ''
  const raw = (import.meta.env.VITE_UPLOAD_API_URL ?? '').trim().replace(/\/$/, '')
  if (raw) {
    try {
      const parsed = new URL(raw)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString().replace(/\/$/, '')
      }
    } catch {
      /* geçersiz URL ise varsayılan üretim Worker adresine düş */
    }
  }
  return DEFAULT_UPLOAD_API_URL
}

/** Gerçek sunucu (Cloudflare R2 Worker) dosya yüklemesi etkin mi? */
export function isR2UploadConfigured(): boolean {
  return Boolean(getUploadApiUrl())
}

function fileToDataUrl(file: File, maxBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > maxBytes) {
      const mb = (maxBytes / (1024 * 1024)).toFixed(1)
      reject(
        new Error(
          `Dosya boyutu Demo Modu sınırını (${mb} MB) aşıyor. Daha küçük bir dosya seçin veya harici dosya linki (URL) girin.`,
        ),
      )
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Dosya okunamadı.'))
    }
    reader.onerror = () => reject(new Error('Dosya okunurken bir hata oluştu.'))
    reader.readAsDataURL(file)
  })
}

function normalizeBearerToken(raw: string | null | undefined): string | null {
  if (!raw) return null
  const cleaned = raw.trim().replace(/^Bearer\s+/i, '').trim()
  return cleaned.length > 0 ? cleaned : null
}

function hasValidUserJwtClaims(token: string, minTtlSec = 60): boolean {
  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return false
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')
    const claims = JSON.parse(atob(padded)) as { sub?: unknown; exp?: unknown }
    const sub = typeof claims.sub === 'string' ? claims.sub.trim() : ''
    if (!UUID_RE.test(sub)) return false
    if (typeof claims.exp === 'number' && Number.isFinite(claims.exp)) {
      const nowSec = Math.floor(Date.now() / 1000)
      if (claims.exp - nowSec < minTtlSec) return false
    }
    return true
  } catch {
    return false
  }
}

async function getSupabaseAccessToken(forceRefresh = false): Promise<string | null> {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  const session = data.session
  const currentToken = normalizeBearerToken(session?.access_token)

  if (!session) {
    if (!forceRefresh) return null
    const { data: refreshed } = await supabase.auth.refreshSession()
    return normalizeBearerToken(refreshed.session?.access_token)
  }

  const expiresAt = session.expires_at ?? 0
  const nowSec = Math.floor(Date.now() / 1000)
  const needsRefresh =
    forceRefresh ||
    !currentToken ||
    !hasValidUserJwtClaims(currentToken) ||
    (expiresAt > 0 && expiresAt - nowSec < 60)

  if (needsRefresh) {
    const { data: refreshed } = await supabase.auth.refreshSession(
      session.refresh_token ? { refresh_token: session.refresh_token } : undefined,
    )
    const refreshedToken = normalizeBearerToken(refreshed.session?.access_token)
    if (refreshedToken && hasValidUserJwtClaims(refreshedToken, 5)) {
      return refreshedToken
    }
    if (!forceRefresh && currentToken && hasValidUserJwtClaims(currentToken, 5)) {
      return currentToken
    }
    return null
  }

  return currentToken
}

function buildUploadHttpErrorMessage(status: number, serverError?: string): string {
  const cleaned = serverError?.trim()
  if (cleaned) return cleaned
  if (status === 401) return 'Oturum süreniz dolmuş veya doğrulanamadı. Lütfen yeniden giriş yapıp tekrar deneyin.'
  if (status === 403) return 'Bu yükleme işlemi için yetkiniz bulunmuyor veya erişim reddedildi.'
  if (status === 413) return 'Yüklenen görsel izin verilen boyut sınırını (1 MB) aşıyor.'
  if (status === 507) return 'Depolama kotası sınırına ulaşıldı. Lütfen daha sonra tekrar deneyin.'
  return `Dosya yüklenemedi (HTTP ${status}). Lütfen tekrar deneyin.`
}

/**
 * Dosyayı yükler:
 * - Görsel dosyaları (image/*) varsayılan olarak fileHelpers.ts ile WebP'ye sıkıştırılır.
 * - Canlı modda (Supabase yapılandırılmışsa) HER ZAMAN Cloudflare R2 Worker'a (POST /upload + Bearer token) gönderir;
 *   asla sessizce localStorage / Data URL'ye düşmez.
 * - Yalnızca Demo Modu'nda (!supabase) tarayıcı içi Data URL olarak saklanır.
 */
export async function uploadFile(
  file: File,
  options: { folder?: string; maxDemoBytes?: number; compressImage?: boolean; maxImageDimension?: number } = {},
): Promise<UploadedFileResult> {
  const prepared =
    file.type.startsWith('image/') && options.compressImage !== false
      ? await compressImageToWebPFile(file, options.maxImageDimension ?? 1200)
      : file

  const uploadApiUrl = getUploadApiUrl()

  if (!supabase || !uploadApiUrl) {
    const url = await fileToDataUrl(prepared, options.maxDemoBytes ?? 1_500_000)
    return {
      url,
      key: null,
      size: prepared.size,
      contentType: prepared.type,
      fileName: prepared.name,
      provider: 'demo',
    }
  }

  if (prepared.size > MAX_R2_UPLOAD_BYTES) {
    throw new Error('Dosya boyutu en fazla 25 MB olabilir.')
  }

  let accessToken = await getSupabaseAccessToken()
  if (!accessToken) {
    throw new Error('Dosya yüklemek için hesabınıza giriş yapmalısınız.')
  }

  const postMultipart = async (token: string): Promise<Response> => {
    const formData = new FormData()
    formData.append('file', prepared, prepared.name)
    if (options.folder) {
      formData.append('folder', options.folder)
    }
    return fetch(`${uploadApiUrl}/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
      },
      body: formData,
    })
  }

  let response: Response
  try {
    response = await postMultipart(accessToken)
    if (response.status === 401) {
      const refreshedToken = await getSupabaseAccessToken(true)
      if (refreshedToken) {
        accessToken = refreshedToken
        response = await postMultipart(accessToken)
      }
    }
  } catch {
    throw new Error(
      'Fotoğraf yükleme sunucusuna şu anda ulaşılamıyor. İnternet bağlantınızı kontrol edip lütfen tekrar deneyin.',
    )
  }

  let payload: {
    url?: string
    key?: string
    size?: number
    contentType?: string
    error?: string
  } = {}

  try {
    const rawText = await response.text()
    if (rawText.trim()) {
      payload = JSON.parse(rawText) as typeof payload
    }
  } catch {
    payload = {}
  }

  const uploadedUrl = typeof payload.url === 'string' ? payload.url.trim() : ''
  if (!response.ok || !uploadedUrl) {
    if (response.status === 401) {
      const { data: userData, error: userErr } = await supabase.auth.getUser(accessToken).catch(() => ({
        data: { user: null },
        error: new Error('auth_check_failed'),
      }))
      if (userErr || !userData.user?.id || !UUID_RE.test(userData.user.id)) {
        throw new Error('Oturumunuzun süresi dolmuş veya doğrulanamadı. Lütfen çıkış yapıp hesabınıza yeniden giriş yapın.')
      }
      const workerMsg = buildUploadHttpErrorMessage(response.status, payload.error)
      throw new Error(
        `${workerMsg} (Oturumunuz Supabase üzerinde geçerli; Cloudflare Worker SUPABASE_URL / SUPABASE_ANON_KEY ayarlarını kontrol edin.)`,
      )
    }
    throw new Error(buildUploadHttpErrorMessage(response.status, payload.error))
  }

  return {
    url: uploadedUrl,
    key: payload.key ?? null,
    size: payload.size ?? prepared.size,
    contentType: payload.contentType ?? prepared.type,
    fileName: prepared.name,
    provider: 'r2',
  }
}

export const MAX_AVATAR_R2_UPLOAD_BYTES = 1 * 1024 * 1024 // 1 MB

function isAvatarFormatRejectedError(message: string): boolean {
  const m = message.toLowerCase()
  return (
    m.includes('webp') ||
    m.includes('mime') ||
    m.includes('uzantı') ||
    m.includes('format') ||
    m.includes('desteklenmeyen dosya türü')
  )
}

/**
 * Profil fotoğrafını istemci tarafında ortadan 1:1 kare kırparak 512x512 WebP (veya JPEG yedekli)
 * boyuta sıkıştırır, 1 MB altına indirir ve mevcut Cloudflare R2 Worker'ın kabul ettiği
 * `avatars` klasörüne yükler.
 */
export async function uploadAvatar(file: File, userId: string): Promise<UploadedFileResult> {
  const cleanUserId = userId.trim()
  if (!cleanUserId) {
    throw new Error('Profil fotoğrafı yüklemek için hesabınıza giriş yapmalısınız.')
  }

  const compressed = await compressAvatarImageFile(file, 512, 0.84, 'image/webp')
  if (compressed.size > MAX_AVATAR_R2_UPLOAD_BYTES) {
    throw new Error('Profil fotoğrafı en fazla 1 MB olabilir.')
  }

  try {
    return await uploadFile(compressed, {
      folder: 'avatars',
      compressImage: false,
      maxDemoBytes: MAX_AVATAR_R2_UPLOAD_BYTES,
    })
  } catch (err) {
    // Sunucu herhangi bir nedenle image/webp kabul etmezse otomatik olarak image/jpeg (.jpg) ile tekrar dene
    if (compressed.type === 'image/webp' && err instanceof Error && isAvatarFormatRejectedError(err.message)) {
      const jpegFallback = await compressAvatarImageFile(file, 512, 0.84, 'image/jpeg')
      if (jpegFallback.size > MAX_AVATAR_R2_UPLOAD_BYTES) {
        throw new Error('Profil fotoğrafı en fazla 1 MB olabilir.')
      }
      return uploadFile(jpegFallback, {
        folder: 'avatars',
        compressImage: false,
        maxDemoBytes: MAX_AVATAR_R2_UPLOAD_BYTES,
      })
    }
    throw err
  }
}

/**
 * Cloudflare R2'deki dosyayı siler (DELETE /delete).
 * Demo Modu'nda veya yerel/harici URL'lerde sessizce atlanır.
 */
export async function deleteUploadedFile(
  urlOrKey: string | null | undefined,
  options: { silent?: boolean } = {},
): Promise<boolean> {
  const trimmed = urlOrKey?.trim()
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('/')) {
    return false
  }

  const uploadApiUrl = getUploadApiUrl()
  if (!uploadApiUrl) return false

  const accessToken = await getSupabaseAccessToken()
  if (!accessToken) {
    if (options.silent) return false
    throw new Error('Dosya silmek için giriş yapmalısınız.')
  }

  const isUrl = /^https?:\/\//i.test(trimmed)
  let response: Response
  try {
    response = await fetch(`${uploadApiUrl}/delete`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(isUrl ? { url: trimmed } : { key: trimmed }),
    })
  } catch {
    if (options.silent) return false
    throw new Error(`Dosya silme sunucusuna (${uploadApiUrl}/delete) ulaşılamadı.`)
  }

  if (!response.ok) {
    if (options.silent) return false
    const payload = (await response.json().catch(() => ({}))) as { error?: string }
    throw new Error(payload.error ?? `Dosya silinemedi (HTTP ${response.status}).`)
  }

  return true
}

// ---------------------------------------------------------------
// Forum Demo Yardımcıları (localStorage kalıcılığı)
// ---------------------------------------------------------------
type TopicPatch = Partial<Pick<ForumTopic, 'is_pinned' | 'is_locked' | 'is_solved' | 'reply_count' | 'last_activity_at' | 'view_count'>>
type LikesMap = Record<string, string[]> // key: "topic:id" | "reply:id" -> userId[]

function getLikesMap(): LikesMap {
  return demoStore.get<LikesMap>('forum_likes', {})
}

function getDemoLikeCount(baseCount: number, key: string): number {
  const map = getLikesMap()
  return baseCount + (map[key]?.length ?? 0)
}

/** Demo: öğretmen silme talepleri (id -> { at, by }) */
type DemoPendingMap = Record<string, { at: string; by: string }>

function getDemoPending(type: ForumItemType): DemoPendingMap {
  return demoStore.get<DemoPendingMap>(type === 'topic' ? 'forum_topics_pending' : 'forum_replies_pending', {})
}

function setDemoPending(type: ForumItemType, map: DemoPendingMap): void {
  demoStore.set(type === 'topic' ? 'forum_topics_pending' : 'forum_replies_pending', map)
}

function assertDemoNotBanned(userId: string | null | undefined): void {
  if (!userId) return
  const base = mockProfiles.find((p) => p.id === userId)
  const roles = demoStore.get<Record<string, Role>>('roles', {})
  const effectiveRole = roles[userId] ?? base?.role ?? 'student'
  if (effectiveRole === 'admin') return
  const bans = demoStore.get<
    Record<string, { is_banned: boolean; banned_until: string | null; ban_reason: string | null }>
  >('user_bans', {})
  const ban = bans[userId] ?? base
  if (ban && isBanActive(ban)) {
    throw new Error('Hesabınız kısıtlandığı için bu işlemi gerçekleştiremezsiniz.')
  }
}

type DemoStreakRecord = {
  current_streak: number
  longest_streak: number
  last_streak_date: string | null
  daily_study_seconds: number
  daily_study_date: string | null
}

export function getDemoStreakState(
  userId: string,
  base?: Partial<Pick<Profile, 'current_streak' | 'longest_streak' | 'last_streak_date' | 'daily_study_seconds' | 'daily_study_date'>>,
): DemoStreakRecord {
  const map = demoStore.get<Record<string, DemoStreakRecord>>('streaks', {})
  const saved = map[userId]
  const rawCur = saved?.current_streak ?? base?.current_streak ?? 0
  const lastDate = saved?.last_streak_date ?? base?.last_streak_date ?? null
  const effectiveCur = getEffectiveStreak({ current_streak: rawCur, last_streak_date: lastDate })
  const longest = Math.max(saved?.longest_streak ?? base?.longest_streak ?? 0, effectiveCur)
  const today = getIstanbulDateKey()
  const dailyDate = saved?.daily_study_date ?? base?.daily_study_date ?? null
  const dailySec = dailyDate === today ? Math.max(0, saved?.daily_study_seconds ?? base?.daily_study_seconds ?? 0) : 0
  return {
    current_streak: effectiveCur,
    longest_streak: longest,
    last_streak_date: lastDate,
    daily_study_seconds: dailySec,
    daily_study_date: dailyDate,
  }
}

function recordDemoStreakActivity(userId: string): DemoStreakRecord {
  const base = mockProfiles.find((p) => p.id === userId)
  const current = getDemoStreakState(userId, base)
  const today = getIstanbulDateKey()
  const yesterday = getIstanbulDateKey(new Date(Date.now() - 86_400_000))

  let nextCur = current.current_streak
  if (current.last_streak_date === today) {
    nextCur = Math.max(current.current_streak, 1)
  } else if (current.last_streak_date === yesterday) {
    nextCur = Math.max(current.current_streak, 0) + 1
  } else {
    nextCur = 1
  }
  const nextLong = Math.max(current.longest_streak, nextCur)
  const updated: DemoStreakRecord = {
    ...current,
    current_streak: nextCur,
    longest_streak: nextLong,
    last_streak_date: today,
  }
  const map = demoStore.get<Record<string, DemoStreakRecord>>('streaks', {})
  map[userId] = updated
  demoStore.set('streaks', map)
  return updated
}

function pushDemoNotification(entry: Omit<AppNotification, 'id' | 'is_read' | 'created_at'>): void {
  if (!entry.user_id || entry.user_id === entry.actor_id) return
  const added = demoStore.get<AppNotification[]>('notifications_added', [])
  if (
    entry.type === 'comment_like' &&
    added.some(
      (n) =>
        n.user_id === entry.user_id &&
        n.actor_id === entry.actor_id &&
        n.type === 'comment_like' &&
        n.link === entry.link &&
        Date.now() - new Date(n.created_at).getTime() < 3_600_000,
    )
  ) {
    return
  }
  const created: AppNotification = {
    ...entry,
    id: `ntf-custom-${crypto.randomUUID()}`,
    is_read: false,
    created_at: new Date().toISOString(),
  }
  demoStore.set('notifications_added', [created, ...added].slice(0, 100))
}

/** Silinme onayı bekleyen (gizlenmiş) forum içeriği mi? */
function isPendingDeletion(item: { deletion_requested_at?: string | null }): boolean {
  return Boolean(item.deletion_requested_at)
}

function getMergedDemoTopics(includePending = false): ForumTopic[] {
  const added = demoStore.get<ForumTopic[]>('forum_topics_added', [])
  const patches = demoStore.get<Record<string, TopicPatch>>('forum_topics_patches', {})
  const deleted = new Set(demoStore.get<string[]>('forum_topics_deleted', []))
  const pending = getDemoPending('topic')
  const allReplies = getMergedDemoReplies()

  const combined = [...added, ...mockForumTopics]
    .filter((t) => !deleted.has(t.id))
    .filter((t) => includePending || !pending[t.id])
  return combined.map((t) => {
    const patch = patches[t.id]
    const topicReplies = allReplies.filter((r) => r.topic_id === t.id)
    const latestReply = topicReplies[topicReplies.length - 1]
    const baseLikes = t.like_count ?? 0
    return {
      ...t,
      ...patch,
      reply_count: topicReplies.length,
      last_activity_at: patch?.last_activity_at ?? latestReply?.created_at ?? t.last_activity_at,
      like_count: getDemoLikeCount(baseLikes, `topic:${t.id}`),
      is_hidden: Boolean(pending[t.id]),
      deletion_requested_at: pending[t.id]?.at ?? null,
      deletion_requested_by: pending[t.id]?.by ?? null,
    }
  })
}

function getMergedDemoReplies(includePending = false): ForumReply[] {
  const added = demoStore.get<ForumReply[]>('forum_replies_added', [])
  const acceptedMap = demoStore.get<Record<string, boolean>>('forum_replies_accepted', {})
  const deleted = new Set(demoStore.get<string[]>('forum_replies_deleted', []))
  const pending = getDemoPending('reply')

  return [...mockForumReplies, ...added]
    .filter((r) => !deleted.has(r.id))
    .filter((r) => includePending || !pending[r.id])
    .map((r) => ({
      ...r,
      is_accepted: acceptedMap[r.id] !== undefined ? acceptedMap[r.id]! : r.is_accepted,
      like_count: getDemoLikeCount(r.like_count ?? 0, `reply:${r.id}`),
      is_hidden: Boolean(pending[r.id]),
      deletion_requested_at: pending[r.id]?.at ?? null,
      deletion_requested_by: pending[r.id]?.by ?? null,
    }))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
}

// ---------------------------------------------------------------
// Demo Modu Birleştirme Yardımcıları (İçerik, Doküman, Etkinlik, Test, Kitap)
// ---------------------------------------------------------------
function getMergedDemoContents(): Content[] {
  const added = demoStore.get<Content[]>('contents_added', [])
  const deleted = new Set(demoStore.get<string[]>('contents_deleted', []))
  return [...added, ...mockContents]
    .filter((c) => !deleted.has(c.id))
    .sort((a, b) => (b.published_at ?? b.created_at).localeCompare(a.published_at ?? a.created_at))
}

function getMergedDemoResources(): ModuleResource[] {
  const added = demoStore.get<ModuleResource[]>('custom_resources', [])
  const deleted = new Set(demoStore.get<string[]>('deleted_resources', []))

  return [...added, ...mockModuleResources]
    .filter((r) => !deleted.has(r.id))
    .sort((a, b) => b.published_at.localeCompare(a.published_at))
}

function getMergedDemoActivities(): InteractiveActivity[] {
  const custom = demoStore.get<InteractiveActivity[]>('custom_activities', [])
  const deleted = new Set(demoStore.get<string[]>('deleted_activities', []))
  const playOffsets = demoStore.get<Record<string, number>>('activity_plays', {})

  return [...custom, ...mockActivities]
    .filter((a) => !deleted.has(a.id))
    .map((a) => ({
      ...a,
      play_count: a.play_count + (playOffsets[a.id] ?? 0),
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

function getMergedDemoQuizzes(): Quiz[] {
  const added = demoStore.get<Quiz[]>('custom_quizzes', [])
  const deleted = new Set(demoStore.get<string[]>('deleted_quizzes', []))
  const customQuestions = demoStore.get<Record<string, QuizQuestion[]>>('custom_quiz_questions', {})

  return [...added, ...mockQuizzes]
    .filter((q) => !deleted.has(q.id))
    .map((q) => ({
      ...q,
      question_count: customQuestions[q.id]?.length ?? mockQuizQuestions[q.id]?.length ?? q.question_count ?? 0,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

function getMergedDemoQuizQuestions(quizId: string): QuizQuestion[] {
  const customQuestions = demoStore.get<Record<string, QuizQuestion[]>>('custom_quiz_questions', {})
  return customQuestions[quizId] ?? mockQuizQuestions[quizId] ?? []
}

function getMergedDemoBooks(): Book[] {
  const added = demoStore.get<Book[]>('books_added', [])
  const patches = demoStore.get<Record<string, Partial<Book>>>('books_patches', {})
  const deleted = new Set(demoStore.get<string[]>('books_deleted', []))

  return [...added, ...mockBooks]
    .filter((b) => !deleted.has(b.id))
    .map((b) => {
      const patch = patches[b.id]
      if (!patch) return b
      const merged: Book = { ...b, ...patch }
      if (patch.category_id !== undefined) {
        merged.category = patch.category_id ? mockCategories.find((c) => c.id === patch.category_id) ?? null : null
      }
      return merged
    })
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

const MODULE_GRADIENTS: Record<ResourceModuleKey, string> = {
  sunular: 'from-amber-500 via-orange-500 to-rose-500',
  'ders-notlari': 'from-blue-600 via-indigo-600 to-cyan-500',
  yazililar: 'from-rose-600 via-red-600 to-orange-500',
  sinavlar: 'from-slate-800 via-blue-900 to-indigo-800',
  evraklar: 'from-teal-700 via-emerald-700 to-green-600',
}

const RESOURCE_MODULE_KEYS: ResourceModuleKey[] = [
  'sunular',
  'ders-notlari',
  'yazililar',
  'sinavlar',
  'evraklar',
]
const MODULE_TAG_PREFIX = 'module:'
const FORMAT_TAG_PREFIX = 'format:'
const ACTIVITY_MODULE_TAG = 'module:etkinlikler'
const RESOURCE_MODULE_TAGS = RESOURCE_MODULE_KEYS.map((m) => `${MODULE_TAG_PREFIX}${m}`)
const ALL_MODULE_TAGS = [...RESOURCE_MODULE_TAGS, ACTIVITY_MODULE_TAG]

type StoredResourcePayload = {
  __biders_resource: 1
  module: ResourceModuleKey
  unit: string
  format: DocumentFormat
  file_size: string
  page_count: number
  preview_sections: ResourcePreviewSection[]
}

type StoredActivityPayload = {
  __biders_activity: 1
  kind: ActivityKind
  provider: ActivityProvider
  unit: string
  duration_minutes: number
  gradient: string
}

function isResourceModuleKey(value: unknown): value is ResourceModuleKey {
  return typeof value === 'string' && (RESOURCE_MODULE_KEYS as string[]).includes(value)
}

function parseDocumentFormat(value: unknown, fileUrl?: string | null): DocumentFormat {
  if (value === 'PDF' || value === 'PPTX' || value === 'DOCX') return value
  const lower = (fileUrl ?? '').toLowerCase()
  if (lower.endsWith('.pptx') || lower.endsWith('.ppt')) return 'PPTX'
  if (lower.endsWith('.docx') || lower.endsWith('.doc')) return 'DOCX'
  return 'PDF'
}

function parseJsonBody<T extends Record<string, unknown>>(body: string | null | undefined): T | null {
  if (!body) return null
  const trimmed = body.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const parsed = JSON.parse(trimmed) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as T) : null
  } catch {
    return null
  }
}

function contentRowToModuleResource(row: Content, fallbackModule?: ResourceModuleKey): ModuleResource {
  const meta = parseJsonBody<Partial<StoredResourcePayload>>(row.body)
  const rawTags = Array.isArray(row.tags) ? row.tags : []

  const moduleFromTag = rawTags
    .find((t) => t.startsWith(MODULE_TAG_PREFIX))
    ?.slice(MODULE_TAG_PREFIX.length)
  const formatFromTag = rawTags
    .find((t) => t.startsWith(FORMAT_TAG_PREFIX))
    ?.slice(FORMAT_TAG_PREFIX.length)

  const mod: ResourceModuleKey = isResourceModuleKey(meta?.module)
    ? meta.module
    : isResourceModuleKey(moduleFromTag)
      ? moduleFromTag
      : (fallbackModule ?? 'ders-notlari')

  const unit = typeof meta?.unit === 'string' && meta.unit.trim() ? meta.unit.trim() : 'Genel'
  const format = parseDocumentFormat(meta?.format ?? formatFromTag, row.file_url)
  const fileSize = typeof meta?.file_size === 'string' && meta.file_size.trim() ? meta.file_size.trim() : '—'
  const pageCount = Math.max(1, Math.round(Number(meta?.page_count) || 1))
  const summary = row.summary?.trim() || 'Yönetim panelinden eklenen güncel eğitim materyali.'

  const rawSections = Array.isArray(meta?.preview_sections) ? meta.preview_sections : []
  const validSections: ResourcePreviewSection[] = rawSections
    .filter((s): s is ResourcePreviewSection => Boolean(s && typeof s.heading === 'string' && typeof s.content === 'string'))
    .map((s) => ({
      heading: s.heading,
      content: s.content,
      ...(Array.isArray(s.items) ? { items: s.items.map(String) } : {}),
    }))

  const previewSections: ResourcePreviewSection[] = validSections.length
    ? validSections
    : [
        {
          heading: `${unit} — İçerik Özeti`,
          content: (!meta && row.body?.trim()) || summary,
        },
      ]

  const cleanTags = rawTags.filter((t) => !t.startsWith(MODULE_TAG_PREFIX) && !t.startsWith(FORMAT_TAG_PREFIX))

  return {
    id: row.id,
    module: mod,
    title: row.title,
    summary,
    grade: row.grade?.trim() || 'Genel',
    category_id: row.category_id ?? null,
    category: row.category ?? null,
    unit,
    format,
    file_size: fileSize,
    page_count: pageCount,
    download_count: row.download_count ?? row.view_count ?? 0,
    gradient: MODULE_GRADIENTS[mod],
    file_url: row.file_url ?? null,
    preview_sections: previewSections,
    tags: cleanTags,
    author: row.author ?? null,
    published_at: row.published_at ?? row.created_at,
  }
}

function contentRowToActivity(row: Content): InteractiveActivity {
  const meta = parseJsonBody<Partial<StoredActivityPayload>>(row.body)
  const kind: ActivityKind = meta?.kind === 'game' ? 'game' : 'activity'
  const provider: ActivityProvider =
    meta?.provider === 'wordwall' || meta?.provider === 'h5p' || meta?.provider === 'html5'
      ? meta.provider
      : 'html5'
  const unit = typeof meta?.unit === 'string' && meta.unit.trim() ? meta.unit.trim() : 'Genel'
  const durationMinutes = Math.max(1, Math.round(Number(meta?.duration_minutes) || 5))
  const defaultGradient =
    kind === 'game'
      ? 'from-fuchsia-600 via-purple-600 to-indigo-600'
      : 'from-cyan-600 via-blue-600 to-indigo-600'
  const gradient = sanitizeCardGradient(
    typeof meta?.gradient === 'string' ? meta.gradient : null,
    defaultGradient,
  )
  const cleanTags = (Array.isArray(row.tags) ? row.tags : []).filter((t) => !t.startsWith(MODULE_TAG_PREFIX))

  return {
    id: row.id,
    title: row.title,
    description: row.summary?.trim() || 'Harici güvenli iframe embed etkinliği.',
    kind,
    provider,
    grade: row.grade?.trim() || 'Genel',
    category_id: row.category_id ?? null,
    category: row.category ?? null,
    unit,
    duration_minutes: durationMinutes,
    play_count: row.view_count ?? 0,
    gradient,
    embed_url: row.file_url ?? null,
    tags: cleanTags,
    author: row.author ?? null,
    created_at: row.created_at,
  }
}

// ---------------------------------------------------------------
// Kategoriler
// ---------------------------------------------------------------
export async function getCategories(): Promise<Category[]> {
  if (!supabase) {
    await demoDelay(120)
    return mockCategories
  }
  const { data, error } = await supabase.from('categories').select('*').order('sort_order')
  fail(error)
  return (data ?? []) as Category[]
}

// ---------------------------------------------------------------
// İçerikler (/dersler)
// ---------------------------------------------------------------
type ListOptions = { limit?: number; query?: string; categorySlug?: string }

export async function getContents({ limit, query, categorySlug }: ListOptions = {}): Promise<Content[]> {
  const hasRawQuery = Boolean(query && query.trim())
  const cleanQuery = query ? sanitizeSearchTerm(query) : ''
  if (hasRawQuery && !cleanQuery) return []

  if (!supabase) {
    await demoDelay()
    let list = getMergedDemoContents().filter((c) => c.status === 'published')
    if (categorySlug) list = list.filter((c) => c.category?.slug === categorySlug)
    if (cleanQuery) list = list.filter((c) => matches([c.title, c.summary, c.category?.name, ...c.tags], cleanQuery))
    return limit ? list.slice(0, limit) : list
  }
  let q = supabase
    .from('contents')
    .select(`*, ${AUTHOR}, ${categorySlug ? 'category:categories!inner(*)' : CATEGORY}`)
    .eq('status', 'published')
    .not('tags', 'ov', `{${ALL_MODULE_TAGS.join(',')}}`)
    .order('published_at', { ascending: false })
  if (categorySlug) q = q.eq('category.slug', categorySlug)
  if (cleanQuery) {
    q = q.or(`title.ilike.%${cleanQuery}%,summary.ilike.%${cleanQuery}%,search_vector.wfts(turkish).${cleanQuery}`)
  }
  if (limit) q = q.limit(limit)
  const { data, error } = await q
  fail(error)
  return (data ?? []) as unknown as Content[]
}

export async function getContentBySlug(slug: string): Promise<Content | null> {
  if (!supabase) {
    await demoDelay()
    return getMergedDemoContents().find((c) => c.slug === slug) ?? null
  }
  const { data, error } = await supabase
    .from('contents')
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .eq('slug', slug)
    .maybeSingle()
  fail(error)
  if (data) void supabase.rpc('increment_view', { p_table: 'contents', p_id: data.id })
  return data as unknown as Content | null
}

export type CreateContentInput = {
  title: string
  summary: string
  body: string
  type: ContentType
  category_id: string | null
  grade: string
  file_url?: string | null
  tags: string[]
}

export async function createContent(input: CreateContentInput, author: AuthorSummary): Promise<Content> {
  const title = input.title.trim()
  if (title.length < 3) throw new Error('Başlık en az 3 karakter olmalıdır.')
  const baseSlug = slugify(title) || `ders-${Date.now()}`

  if (!supabase) {
    await demoDelay(200)
    const existingAll = getMergedDemoContents()
    let slug = baseSlug
    let suffix = 2
    while (existingAll.some((c) => c.slug === slug)) {
      slug = `${baseSlug}-${suffix++}`
    }
    const now = new Date().toISOString()
    const category = input.category_id ? mockCategories.find((c) => c.id === input.category_id) ?? null : null
    const created: Content = {
      id: `ct-${crypto.randomUUID()}`,
      author_id: author.id,
      category_id: category?.id ?? null,
      title,
      slug,
      summary: input.summary.trim() || null,
      body: input.body.trim() || null,
      type: input.type,
      status: 'published',
      grade: input.grade.trim() || null,
      cover_url: null,
      file_url: input.file_url?.trim() || null,
      video_url: null,
      tags: input.tags,
      view_count: 1,
      published_at: now,
      created_at: now,
      author,
      category,
    }
    const existing = demoStore.get<Content[]>('contents_added', [])
    demoStore.setStrict('contents_added', [created, ...existing])
    return created
  }

  const authorId = await requireSupabaseUserId(author.id)
  const cleanTags = input.tags
    .map((t) => t.trim())
    .filter((t) => t && !t.startsWith(MODULE_TAG_PREFIX) && !t.startsWith(FORMAT_TAG_PREFIX))
  const { data, error } = await supabase
    .from('contents')
    .insert({
      author_id: authorId,
      category_id: toUuidOrNull(input.category_id),
      title: title.slice(0, 200),
      slug: makeSafeSlug(title, 'ders'),
      summary: input.summary.trim().slice(0, 500) || null,
      body: input.body.trim() || null,
      type: input.type,
      status: 'published',
      grade: input.grade.trim() || null,
      file_url: input.file_url?.trim() || null,
      tags: cleanTags,
    })
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .single()
  fail(error)
  return data as unknown as Content
}

export async function deleteContent(contentId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(150)
    const target = getMergedDemoContents().find((c) => c.id === contentId)
    const deleted = demoStore.get<string[]>('contents_deleted', [])
    if (!deleted.includes(contentId)) {
      demoStore.set('contents_deleted', [...deleted, contentId])
    }
    if (target?.file_url) void deleteUploadedFile(target.file_url, { silent: true })
    if (target?.cover_url) void deleteUploadedFile(target.cover_url, { silent: true })
    return
  }
  const { data, error } = await supabase
    .from('contents')
    .delete()
    .eq('id', contentId)
    .select('id, file_url, cover_url')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('İçerik silinemedi veya bu işlem için yetkiniz yok.')
  }
  if (data.file_url) void deleteUploadedFile(String(data.file_url), { silent: true })
  if (data.cover_url) void deleteUploadedFile(String(data.cover_url), { silent: true })
}

// ---------------------------------------------------------------
// 5 Doküman Modülü (Sunular, Ders Notları, Yazılılar, Sınavlar, Evraklar)
// ---------------------------------------------------------------
export type ResourceFilterOptions = {
  grade?: string
  categorySlug?: string
  unit?: string
  query?: string
}

export async function getModuleResources(
  module: ResourceModuleKey,
  { grade, categorySlug, unit, query }: ResourceFilterOptions = {},
): Promise<{ items: ModuleResource[]; grades: string[]; units: string[] }> {
  let base: ModuleResource[]

  if (!supabase) {
    await demoDelay(180)
    base = getMergedDemoResources().filter((r) => r.module === module)
  } else {
    const { data, error } = await supabase
      .from('contents')
      .select(`*, ${AUTHOR}, ${CATEGORY}`)
      .eq('status', 'published')
      .contains('tags', [`${MODULE_TAG_PREFIX}${module}`])
      .order('published_at', { ascending: false })
      .limit(200)
    fail(error)
    base = ((data ?? []) as unknown as Content[]).map((row) => contentRowToModuleResource(row, module))
  }

  const grades = Array.from(new Set(base.map((r) => r.grade)))
  const unitSource = base.filter(
    (r) => (!grade || r.grade === grade) && (!categorySlug || r.category?.slug === categorySlug),
  )
  const units = Array.from(new Set(unitSource.map((r) => r.unit)))

  let filtered = base
  if (grade) filtered = filtered.filter((r) => r.grade === grade)
  if (categorySlug) filtered = filtered.filter((r) => r.category?.slug === categorySlug)
  if (unit) filtered = filtered.filter((r) => r.unit === unit)
  if (query) {
    filtered = filtered.filter((r) =>
      matches([r.title, r.summary, r.unit, r.grade, r.category?.name, r.format, ...r.tags], query),
    )
  }

  return { items: filtered, grades, units }
}

export async function getAllModuleResources(module?: ResourceModuleKey): Promise<ModuleResource[]> {
  if (!supabase) {
    await demoDelay(140)
    const all = getMergedDemoResources()
    return module ? all.filter((r) => r.module === module) : all
  }

  let q = supabase
    .from('contents')
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .order('published_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200)

  q = module
    ? q.contains('tags', [`${MODULE_TAG_PREFIX}${module}`])
    : q.overlaps('tags', RESOURCE_MODULE_TAGS)

  const { data, error } = await q
  fail(error)
  return ((data ?? []) as unknown as Content[]).map((row) => contentRowToModuleResource(row, module))
}

export type CreateModuleResourceInput = {
  module: ResourceModuleKey
  title: string
  summary: string
  grade: string
  category_id: string | null
  unit: string
  format: DocumentFormat
  file_size: string
  page_count: number
  file_url: string | null
  preview_content?: string
  tags: string[]
}

export async function createModuleResource(
  input: CreateModuleResourceInput,
  author: AuthorSummary | null,
): Promise<ModuleResource> {
  const title = input.title.trim()
  if (title.length < 3) throw new Error('Doküman başlığı en az 3 karakter olmalıdır.')

  const cleanUnit = input.unit.trim() || 'Genel'
  const cleanSummary = (input.summary.trim() || 'Yönetim panelinden eklenen güncel eğitim materyali.').slice(0, 500)
  const previewText = input.preview_content?.trim()
  const previewSections: ResourcePreviewSection[] = previewText
    ? [
        {
          heading: 'Doküman Özeti ve İçerik Notları',
          content: previewText,
        },
      ]
    : [
        {
          heading: `${cleanUnit} — İçerik Özeti`,
          content: input.summary.trim() || 'Yönetim panelinden eklenen güncel eğitim dokümanı.',
        },
      ]

  if (!supabase) {
    await demoDelay(180)
    const category = input.category_id ? mockCategories.find((c) => c.id === input.category_id) ?? null : null
    const created: ModuleResource = {
      id: `res-custom-${crypto.randomUUID()}`,
      module: input.module,
      title,
      summary: cleanSummary,
      grade: input.grade.trim() || 'Genel',
      category_id: category?.id ?? null,
      category,
      unit: cleanUnit,
      format: input.format,
      file_size: input.file_size.trim() || '1.0 MB',
      page_count: Math.max(1, Math.round(input.page_count || 1)),
      download_count: 1,
      gradient: MODULE_GRADIENTS[input.module],
      file_url: input.file_url?.trim() || null,
      preview_sections: previewSections,
      tags: input.tags,
      author,
      published_at: new Date().toISOString(),
    }

    const existing = demoStore.get<ModuleResource[]>('custom_resources', [])
    demoStore.setStrict('custom_resources', [created, ...existing])
    return created
  }

  const authorId = await requireSupabaseUserId(author?.id)
  const payload: StoredResourcePayload = {
    __biders_resource: 1,
    module: input.module,
    unit: cleanUnit,
    format: input.format,
    file_size: input.file_size.trim() || '1.0 MB',
    page_count: Math.max(1, Math.round(input.page_count || 1)),
    preview_sections: previewSections,
  }
  const userTags = input.tags
    .map((t) => t.trim())
    .filter((t) => t && !t.startsWith(MODULE_TAG_PREFIX) && !t.startsWith(FORMAT_TAG_PREFIX))
  const dbTags = Array.from(
    new Set([`${MODULE_TAG_PREFIX}${input.module}`, `${FORMAT_TAG_PREFIX}${input.format}`, ...userTags]),
  )

  const { data, error } = await supabase
    .from('contents')
    .insert({
      author_id: authorId,
      category_id: toUuidOrNull(input.category_id),
      title: title.slice(0, 200),
      slug: makeSafeSlug(title, input.module),
      summary: cleanSummary,
      body: JSON.stringify(payload),
      type: 'document',
      status: 'published',
      grade: input.grade.trim() || 'Genel',
      file_url: input.file_url?.trim() || null,
      tags: dbTags,
    })
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .single()
  fail(error)
  return contentRowToModuleResource(data as unknown as Content, input.module)
}

export async function deleteModuleResource(resourceId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(140)
    const target = getMergedDemoResources().find((r) => r.id === resourceId)
    const deleted = demoStore.get<string[]>('deleted_resources', [])
    if (!deleted.includes(resourceId)) {
      demoStore.set('deleted_resources', [...deleted, resourceId])
    }
    if (target?.file_url) void deleteUploadedFile(target.file_url, { silent: true })
    return
  }

  const { data, error } = await supabase
    .from('contents')
    .delete()
    .eq('id', resourceId)
    .select('id, file_url, cover_url')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Doküman silinemedi veya bu işlem için yetkiniz yok.')
  }
  if (data.file_url) void deleteUploadedFile(String(data.file_url), { silent: true })
  if (data.cover_url) void deleteUploadedFile(String(data.cover_url), { silent: true })
}

export async function incrementResourceDownloads(resourceId: string): Promise<number | null> {
  if (!supabase || !isUuid(resourceId)) {
    return null
  }
  const { data, error } = await supabase.rpc('increment_resource_downloads', {
    resource_id: resourceId,
  })
  if (error) {
    if (import.meta.env.DEV) {
      console.error('[Bi Ders! İndirme Sayacı Hatası]', error)
    }
    return null
  }
  return typeof data === 'number' ? data : null
}

// ---------------------------------------------------------------
// Oyun & Etkinlikler (/etkinlikler) — Testlerden tamamen ayrı
// ---------------------------------------------------------------
export type ActivityFilterOptions = {
  kind?: ActivityKind
  grade?: string
  categorySlug?: string
  query?: string
}

export async function getInteractiveActivities({
  kind,
  grade,
  categorySlug,
  query,
}: ActivityFilterOptions = {}): Promise<{ items: InteractiveActivity[]; grades: string[] }> {
  let all: InteractiveActivity[]

  if (!supabase) {
    await demoDelay(180)
    all = getMergedDemoActivities()
  } else {
    const { data, error } = await supabase
      .from('contents')
      .select(`*, ${AUTHOR}, ${CATEGORY}`)
      .eq('status', 'published')
      .contains('tags', [ACTIVITY_MODULE_TAG])
      .order('created_at', { ascending: false })
      .limit(200)
    fail(error)
    all = ((data ?? []) as unknown as Content[]).map(contentRowToActivity)
  }

  const grades = Array.from(new Set(all.map((a) => a.grade)))

  let filtered = all
  if (kind) filtered = filtered.filter((a) => a.kind === kind)
  if (grade) filtered = filtered.filter((a) => a.grade === grade)
  if (categorySlug) filtered = filtered.filter((a) => a.category?.slug === categorySlug)
  if (query) {
    filtered = filtered.filter((a) =>
      matches([a.title, a.description, a.unit, a.grade, a.provider, a.category?.name, ...a.tags], query),
    )
  }

  return { items: filtered, grades }
}

export function recordActivityPlay(activityId: string, currentCount?: number): number {
  if (supabase) {
    if (isUuid(activityId)) {
      void supabase.rpc('increment_view', { p_table: 'contents', p_id: activityId })
    }
    return (currentCount ?? 0) + 1
  }
  const offsets = demoStore.get<Record<string, number>>('activity_plays', {})
  offsets[activityId] = (offsets[activityId] ?? 0) + 1
  demoStore.set('activity_plays', offsets)
  const custom = demoStore.get<InteractiveActivity[]>('custom_activities', [])
  const item = [...custom, ...mockActivities].find((a) => a.id === activityId)
  return (item?.play_count ?? 0) + offsets[activityId]!
}

export type CustomActivityInput = {
  title: string
  description: string
  kind: ActivityKind
  provider: ActivityProvider
  grade: string
  category_id: string | null
  unit: string
  embed_url: string
  duration_minutes?: number
  tags?: string[]
}

export async function createCustomActivity(
  input: CustomActivityInput,
  author: AuthorSummary | null,
): Promise<InteractiveActivity> {
  const title = input.title.trim()
  if (title.length < 3) throw new Error('Etkinlik başlığı en az 3 karakter olmalıdır.')

  const cleanDescription = (input.description.trim() || 'Harici güvenli iframe embed etkinliği.').slice(0, 500)
  const cleanUnit = input.unit.trim() || 'Genel'
  const durationMinutes = Math.max(1, Math.round(input.duration_minutes || 5))
  const gradient =
    input.kind === 'game'
      ? 'from-fuchsia-600 via-purple-600 to-indigo-600'
      : 'from-cyan-600 via-blue-600 to-indigo-600'
  const cleanTags = input.tags?.length
    ? input.tags.map((t) => t.trim()).filter((t) => t && !t.startsWith(MODULE_TAG_PREFIX))
    : [input.provider, input.kind === 'game' ? 'oyun' : 'etkinlik']

  if (!supabase) {
    await demoDelay(200)
    const category = input.category_id ? mockCategories.find((c) => c.id === input.category_id) ?? null : null
    const created: InteractiveActivity = {
      id: `act-custom-${crypto.randomUUID()}`,
      title,
      description: cleanDescription,
      kind: input.kind,
      provider: input.provider,
      grade: input.grade.trim() || 'Genel',
      category_id: category?.id ?? null,
      category,
      unit: cleanUnit,
      duration_minutes: durationMinutes,
      play_count: 1,
      gradient,
      embed_url: input.embed_url,
      tags: cleanTags,
      author,
      created_at: new Date().toISOString(),
    }
    const existing = demoStore.get<InteractiveActivity[]>('custom_activities', [])
    demoStore.setStrict('custom_activities', [created, ...existing])
    return created
  }

  const authorId = await requireSupabaseUserId(author?.id)
  const payload: StoredActivityPayload = {
    __biders_activity: 1,
    kind: input.kind,
    provider: input.provider,
    unit: cleanUnit,
    duration_minutes: durationMinutes,
    gradient,
  }
  const dbTags = Array.from(new Set([ACTIVITY_MODULE_TAG, ...cleanTags]))

  const { data, error } = await supabase
    .from('contents')
    .insert({
      author_id: authorId,
      category_id: toUuidOrNull(input.category_id),
      title: title.slice(0, 200),
      slug: makeSafeSlug(title, 'etkinlik'),
      summary: cleanDescription,
      body: JSON.stringify(payload),
      type: 'article',
      status: 'published',
      grade: input.grade.trim() || 'Genel',
      file_url: input.embed_url,
      tags: dbTags,
    })
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .single()
  fail(error)
  return contentRowToActivity(data as unknown as Content)
}

export async function deleteActivity(activityId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(140)
    const deleted = demoStore.get<string[]>('deleted_activities', [])
    if (!deleted.includes(activityId)) {
      demoStore.set('deleted_activities', [...deleted, activityId])
    }
    return
  }

  const { data, error } = await supabase
    .from('contents')
    .delete()
    .eq('id', activityId)
    .select('id')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Etkinlik silinemedi veya bu işlem için yetkiniz yok.')
  }
}

// ---------------------------------------------------------------
// Forum
// ---------------------------------------------------------------
export async function getForumTopics({ limit, query, categorySlug }: ListOptions = {}): Promise<ForumTopic[]> {
  const hasRawQuery = Boolean(query && query.trim())
  const cleanQuery = query ? sanitizeSearchTerm(query) : ''
  if (hasRawQuery && !cleanQuery) return []

  if (!supabase) {
    await demoDelay()
    let list = getMergedDemoTopics().sort(
      (a, b) => Number(b.is_pinned) - Number(a.is_pinned) || b.last_activity_at.localeCompare(a.last_activity_at),
    )
    if (categorySlug) list = list.filter((t) => t.category?.slug === categorySlug)
    if (cleanQuery) list = list.filter((t) => matches([t.title, t.body, ...t.tags], cleanQuery))
    return limit ? list.slice(0, limit) : list
  }
  let q = supabase
    .from('forum_topics')
    .select(`*, ${AUTHOR}, ${categorySlug ? 'category:categories!inner(*)' : CATEGORY}`)
    .order('is_pinned', { ascending: false })
    .order('last_activity_at', { ascending: false })
  if (categorySlug) q = q.eq('category.slug', categorySlug)
  if (cleanQuery) q = q.ilike('title', `%${cleanQuery}%`)
  if (limit) q = q.limit(limit)
  const { data, error } = await q
  fail(error)
  // Yönetici RLS ile silinme bekleyen içeriği de görebilir; forum listesinde her zaman gizle.
  return ((data ?? []) as unknown as ForumTopic[])
    .filter((t) => !isPendingDeletion(t))
    .map((t) => ({
      ...t,
      like_count: Math.max(0, Number(t.like_count ?? 0)),
    }))
}

export async function getForumTopic(id: string): Promise<{ topic: ForumTopic; replies: ForumReply[] } | null> {
  if (!supabase) {
    await demoDelay()
    const topic = getMergedDemoTopics().find((t) => t.id === id)
    if (!topic) return null
    const replies = getMergedDemoReplies().filter((r) => r.topic_id === id)
    return { topic, replies }
  }
  const [{ data: topic, error: e1 }, { data: replies, error: e2 }] = await Promise.all([
    supabase.from('forum_topics').select(`*, ${AUTHOR}, ${CATEGORY}`).eq('id', id).maybeSingle(),
    supabase.from('forum_replies').select(`*, ${AUTHOR}`).eq('topic_id', id).order('created_at'),
  ])
  fail(e1)
  fail(e2)
  if (!topic) return null
  void supabase.rpc('increment_view', { p_table: 'forum_topics', p_id: id })
  const topicRow = topic as unknown as ForumTopic
  return {
    topic: {
      ...topicRow,
      like_count: Math.max(0, Number(topicRow.like_count ?? 0)),
    },
    replies: ((replies ?? []) as unknown as ForumReply[])
      .filter((r) => !isPendingDeletion(r))
      .map((r) => ({
        ...r,
        like_count: Math.max(0, Number(r.like_count ?? 0)),
      })),
  }
}

export type CreateForumTopicInput = {
  title: string
  body: string
  category_id: string | null
  tags: string[]
}

export async function createForumTopic(input: CreateForumTopicInput, author: AuthorSummary): Promise<ForumTopic> {
  const title = input.title.trim()
  const body = input.body.trim()
  if (title.length < 5) throw new Error('Konu başlığı en az 5 karakter olmalıdır.')
  if (body.length < 10) throw new Error('Konu açıklaması en az 10 karakter olmalıdır.')

  if (!supabase) {
    await demoDelay(250)
    assertDemoNotBanned(author.id)
    const now = new Date().toISOString()
    const category = input.category_id ? mockCategories.find((c) => c.id === input.category_id) ?? null : null
    const topic: ForumTopic = {
      id: `ft-${crypto.randomUUID()}`,
      author_id: author.id,
      category_id: category?.id ?? null,
      title,
      body,
      tags: input.tags,
      is_pinned: false,
      is_locked: false,
      is_solved: false,
      reply_count: 0,
      view_count: 1,
      like_count: 0,
      last_activity_at: now,
      created_at: now,
      author,
      category,
    }
    const existing = demoStore.get<ForumTopic[]>('forum_topics_added', [])
    demoStore.set('forum_topics_added', [topic, ...existing])
    return topic
  }

  const { data, error } = await supabase
    .from('forum_topics')
    .insert({
      author_id: author.id,
      category_id: input.category_id,
      title,
      body,
      tags: input.tags,
    })
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .single()
  fail(error)
  const createdTopic = data as unknown as ForumTopic
  return { ...createdTopic, like_count: Math.max(0, Number(createdTopic.like_count ?? 0)) }
}

export async function createForumReply(topicId: string, body: string, author: AuthorSummary): Promise<ForumReply> {
  const clean = body.trim()
  if (clean.length < 2) throw new Error('Yorum en az 2 karakter olmalıdır.')

  if (!supabase) {
    await demoDelay(220)
    assertDemoNotBanned(author.id)
    const now = new Date().toISOString()
    const reply: ForumReply = {
      id: `fr-${crypto.randomUUID()}`,
      topic_id: topicId,
      author_id: author.id,
      body: clean,
      is_accepted: false,
      like_count: 0,
      created_at: now,
      author,
    }
    const added = demoStore.get<ForumReply[]>('forum_replies_added', [])
    demoStore.set('forum_replies_added', [...added, reply])
    const patches = demoStore.get<Record<string, TopicPatch>>('forum_topics_patches', {})
    patches[topicId] = { ...patches[topicId], last_activity_at: now }
    demoStore.set('forum_topics_patches', patches)

    const targetTopic = getMergedDemoTopics().find((t) => t.id === topicId)
    if (targetTopic && targetTopic.author_id !== author.id) {
      pushDemoNotification({
        user_id: targetTopic.author_id,
        actor_id: author.id,
        type: 'forum_reply',
        title: `${author.full_name?.trim() || 'Bir üye'} konuna yanıt yazdı`,
        body: `${targetTopic.title} — ${clean}`.slice(0, 240),
        link: `/forum/${topicId}#yorum-${reply.id}`,
        actor: author,
      })
    }
    return reply
  }

  const { data, error } = await supabase
    .from('forum_replies')
    .insert({ topic_id: topicId, author_id: author.id, body: clean })
    .select(`*, ${AUTHOR}`)
    .single()
  fail(error)
  const createdReply = data as unknown as ForumReply
  return { ...createdReply, like_count: Math.max(0, Number(createdReply.like_count ?? 0)) }
}

export async function updateForumTopic(
  topicId: string,
  patch: Partial<Pick<ForumTopic, 'is_pinned' | 'is_locked' | 'is_solved'>>,
): Promise<void> {
  if (!supabase) {
    await demoDelay(150)
    const patches = demoStore.get<Record<string, TopicPatch>>('forum_topics_patches', {})
    patches[topicId] = { ...patches[topicId], ...patch }
    demoStore.set('forum_topics_patches', patches)
    return
  }
  const { error } = await supabase.from('forum_topics').update(patch).eq('id', topicId)
  fail(error)
}

export async function deleteForumTopic(topicId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(200)
    const deleted = demoStore.get<string[]>('forum_topics_deleted', [])
    if (!deleted.includes(topicId)) {
      demoStore.set('forum_topics_deleted', [...deleted, topicId])
    }
    return
  }
  const { data, error } = await supabase
    .from('forum_topics')
    .delete()
    .eq('id', topicId)
    .select('id')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Konu silinemedi veya bu işlem için yetkiniz yok.')
  }
}

export async function toggleReplyAccepted(topicId: string, replyId: string, nextValue: boolean): Promise<void> {
  if (!supabase) {
    await demoDelay(150)
    const acceptedMap = demoStore.get<Record<string, boolean>>('forum_replies_accepted', {})
    acceptedMap[replyId] = nextValue
    demoStore.set('forum_replies_accepted', acceptedMap)
    const topicReplies = getMergedDemoReplies().filter((r) => r.topic_id === topicId)
    const anyAccepted = topicReplies.some((r) => (r.id === replyId ? nextValue : r.is_accepted))
    const patches = demoStore.get<Record<string, TopicPatch>>('forum_topics_patches', {})
    patches[topicId] = { ...patches[topicId], is_solved: anyAccepted }
    demoStore.set('forum_topics_patches', patches)
    return
  }
  const { error } = await supabase.from('forum_replies').update({ is_accepted: nextValue }).eq('id', replyId)
  fail(error)
}

export async function deleteForumReply(replyId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(150)
    const deleted = demoStore.get<string[]>('forum_replies_deleted', [])
    if (!deleted.includes(replyId)) {
      demoStore.set('forum_replies_deleted', [...deleted, replyId])
    }
    return
  }
  const { data, error } = await supabase
    .from('forum_replies')
    .delete()
    .eq('id', replyId)
    .select('id')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Yorum silinemedi veya bu işlem için yetkiniz yok.')
  }
}

// ---------------------------------------------------------------
// Öğretmen moderasyonu: onaylı gizli silme (yönetici onayı bekler)
// ---------------------------------------------------------------

/**
 * Öğretmen silme talebi: içerik kalıcı silinmez; `deletion_requested_at` + `is_hidden = true`
 * olarak işaretlenir ve yönetici dışında herkes için forumdan anında gizlenir.
 */
export async function requestForumDeletion(type: ForumItemType, itemId: string, requestedBy: string): Promise<void> {
  if (!supabase) {
    await demoDelay(150)
    const map = getDemoPending(type)
    if (!map[itemId]) {
      map[itemId] = { at: new Date().toISOString(), by: requestedBy }
      setDemoPending(type, map)
    }
    return
  }
  const { error } = await supabase.rpc('request_forum_deletion', { p_item_type: type, p_item_id: itemId })
  fail(error)
}

/** Yönetici: silinme talebi bekleyen konu ve yorumları listeler (en yeni talep üstte). */
export async function getPendingForumDeletions(): Promise<PendingForumItem[]> {
  if (!supabase) {
    await demoDelay()
    const topicPending = getDemoPending('topic')
    const replyPending = getDemoPending('reply')
    const allTopics = getMergedDemoTopics(true)
    const profileOf = (id: string): AuthorSummary | null => {
      const p = mockProfiles.find((x) => x.id === id)
      return p ? { id: p.id, full_name: p.full_name, avatar_url: p.avatar_url, role: p.role } : null
    }
    const topics: PendingForumItem[] = allTopics
      .filter((t) => topicPending[t.id])
      .map((t) => ({
        type: 'topic',
        id: t.id,
        topic_id: t.id,
        title: t.title,
        body: t.body,
        author: t.author ?? null,
        deletion_requested_at: topicPending[t.id]!.at,
        requested_by: profileOf(topicPending[t.id]!.by),
      }))
    const replies: PendingForumItem[] = getMergedDemoReplies(true)
      .filter((r) => replyPending[r.id])
      .map((r) => ({
        type: 'reply',
        id: r.id,
        topic_id: r.topic_id,
        title: allTopics.find((t) => t.id === r.topic_id)?.title ?? 'Silinmiş konu',
        body: r.body,
        author: r.author ?? null,
        deletion_requested_at: replyPending[r.id]!.at,
        requested_by: profileOf(replyPending[r.id]!.by),
      }))
    return [...topics, ...replies].sort((a, b) => b.deletion_requested_at.localeCompare(a.deletion_requested_at))
  }

  const [{ data: topics, error: e1 }, { data: replies, error: e2 }] = await Promise.all([
    supabase
      .from('forum_topics')
      .select(`id, title, body, deletion_requested_at, deletion_requested_by, ${AUTHOR}`)
      .not('deletion_requested_at', 'is', null)
      .order('deletion_requested_at', { ascending: false })
      .limit(100),
    supabase
      .from('forum_replies')
      .select(`id, topic_id, body, deletion_requested_at, deletion_requested_by, ${AUTHOR}, topic:forum_topics(id, title)`)
      .not('deletion_requested_at', 'is', null)
      .order('deletion_requested_at', { ascending: false })
      .limit(100),
  ])
  fail(e1)
  fail(e2)

  type TopicRow = {
    id: string
    title: string
    body: string
    deletion_requested_at: string
    deletion_requested_by: string | null
    author: AuthorSummary | null
  }
  type ReplyRow = Omit<TopicRow, 'title'> & { topic_id: string; topic: { id: string; title: string } | null }
  const topicRows = (topics ?? []) as unknown as TopicRow[]
  const replyRows = (replies ?? []) as unknown as ReplyRow[]

  const requesterIds = [
    ...new Set([...topicRows, ...replyRows].map((r) => r.deletion_requested_by).filter((id): id is string => Boolean(id))),
  ]
  const requesters = new Map<string, AuthorSummary>()
  if (requesterIds.length) {
    const { data: profs } = await supabase.from('profiles').select('id, full_name, avatar_url, role').in('id', requesterIds)
    ;((profs ?? []) as AuthorSummary[]).forEach((p) => requesters.set(p.id, p))
  }
  const requesterOf = (id: string | null) => (id ? (requesters.get(id) ?? null) : null)

  return [
    ...topicRows.map<PendingForumItem>((t) => ({
      type: 'topic',
      id: t.id,
      topic_id: t.id,
      title: t.title,
      body: t.body,
      author: t.author,
      deletion_requested_at: t.deletion_requested_at,
      requested_by: requesterOf(t.deletion_requested_by),
    })),
    ...replyRows.map<PendingForumItem>((r) => ({
      type: 'reply',
      id: r.id,
      topic_id: r.topic_id,
      title: r.topic?.title ?? 'Konu bulunamadı',
      body: r.body,
      author: r.author,
      deletion_requested_at: r.deletion_requested_at,
      requested_by: requesterOf(r.deletion_requested_by),
    })),
  ].sort((a, b) => b.deletion_requested_at.localeCompare(a.deletion_requested_at))
}

/** Yönetici: silinme talebini iptal eder, içerik forumda tekrar görünür olur. */
export async function restoreForumItem(type: ForumItemType, itemId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(150)
    const map = getDemoPending(type)
    delete map[itemId]
    setDemoPending(type, map)
    return
  }
  const { error } = await supabase.rpc('restore_forum_item', { p_item_type: type, p_item_id: itemId })
  fail(error)
}

/** Yönetici: silinme bekleyen içeriği veritabanından kalıcı olarak siler. */
export async function purgeForumItem(type: ForumItemType, itemId: string): Promise<void> {
  if (!supabase) {
    const map = getDemoPending(type)
    delete map[itemId]
    setDemoPending(type, map)
  }
  if (type === 'topic') await deleteForumTopic(itemId)
  else await deleteForumReply(itemId)
}

async function getForumReplyById(replyId: string): Promise<ForumReply | null> {
  if (!supabase) return null
  const { data, error } = await supabase
    .from('forum_replies')
    .select(`*, ${AUTHOR}`)
    .eq('id', replyId)
    .maybeSingle()
  if (error || !data) return null
  const replyRow = data as unknown as ForumReply
  return {
    ...replyRow,
    like_count: Math.max(0, Number(replyRow.like_count ?? 0)),
  }
}

export type ForumRepliesRealtimeHandlers = {
  onInsert: (reply: ForumReply) => void
  onDelete: (replyId: string) => void
}

/**
 * Bir forum konusunun cevaplarını (public.forum_replies) Supabase Realtime ile canlı dinler.
 * - INSERT olayları sunucu tarafında `topic_id=eq.<topicId>` ile filtrelenir ve yazar profiliyle hidratlanır.
 * - DELETE olayları Supabase Realtime sınırlaması gereği filtresiz dinlenir; istemci yalnızca mevcut
 *   konudaki listede bulunan `old.id` kayıtlarını kaldırır.
 * - Demo Modu'nda (`supabase === null`) güvenli no-op temizleme fonksiyonu döner.
 */
export function subscribeForumReplies(
  topicId: string,
  handlers: ForumRepliesRealtimeHandlers,
): () => void {
  const client = supabase
  if (!client || !topicId) return () => undefined

  let active = true

  const channel = client
    .channel(`forum-replies:${topicId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'forum_replies',
        filter: `topic_id=eq.${topicId}`,
      },
      (payload) => {
        const insertedId = typeof payload.new?.id === 'string' ? payload.new.id : null
        if (!insertedId) return
        void getForumReplyById(insertedId).then((reply) => {
          if (active && reply) handlers.onInsert(reply)
        })
      },
    )
    .on(
      'postgres_changes',
      {
        event: 'DELETE',
        schema: 'public',
        table: 'forum_replies',
      },
      (payload) => {
        const deletedId = typeof payload.old?.id === 'string' ? payload.old.id : null
        if (active && deletedId) handlers.onDelete(deletedId)
      },
    )
    .subscribe()

  return () => {
    active = false
    void client.removeChannel(channel)
  }
}

export async function getUserForumLikes(
  userId: string | null | undefined,
  targets?: { topicIds?: string[]; replyIds?: string[] },
): Promise<Set<string>> {
  const liked = new Set<string>()
  if (!userId) return liked

  if (!supabase) {
    const map = getLikesMap()
    if (targets) {
      for (const id of targets.topicIds ?? []) {
        if ((map[`topic:${id}`] ?? []).includes(userId)) liked.add(`topic:${id}`)
      }
      for (const id of targets.replyIds ?? []) {
        if ((map[`reply:${id}`] ?? []).includes(userId)) liked.add(`reply:${id}`)
      }
      return liked
    }
    for (const [key, users] of Object.entries(map)) {
      if (users.includes(userId)) liked.add(key)
    }
    return liked
  }

  const uid = await resolveSupabaseUserId()
  if (!uid) return liked

  type LikeRow = { target_type: ForumItemType; target_id: string }

  if (targets) {
    const topicIds = Array.from(new Set((targets.topicIds ?? []).filter(isUuid)))
    const replyIds = Array.from(new Set((targets.replyIds ?? []).filter(isUuid)))
    if (!topicIds.length && !replyIds.length) return liked

    const [tRes, rRes] = await Promise.all([
      topicIds.length
        ? supabase
            .from('forum_likes')
            .select('target_type, target_id')
            .eq('user_id', uid)
            .eq('target_type', 'topic')
            .in('target_id', topicIds)
        : Promise.resolve({ data: [] as LikeRow[], error: null }),
      replyIds.length
        ? supabase
            .from('forum_likes')
            .select('target_type, target_id')
            .eq('user_id', uid)
            .eq('target_type', 'reply')
            .in('target_id', replyIds)
        : Promise.resolve({ data: [] as LikeRow[], error: null }),
    ])
    fail(tRes.error)
    fail(rRes.error)
    for (const row of [...((tRes.data ?? []) as LikeRow[]), ...((rRes.data ?? []) as LikeRow[])]) {
      liked.add(`${row.target_type}:${row.target_id}`)
    }
    return liked
  }

  const { data, error } = await supabase
    .from('forum_likes')
    .select('target_type, target_id')
    .eq('user_id', uid)
  fail(error)
  for (const row of (data ?? []) as LikeRow[]) {
    liked.add(`${row.target_type}:${row.target_id}`)
  }
  return liked
}

export async function toggleForumLike(
  userId: string,
  targetType: ForumItemType,
  targetId: string,
  demoBaseCount = 0,
): Promise<{ liked: boolean; count: number }> {
  if (!supabase) {
    await demoDelay(100)
    assertDemoNotBanned(userId)
    const key = `${targetType}:${targetId}`
    const map = getLikesMap()
    const current = map[key] ?? []
    const exists = current.includes(userId)
    const next = exists ? current.filter((u) => u !== userId) : [...current, userId]
    map[key] = next
    demoStore.set('forum_likes', map)

    if (!exists) {
      const actorProf = mockProfiles.find((p) => p.id === userId)
      const actorSummary: AuthorSummary | null = actorProf
        ? { id: actorProf.id, full_name: actorProf.full_name, avatar_url: actorProf.avatar_url, role: actorProf.role }
        : null
      const actorName = actorProf?.full_name?.trim() || 'Bir üye'
      if (targetType === 'reply') {
        const targetReply = getMergedDemoReplies().find((r) => r.id === targetId)
        if (targetReply && targetReply.author_id !== userId) {
          pushDemoNotification({
            user_id: targetReply.author_id,
            actor_id: userId,
            type: 'comment_like',
            title: `${actorName} yorumunu beğendi`,
            body: targetReply.body.slice(0, 240),
            link: `/forum/${targetReply.topic_id}#yorum-${targetReply.id}`,
            actor: actorSummary,
          })
        }
      } else {
        const targetTopic = getMergedDemoTopics().find((t) => t.id === targetId)
        if (targetTopic && targetTopic.author_id !== userId) {
          pushDemoNotification({
            user_id: targetTopic.author_id,
            actor_id: userId,
            type: 'comment_like',
            title: `${actorName} gönderini beğendi`,
            body: targetTopic.title.slice(0, 240),
            link: `/forum/${targetTopic.id}`,
            actor: actorSummary,
          })
        }
      }
    }
    return { liked: !exists, count: demoBaseCount + next.length }
  }

  await resolveSupabaseUserId({ required: true })
  if (!isUuid(targetId)) {
    throw new Error('Geçersiz içerik kimliği.')
  }
  const { data, error } = await supabase.rpc('toggle_forum_like', {
    p_target_type: targetType,
    p_target_id: targetId,
  })
  fail(error)

  const payload = data as { liked?: boolean; like_count?: number } | null
  return {
    liked: Boolean(payload?.liked),
    count: Math.max(0, Number(payload?.like_count ?? 0)),
  }
}

// ---------------------------------------------------------------
// Testler & Etkileşimli Test Motoru
// ---------------------------------------------------------------
export async function getQuizzes({ limit, query, categorySlug }: ListOptions = {}): Promise<Quiz[]> {
  const hasRawQuery = Boolean(query && query.trim())
  const cleanQuery = query ? sanitizeSearchTerm(query) : ''
  if (hasRawQuery && !cleanQuery) return []

  if (!supabase) {
    await demoDelay()
    let list = getMergedDemoQuizzes()
    if (categorySlug) list = list.filter((q) => q.category?.slug === categorySlug)
    if (cleanQuery) list = list.filter((q) => matches([q.title, q.description, q.grade, q.category?.name], cleanQuery))
    return limit ? list.slice(0, limit) : list
  }
  let q = supabase
    .from('quizzes')
    .select(`*, ${AUTHOR}, ${categorySlug ? 'category:categories!inner(*)' : CATEGORY}, quiz_questions(count)`)
    .eq('is_published', true)
    .order('created_at', { ascending: false })
  if (categorySlug) q = q.eq('category.slug', categorySlug)
  if (cleanQuery) q = q.ilike('title', `%${cleanQuery}%`)
  if (limit) q = q.limit(limit)
  const { data, error } = await q
  fail(error)
  return ((data ?? []) as unknown as Array<Quiz & { quiz_questions?: Array<{ count: number }> }>).map((row) => ({
    ...row,
    question_count: row.quiz_questions?.[0]?.count ?? 0,
  }))
}

export async function getQuizWithQuestions(idOrSlug: string): Promise<{ quiz: Quiz; questions: QuizQuestion[] } | null> {
  if (!supabase) {
    await demoDelay(200)
    const quiz = getMergedDemoQuizzes().find((q) => q.id === idOrSlug || q.slug === idOrSlug)
    if (!quiz) return null
    const questions = getMergedDemoQuizQuestions(quiz.id)
    return {
      quiz: { ...quiz, question_count: questions.length },
      questions,
    }
  }

  const byId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug)
  const { data: quiz, error: e1 } = await supabase
    .from('quizzes')
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .eq(byId ? 'id' : 'slug', idOrSlug)
    .maybeSingle()
  fail(e1)
  if (!quiz) return null

  const { data: questions, error: e2 } = await supabase
    .from('quiz_questions')
    .select('id, quiz_id, question, image_url, options, sort_order')
    .eq('quiz_id', quiz.id)
    .order('sort_order')
  fail(e2)

  const normalizedQuestions: QuizQuestion[] = ((questions ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.id),
    quiz_id: String(row.quiz_id),
    question: String(row.question),
    image_url: (row.image_url as string | null) ?? null,
    options: Array.isArray(row.options) ? row.options.map(String) : [],
    sort_order: Number(row.sort_order ?? 0),
  }))

  return {
    quiz: { ...(quiz as unknown as Quiz), question_count: normalizedQuestions.length },
    questions: normalizedQuestions,
  }
}

export type CreateQuizQuestionInput = {
  question: string
  options: string[]
  correct_option: number
  explanation?: string
}

export type CreateQuizInput = {
  title: string
  description: string
  category_id: string | null
  grade: string
  difficulty: Difficulty
  time_limit_minutes: number
  questions: CreateQuizQuestionInput[]
}

export async function createQuiz(input: CreateQuizInput, author: AuthorSummary): Promise<Quiz> {
  const title = input.title.trim()
  if (title.length < 3) throw new Error('Test başlığı en az 3 karakter olmalıdır.')
  if (!input.questions.length) throw new Error('En az 1 çoktan seçmeli soru eklemelisiniz.')

  const cleanedQuestions = input.questions.map((q, idx) => {
    const text = q.question.trim()
    const opts = q.options.map((o) => o.trim()).filter(Boolean)
    if (text.length < 3) throw new Error(`${idx + 1}. soru metni en az 3 karakter olmalıdır.`)
    if (opts.length < 2) throw new Error(`${idx + 1}. soru için en az 2 cevap şıkkı girmelisiniz.`)
    if (q.correct_option < 0 || q.correct_option >= opts.length) {
      throw new Error(`${idx + 1}. soru için geçerli bir doğru cevap seçmelisiniz.`)
    }
    return {
      question: text,
      options: opts,
      correct_option: q.correct_option,
      explanation: q.explanation?.trim() || null,
      sort_order: idx + 1,
    }
  })

  const baseSlug = slugify(title) || `test-${Date.now()}`

  if (!supabase) {
    await demoDelay(220)
    const existingAll = getMergedDemoQuizzes()
    let slug = baseSlug
    let suffix = 2
    while (existingAll.some((q) => q.slug === slug)) {
      slug = `${baseSlug}-${suffix++}`
    }
    const quizId = `qz-custom-${crypto.randomUUID()}`
    const category = input.category_id ? mockCategories.find((c) => c.id === input.category_id) ?? null : null
    const created: Quiz = {
      id: quizId,
      author_id: author.id,
      category_id: category?.id ?? null,
      title,
      slug,
      description: input.description.trim() || `${cleanedQuestions.length} soruluk çoktan seçmeli online test.`,
      grade: input.grade.trim() || 'Genel',
      difficulty: input.difficulty,
      time_limit_minutes: Math.max(1, Math.min(300, Math.round(input.time_limit_minutes || 10))),
      is_published: true,
      created_at: new Date().toISOString(),
      question_count: cleanedQuestions.length,
      author,
      category,
    }

    const questionRows: QuizQuestion[] = cleanedQuestions.map((q, idx) => ({
      id: `${quizId}-q${idx + 1}`,
      quiz_id: quizId,
      question: q.question,
      image_url: null,
      options: q.options,
      sort_order: q.sort_order,
      correct_option: q.correct_option,
      explanation: q.explanation,
    }))

    const existingQuizzes = demoStore.get<Quiz[]>('custom_quizzes', [])
    const existingMap = demoStore.get<Record<string, QuizQuestion[]>>('custom_quiz_questions', {})
    demoStore.setStrict('custom_quizzes', [created, ...existingQuizzes])
    demoStore.setStrict('custom_quiz_questions', { ...existingMap, [quizId]: questionRows })
    return created
  }

  const authorId = await requireSupabaseUserId(author.id)
  const { data: quizData, error: qErr } = await supabase
    .from('quizzes')
    .insert({
      author_id: authorId,
      category_id: toUuidOrNull(input.category_id),
      title: title.slice(0, 200),
      slug: makeSafeSlug(title, 'test'),
      description: input.description.trim().slice(0, 1000) || null,
      grade: input.grade.trim() || null,
      difficulty: input.difficulty,
      time_limit_minutes: Math.max(1, Math.min(300, Math.round(input.time_limit_minutes || 10))),
      is_published: true,
    })
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .single()
  fail(qErr)

  const quizRow = quizData as unknown as Quiz
  for (const item of cleanedQuestions) {
    const { data: qRow, error: insQErr } = await supabase
      .from('quiz_questions')
      .insert({
        quiz_id: quizRow.id,
        question: item.question,
        options: item.options,
        sort_order: item.sort_order,
      })
      .select('id')
      .single()
    fail(insQErr)
    const { error: keyErr } = await supabase.from('quiz_answer_keys').insert({
      question_id: qRow!.id,
      correct_option: item.correct_option,
      explanation: item.explanation,
    })
    fail(keyErr)
  }

  return { ...quizRow, question_count: cleanedQuestions.length }
}

export async function deleteQuiz(quizId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(140)
    const deleted = demoStore.get<string[]>('deleted_quizzes', [])
    if (!deleted.includes(quizId)) {
      demoStore.set('deleted_quizzes', [...deleted, quizId])
    }
    return
  }
  const { data, error } = await supabase
    .from('quizzes')
    .delete()
    .eq('id', quizId)
    .select('id')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Test silinemedi veya bu işlem için yetkiniz yok.')
  }
}

export async function submitQuiz(
  quiz: Quiz,
  questions: QuizQuestion[],
  answers: Record<string, number>,
  durationSeconds: number,
  userId?: string | null,
): Promise<QuizSubmissionResult> {
  if (!supabase) {
    await demoDelay(250)
    let score = 0
    const details: QuizSubmissionDetail[] = questions.map((q) => {
      const selected = answers[q.id] !== undefined ? answers[q.id]! : null
      const correct = q.correct_option ?? 0
      const isCorrect = selected !== null && selected === correct
      if (isCorrect) score += 1
      return {
        question_id: q.id,
        selected,
        correct_option: correct,
        is_correct: isCorrect,
        explanation: q.explanation ?? null,
      }
    })

    const resultId = `qr-${crypto.randomUUID()}`
    let saved = false
    let demoStreak: DemoStreakRecord | undefined
    if (userId) {
      const record: QuizResult = {
        id: resultId,
        quiz_id: quiz.id,
        user_id: userId,
        score,
        total: questions.length,
        duration_seconds: durationSeconds,
        created_at: new Date().toISOString(),
        quiz: { id: quiz.id, title: quiz.title, slug: quiz.slug },
      }
      const existing = demoStore.get<QuizResult[]>('quiz_results', [])
      demoStore.set('quiz_results', [record, ...existing])
      demoStreak = recordDemoStreakActivity(userId)
      saved = true
    }

    return {
      result_id: resultId,
      score,
      total: questions.length,
      duration_seconds: durationSeconds,
      details,
      saved,
      ...(demoStreak
        ? {
            current_streak: demoStreak.current_streak,
            longest_streak: demoStreak.longest_streak,
            last_streak_date: demoStreak.last_streak_date,
          }
        : {}),
    }
  }

  if (!userId) {
    throw new Error('Test sonucunu kaydetmek ve puanlamak için giriş yapmalısınız.')
  }

  const { data, error } = await supabase.rpc('submit_quiz', {
    p_quiz_id: quiz.id,
    p_answers: answers,
    p_duration_seconds: durationSeconds,
  })
  fail(error)

  const payload = data as {
    result_id: string
    score: number
    total: number
    details: QuizSubmissionDetail[]
    current_streak?: number
    longest_streak?: number
    last_streak_date?: string | null
  }
  return {
    result_id: payload.result_id,
    score: payload.score,
    total: payload.total,
    duration_seconds: durationSeconds,
    details: payload.details ?? [],
    saved: true,
    ...(typeof payload.current_streak === 'number'
      ? { current_streak: Math.max(0, Math.floor(payload.current_streak)) }
      : {}),
    ...(typeof payload.longest_streak === 'number'
      ? { longest_streak: Math.max(0, Math.floor(payload.longest_streak)) }
      : {}),
    ...(payload.last_streak_date !== undefined ? { last_streak_date: payload.last_streak_date } : {}),
  }
}

// ---------------------------------------------------------------
// Kitaplar (Mağaza, Detay & Yönetim)
// ---------------------------------------------------------------
function normalizeBookRow(row: Partial<Book> & { id: string; title: string }): Book {
  return {
    ...row,
    slug: row.slug || slugify(row.title) || row.id,
    added_by: row.added_by ?? null,
    category_id: row.category_id ?? null,
    author: row.author ?? null,
    publisher: row.publisher ?? null,
    isbn: row.isbn ?? null,
    description: row.description ?? null,
    grade: row.grade ?? null,
    cover_url: row.cover_url ?? null,
    file_url: row.file_url ?? null,
    external_url: row.external_url ?? null,
    page_count: row.page_count ?? null,
    published_year: row.published_year ?? null,
    is_published: row.is_published ?? true,
    created_at: row.created_at ?? new Date().toISOString(),
    payment_provider: row.payment_provider ?? (row.external_url ? detectPaymentProvider(row.external_url).key : null),
  } as Book
}

export async function getBooks({ limit, query, categorySlug }: ListOptions = {}): Promise<Book[]> {
  const hasRawQuery = Boolean(query && query.trim())
  const cleanQuery = query ? sanitizeSearchTerm(query) : ''
  if (hasRawQuery && !cleanQuery) return []

  if (!supabase) {
    await demoDelay()
    let list = getMergedDemoBooks().filter((b) => b.is_published)
    if (categorySlug) list = list.filter((b) => b.category?.slug === categorySlug)
    if (cleanQuery) {
      list = list.filter((b) =>
        matches([b.title, b.author, b.description, b.publisher, b.grade, b.category?.name], cleanQuery),
      )
    }
    return limit ? list.slice(0, limit) : list
  }
  let q = supabase
    .from('books')
    .select(`*, ${categorySlug ? 'category:categories!inner(*)' : CATEGORY}`)
    .eq('is_published', true)
    .order('created_at', { ascending: false })
  if (categorySlug) q = q.eq('category.slug', categorySlug)
  if (cleanQuery) q = q.or(`title.ilike.%${cleanQuery}%,author.ilike.%${cleanQuery}%`)
  if (limit) q = q.limit(limit)
  const { data, error } = await q
  fail(error)
  return ((data ?? []) as unknown as Array<Partial<Book> & { id: string; title: string }>).map(normalizeBookRow)
}

export async function getBookBySlug(slugOrId: string): Promise<Book | null> {
  if (!supabase) {
    await demoDelay(160)
    return getMergedDemoBooks().find((b) => b.slug === slugOrId || b.id === slugOrId) ?? null
  }
  const all = await getBooks()
  return all.find((b) => b.slug === slugOrId || b.id === slugOrId) ?? null
}

export type BookInput = {
  title: string
  category_id: string | null
  author: string
  author_title?: string
  author_bio?: string
  publisher: string
  isbn?: string
  description: string
  grade: string
  price: number | null
  cover_url: string | null
  file_url: string | null
  external_url: string | null
  page_count: number | null
  published_year: number | null
  highlights?: string[]
  sample_pages?: BookSamplePage[]
}

export async function createBook(input: BookInput, addedBy: string | null): Promise<Book> {
  const title = input.title.trim()
  if (title.length < 2) throw new Error('Kitap başlığı en az 2 karakter olmalıdır.')

  const baseSlug = slugify(title) || `kitap-${Date.now()}`
  const extUrl = input.external_url?.trim() || null
  const provider = extUrl ? detectPaymentProvider(extUrl).key : null

  if (!supabase) {
    await demoDelay(200)
    const existingAll = getMergedDemoBooks()
    let slug = baseSlug
    let suffix = 2
    while (existingAll.some((b) => b.slug === slug)) {
      slug = `${baseSlug}-${suffix++}`
    }
    const category = input.category_id ? mockCategories.find((c) => c.id === input.category_id) ?? null : null
    const cleanHighlights = (input.highlights ?? []).map((h) => h.trim()).filter(Boolean)
    const created: Book = {
      id: `bk-custom-${crypto.randomUUID()}`,
      slug,
      added_by: addedBy,
      category_id: category?.id ?? null,
      title,
      author: input.author.trim() || null,
      author_title: input.author_title?.trim() || null,
      author_bio: input.author_bio?.trim() || null,
      publisher: input.publisher.trim() || 'Bi Ders! Yayınları',
      isbn: input.isbn?.trim() || null,
      description: input.description.trim() || null,
      grade: input.grade.trim() || null,
      price: input.price != null && input.price > 0 ? input.price : 0,
      cover_url: input.cover_url?.trim() || null,
      file_url: input.file_url?.trim() || null,
      external_url: extUrl,
      payment_provider: provider,
      page_count: input.page_count && input.page_count > 0 ? Math.round(input.page_count) : null,
      published_year: input.published_year && input.published_year >= 1800 ? Math.round(input.published_year) : new Date().getFullYear(),
      highlights: cleanHighlights.length ? cleanHighlights : undefined,
      sample_pages: input.sample_pages?.length ? input.sample_pages : undefined,
      is_published: true,
      created_at: new Date().toISOString(),
      category,
    }
    const added = demoStore.get<Book[]>('books_added', [])
    demoStore.setStrict('books_added', [created, ...added])
    return created
  }

  const ownerId = await requireSupabaseUserId(addedBy)
  const { data, error } = await supabase
    .from('books')
    .insert({
      added_by: ownerId,
      category_id: toUuidOrNull(input.category_id),
      title: title.slice(0, 200),
      author: input.author.trim().slice(0, 200) || null,
      publisher: input.publisher.trim().slice(0, 200) || null,
      isbn: input.isbn?.trim() || null,
      description: input.description.trim().slice(0, 3000) || null,
      grade: input.grade.trim() || null,
      cover_url: input.cover_url?.trim() || null,
      file_url: input.file_url?.trim() || null,
      external_url: extUrl,
      page_count: input.page_count && input.page_count > 0 ? Math.round(input.page_count) : null,
      published_year: input.published_year && input.published_year >= 1800 ? Math.round(input.published_year) : null,
      is_published: true,
    })
    .select(`*, ${CATEGORY}`)
    .single()
  fail(error)
  return normalizeBookRow(data as unknown as Partial<Book> & { id: string; title: string })
}

export async function updateBook(bookId: string, input: BookInput): Promise<Book> {
  const title = input.title.trim()
  if (title.length < 2) throw new Error('Kitap başlığı en az 2 karakter olmalıdır.')

  const extUrl = input.external_url?.trim() || null
  const provider = extUrl ? detectPaymentProvider(extUrl).key : null

  if (!supabase) {
    await demoDelay(180)
    const current = getMergedDemoBooks().find((b) => b.id === bookId)
    if (!current) throw new Error('Güncellenecek kitap bulunamadı.')
    const category = input.category_id ? mockCategories.find((c) => c.id === input.category_id) ?? null : null
    const cleanHighlights = (input.highlights ?? []).map((h) => h.trim()).filter(Boolean)

    const patch: Partial<Book> = {
      title,
      category_id: category?.id ?? null,
      category,
      author: input.author.trim() || null,
      author_title: input.author_title?.trim() || null,
      author_bio: input.author_bio?.trim() || null,
      publisher: input.publisher.trim() || null,
      isbn: input.isbn?.trim() || null,
      description: input.description.trim() || null,
      grade: input.grade.trim() || null,
      price: input.price != null && input.price > 0 ? input.price : 0,
      cover_url: input.cover_url?.trim() || null,
      file_url: input.file_url?.trim() || null,
      external_url: extUrl,
      payment_provider: provider,
      page_count: input.page_count && input.page_count > 0 ? Math.round(input.page_count) : null,
      published_year: input.published_year && input.published_year >= 1800 ? Math.round(input.published_year) : null,
      highlights: cleanHighlights.length ? cleanHighlights : undefined,
    }

    const added = demoStore.get<Book[]>('books_added', [])
    const addedIdx = added.findIndex((b) => b.id === bookId)
    if (addedIdx >= 0) {
      const updatedBook: Book = { ...added[addedIdx]!, ...patch }
      added[addedIdx] = updatedBook
      demoStore.setStrict('books_added', added)
      return updatedBook
    }

    const patches = demoStore.get<Record<string, Partial<Book>>>('books_patches', {})
    patches[bookId] = { ...patches[bookId], ...patch }
    demoStore.setStrict('books_patches', patches)
    return { ...current, ...patch }
  }

  const { data, error } = await supabase
    .from('books')
    .update({
      category_id: toUuidOrNull(input.category_id),
      title: title.slice(0, 200),
      author: input.author.trim().slice(0, 200) || null,
      publisher: input.publisher.trim().slice(0, 200) || null,
      isbn: input.isbn?.trim() || null,
      description: input.description.trim().slice(0, 3000) || null,
      grade: input.grade.trim() || null,
      cover_url: input.cover_url?.trim() || null,
      file_url: input.file_url?.trim() || null,
      external_url: extUrl,
      page_count: input.page_count && input.page_count > 0 ? Math.round(input.page_count) : null,
      published_year: input.published_year && input.published_year >= 1800 ? Math.round(input.published_year) : null,
    })
    .eq('id', bookId)
    .select(`*, ${CATEGORY}`)
    .single()
  fail(error)
  return normalizeBookRow(data as unknown as Partial<Book> & { id: string; title: string })
}

export async function deleteBook(bookId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(140)
    const target = getMergedDemoBooks().find((b) => b.id === bookId)
    const deleted = demoStore.get<string[]>('books_deleted', [])
    if (!deleted.includes(bookId)) {
      demoStore.set('books_deleted', [...deleted, bookId])
    }
    if (target?.cover_url) void deleteUploadedFile(target.cover_url, { silent: true })
    if (target?.file_url) void deleteUploadedFile(target.file_url, { silent: true })
    return
  }
  const { data, error } = await supabase
    .from('books')
    .delete()
    .eq('id', bookId)
    .select('id, cover_url, file_url')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Kitap silinemedi veya bu işlem için yetkiniz yok.')
  }
  if (data.cover_url) void deleteUploadedFile(String(data.cover_url), { silent: true })
  if (data.file_url) void deleteUploadedFile(String(data.file_url), { silent: true })
}

// ---------------------------------------------------------------
// Arama
// ---------------------------------------------------------------
export async function searchAll(query: string, limitPerGroup?: number): Promise<SearchResults> {
  const q = sanitizeSearchTerm(query)
  if (!q) return { contents: [], topics: [], quizzes: [], books: [] }
  const [contents, topics, quizzes, books] = await Promise.all([
    getContents({ query: q, limit: limitPerGroup ?? 8 }),
    getForumTopics({ query: q, limit: limitPerGroup ?? 8 }),
    getQuizzes({ query: q, limit: limitPerGroup ?? 6 }),
    getBooks({ query: q, limit: limitPerGroup ?? 6 }),
  ])
  return { contents, topics, quizzes, books }
}

// ---------------------------------------------------------------
// İletişim
// ---------------------------------------------------------------
export async function sendContactMessage(input: ContactInput, userId?: string | null): Promise<void> {
  if (!supabase) {
    await demoDelay(500)
    const list = demoStore.get<ContactMessage[]>('messages', [])
    list.unshift({ ...input, id: crypto.randomUUID(), user_id: userId ?? null, status: 'new', created_at: new Date().toISOString() })
    demoStore.set('messages', list)
    return
  }
  // Not: anon kullanıcılar satırı geri okuyamaz; bu yüzden .select() kullanılmaz.
  const { error } = await supabase.from('contact_messages').insert({ ...input, user_id: userId ?? null })
  fail(error)
}

// ---------------------------------------------------------------
// Profil
// ---------------------------------------------------------------
export type ProfilePatch = Partial<
  Pick<Profile, 'full_name' | 'username' | 'bio' | 'school' | 'grade' | 'avatar_url' | 'requested_teacher'>
>

function isMissingRequestedTeacherColumn(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false
  const msg = (error.message ?? '').toLowerCase()
  return (error.code === 'PGRST204' || error.code === '42703') && msg.includes('requested_teacher')
}

export async function fetchProfile(userId: string): Promise<Profile | null> {
  if (!supabase) return null
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
  fail(error)
  return data as Profile | null
}

export async function updateProfile(userId: string, patch: ProfilePatch): Promise<Profile | null> {
  if (!supabase) {
    await demoDelay(350)
    const allSaved = demoStore.get<Record<string, ProfilePatch>>('profiles', {})
    if (patch.username) {
      const taken = mockProfiles.some(
        (p) => p.id !== userId && (allSaved[p.id]?.username ?? p.username)?.toLowerCase() === patch.username?.toLowerCase(),
      )
      if (taken) throw new Error('Bu kullanıcı adı zaten alınmış.')
    }
    allSaved[userId] = { ...allSaved[userId], ...patch }
    demoStore.set('profiles', allSaved)
    return null
  }

  let effectivePatch: ProfilePatch = patch
  let { data, error } = await supabase.from('profiles').update(effectivePatch).eq('id', userId).select().maybeSingle()

  if (isMissingRequestedTeacherColumn(error) && 'requested_teacher' in effectivePatch) {
    if (import.meta.env.DEV) {
      console.warn('[Bi Ders!] profiles.requested_teacher sütunu bulunamadı; supabase/schema.sql dosyasını çalıştırın.')
    }
    const { requested_teacher: _ignored, ...rest } = effectivePatch
    effectivePatch = rest
    ;({ data, error } = await supabase.from('profiles').update(effectivePatch).eq('id', userId).select().maybeSingle())
  }

  if (!error && !data) {
    const inserted = await supabase
      .from('profiles')
      .insert({ id: userId, ...effectivePatch })
      .select()
      .single()
    data = inserted.data
    error = inserted.error
  }

  if (error?.code === '23505') throw new Error('Bu kullanıcı adı zaten alınmış.')
  fail(error)
  return data as Profile
}

export function getDemoProfilePatch(userId: string): ProfilePatch & {
  is_banned?: boolean
  banned_until?: string | null
  ban_reason?: string | null
} {
  const patch = demoStore.get<Record<string, ProfilePatch>>('profiles', {})[userId] ?? {}
  const ban = demoStore.get<Record<string, { is_banned: boolean; banned_until: string | null; ban_reason: string | null }>>(
    'user_bans',
    {},
  )[userId]
  return ban ? { ...patch, ...ban } : patch
}

export async function getPublicProfile(
  userId: string,
  viewer?: { id?: string | null; isAdmin?: boolean },
): Promise<PublicProfile | null> {
  const cleanId = userId.trim()
  if (!cleanId) return null

  if (!supabase) {
    await demoDelay(160)
    const deletedUsers = new Set(demoStore.get<string[]>('users_deleted', []))
    if (deletedUsers.has(cleanId)) return null

    const base = mockProfiles.find((p) => p.id === cleanId)
    if (!base) return null

    const roles = demoStore.get<Record<string, Role>>('roles', {})
    const patches = demoStore.get<Record<string, ProfilePatch>>('profiles', {})
    const bans = demoStore.get<
      Record<string, { is_banned: boolean; banned_until: string | null; ban_reason: string | null }>
    >('user_bans', {})

    const merged: Profile = {
      ...base,
      ...(patches[cleanId] ?? {}),
      ...(bans[cleanId] ?? {}),
      role: roles[cleanId] ?? base.role,
    }

    const savedQuizResults = demoStore.get<QuizResult[]>('quiz_results', []).filter((r) => r.user_id === cleanId)
    const seededQuizResults = mockQuizResults.filter((r) => r.user_id === cleanId)
    const allResults = [...savedQuizResults, ...seededQuizResults].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    )

    const quizCount = allResults.length
    const studySeconds = getDemoStudySeconds(cleanId, merged.study_seconds ?? 0)
    const streakState = getDemoStreakState(cleanId, merged)
    const avgScore =
      quizCount > 0
        ? Math.round(
            allResults.reduce((acc, r) => acc + (r.total > 0 ? (r.score * 100) / r.total : 0), 0) / quizCount,
          )
        : 0

    const recentQuizzes: PublicProfileRecentQuiz[] = allResults.slice(0, 5).map((r) => ({
      id: r.id,
      quiz_id: r.quiz_id,
      quiz_title: r.quiz?.title ?? 'Test',
      quiz_slug: r.quiz?.slug ?? null,
      score: r.score,
      total: r.total,
      percentage: r.total > 0 ? Math.round((r.score * 100) / r.total) : 0,
      duration_seconds: r.duration_seconds ?? null,
      created_at: r.created_at,
    }))

    const canViewPrivate = Boolean(viewer?.id && (viewer.id === cleanId || viewer.isAdmin))
    const activeBan = canViewPrivate && isBanActive(merged)

    return {
      id: merged.id,
      full_name: merged.full_name,
      avatar_url: merged.avatar_url,
      role: merged.role,
      study_seconds: studySeconds,
      current_streak: streakState.current_streak,
      longest_streak: streakState.longest_streak,
      created_at: merged.created_at,
      quiz_count: quizCount,
      avg_score: avgScore,
      recent_quizzes: recentQuizzes,
      email: canViewPrivate ? (merged.email ?? null) : null,
      is_banned: activeBan,
      banned_until: activeBan ? (merged.banned_until ?? null) : null,
      ban_reason: activeBan ? (merged.ban_reason ?? null) : null,
    }
  }

  if (!isUuid(cleanId)) return null

  const { data, error } = await supabase.rpc('get_public_profile', { p_user_id: cleanId })
  fail(error)
  if (!data || typeof data !== 'object') return null

  const row = data as Record<string, unknown>
  const rawRecent = Array.isArray(row.recent_quizzes) ? row.recent_quizzes : []
  const recentQuizzes: PublicProfileRecentQuiz[] = rawRecent
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const score = Math.max(0, Number(item.score ?? 0))
      const total = Math.max(0, Number(item.total ?? 0))
      const pct =
        typeof item.percentage === 'number'
          ? Math.round(item.percentage)
          : total > 0
            ? Math.round((score * 100) / total)
            : 0
      return {
        id: String(item.id ?? ''),
        quiz_id: String(item.quiz_id ?? ''),
        quiz_title: typeof item.quiz_title === 'string' && item.quiz_title.trim() ? item.quiz_title : 'Test',
        quiz_slug: typeof item.quiz_slug === 'string' ? item.quiz_slug : null,
        score,
        total,
        percentage: pct,
        duration_seconds: typeof item.duration_seconds === 'number' ? item.duration_seconds : null,
        created_at: String(item.created_at ?? ''),
      }
    })

  const role: Role =
    row.role === 'admin' || row.role === 'teacher' || row.role === 'student' ? row.role : 'student'
  const currentStreak = Math.max(0, Math.floor(Number(row.current_streak ?? 0)))
  const longestStreak = Math.max(currentStreak, Math.floor(Number(row.longest_streak ?? 0)))

  return {
    id: String(row.id ?? cleanId),
    full_name: typeof row.full_name === 'string' ? row.full_name : null,
    avatar_url: typeof row.avatar_url === 'string' ? row.avatar_url : null,
    role,
    study_seconds: Math.max(0, Math.floor(Number(row.study_seconds ?? 0))),
    current_streak: currentStreak,
    longest_streak: longestStreak,
    created_at: String(row.created_at ?? ''),
    quiz_count: Math.max(0, Math.floor(Number(row.quiz_count ?? 0))),
    avg_score: Math.max(0, Math.round(Number(row.avg_score ?? 0))),
    recent_quizzes: recentQuizzes,
    email: typeof row.email === 'string' && row.email.trim() ? row.email : null,
    is_banned: Boolean(row.is_banned),
    banned_until: typeof row.banned_until === 'string' ? row.banned_until : null,
    ban_reason: typeof row.ban_reason === 'string' ? row.ban_reason : null,
  }
}

export function getDemoStudySeconds(userId: string, baseSeconds = 0): number {
  const saved = demoStore.get<Record<string, number>>('study_seconds', {})[userId]
  return typeof saved === 'number' && Number.isFinite(saved) && saved >= 0 ? saved : baseSeconds
}

/**
 * Giriş yapmış kullanıcının aktif çalışma süresini (sn) ve günlük serisini sessizce artırır.
 * Gün içinde toplam çalışma süresi >= 300 sn (5 dk) olduğunda seri otomatik güncellenir.
 */
export async function incrementStudySeconds(
  seconds = 60,
  userId?: string | null,
): Promise<StudyProgressUpdate | null> {
  const clamped = Math.min(120, Math.max(1, Math.round(seconds)))
  if (!supabase) {
    if (!userId) return null
    const map = demoStore.get<Record<string, number>>('study_seconds', {})
    const baseProfile = mockProfiles.find((p) => p.id === userId)
    const base = baseProfile?.study_seconds ?? 0
    const nextTotal = (typeof map[userId] === 'number' ? map[userId]! : base) + clamped
    map[userId] = nextTotal
    demoStore.set('study_seconds', map)

    const today = getIstanbulDateKey()
    const currentStreakState = getDemoStreakState(userId, baseProfile)
    const nextDaily = (currentStreakState.daily_study_date === today ? currentStreakState.daily_study_seconds : 0) + clamped
    const streakMap = demoStore.get<Record<string, DemoStreakRecord>>('streaks', {})
    streakMap[userId] = {
      ...currentStreakState,
      daily_study_seconds: nextDaily,
      daily_study_date: today,
    }
    demoStore.set('streaks', streakMap)

    const finalStreak = nextDaily >= 300 ? recordDemoStreakActivity(userId) : streakMap[userId]!
    return {
      study_seconds: nextTotal,
      daily_study_seconds: nextDaily,
      daily_study_date: today,
      current_streak: finalStreak.current_streak,
      longest_streak: finalStreak.longest_streak,
      last_streak_date: finalStreak.last_streak_date,
    }
  }

  try {
    const { data, error } = await supabase.rpc('increment_study_seconds', { p_seconds: clamped })
    if (error || data === null || data === undefined) return null
    if (typeof data === 'number' && Number.isFinite(data)) {
      return { study_seconds: Math.max(0, Math.floor(data)) }
    }
    if (typeof data === 'object') {
      const row = data as Record<string, unknown>
      return {
        study_seconds: Math.max(0, Math.floor(Number(row.study_seconds ?? 0))),
        ...(typeof row.daily_study_seconds === 'number'
          ? { daily_study_seconds: Math.max(0, Math.floor(row.daily_study_seconds)) }
          : {}),
        ...(typeof row.daily_study_date === 'string' || row.daily_study_date === null
          ? { daily_study_date: row.daily_study_date as string | null }
          : {}),
        ...(typeof row.current_streak === 'number'
          ? { current_streak: Math.max(0, Math.floor(row.current_streak)) }
          : {}),
        ...(typeof row.longest_streak === 'number'
          ? { longest_streak: Math.max(0, Math.floor(row.longest_streak)) }
          : {}),
        ...(typeof row.last_streak_date === 'string' || row.last_streak_date === null
          ? { last_streak_date: row.last_streak_date as string | null }
          : {}),
      }
    }
    return null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------
// Favoriler
// ---------------------------------------------------------------
function resolveFavoriteDemo(type: FavoriteItemType, id: string): Pick<FavoriteResolved, 'title' | 'href' | 'subtitle'> | null {
  switch (type) {
    case 'content': {
      const c = getMergedDemoContents().find((x) => x.id === id)
      return c ? { title: c.title, href: `/dersler/${c.slug}`, subtitle: c.category?.name } : null
    }
    case 'book': {
      const b = getMergedDemoBooks().find((x) => x.id === id)
      return b ? { title: b.title, href: `/kitaplar/${b.slug}`, subtitle: b.author ?? undefined } : null
    }
    case 'quiz': {
      const q = getMergedDemoQuizzes().find((x) => x.id === id)
      return q ? { title: q.title, href: `/testler/${q.id}`, subtitle: q.category?.name } : null
    }
    case 'forum_topic': {
      const t = getMergedDemoTopics().find((x) => x.id === id)
      return t ? { title: t.title, href: `/forum/${t.id}`, subtitle: 'Forum' } : null
    }
  }
}

function getDemoFavorites(userId: string) {
  return demoStore.get(`favorites:${userId}`, mockFavorites.filter((f) => f.user_id === userId))
}

export async function getFavorites(userId: string): Promise<FavoriteResolved[]> {
  if (!supabase) {
    await demoDelay()
    const favs = getDemoFavorites(userId)
    return favs.flatMap((f) => {
      const r = resolveFavoriteDemo(f.item_type, f.item_id)
      return r ? [{ ...f, ...r }] : []
    })
  }
  const uid = await resolveSupabaseUserId()
  if (!uid) return []

  const { data, error } = await supabase
    .from('favorites')
    .select('id, user_id, item_type, item_id, created_at')
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
  fail(error)
  const favs = data ?? []
  if (!favs.length) return []

  const idsOf = (t: FavoriteItemType) =>
    Array.from(new Set(favs.filter((f) => f.item_type === t).map((f) => String(f.item_id)).filter(isUuid)))
  const contentIds = idsOf('content')
  const bookIds = idsOf('book')
  const quizIds = idsOf('quiz')
  const topicIds = idsOf('forum_topic')

  const [c, b, q, t] = await Promise.all([
    contentIds.length
      ? supabase.from('contents').select('id, title, slug').in('id', contentIds)
      : Promise.resolve({ data: [], error: null }),
    bookIds.length
      ? supabase.from('books').select('id, title, author').in('id', bookIds)
      : Promise.resolve({ data: [], error: null }),
    quizIds.length
      ? supabase.from('quizzes').select('id, title, slug').in('id', quizIds)
      : Promise.resolve({ data: [], error: null }),
    topicIds.length
      ? supabase.from('forum_topics').select('id, title, deletion_requested_at').in('id', topicIds)
      : Promise.resolve({ data: [], error: null }),
  ])
  fail(c.error)
  fail(b.error)
  fail(q.error)
  fail(t.error)

  type Row = { id: string; title: string; slug?: string; author?: string; deletion_requested_at?: string | null }
  const lookup = new Map<string, Pick<FavoriteResolved, 'title' | 'href' | 'subtitle'>>()
  ;((c.data ?? []) as Row[]).forEach((r) => lookup.set(`content:${r.id}`, { title: r.title, href: `/dersler/${r.slug}`, subtitle: 'Ders' }))
  ;((b.data ?? []) as Row[]).forEach((r) =>
    lookup.set(`book:${r.id}`, { title: r.title, href: `/kitaplar/${r.slug ?? (slugify(r.title) || r.id)}`, subtitle: r.author }),
  )
  ;((q.data ?? []) as Row[]).forEach((r) => lookup.set(`quiz:${r.id}`, { title: r.title, href: `/testler/${r.id}`, subtitle: 'Test' }))
  ;((t.data ?? []) as Row[])
    .filter((r) => !isPendingDeletion(r))
    .forEach((r) => lookup.set(`forum_topic:${r.id}`, { title: r.title, href: `/forum/${r.id}`, subtitle: 'Forum' }))
  return favs.flatMap((f) => {
    const r = lookup.get(`${f.item_type}:${f.item_id}`)
    return r ? [{ ...(f as FavoriteResolved), ...r }] : []
  })
}

export async function isFavorite(userId: string, type: FavoriteItemType, itemId: string): Promise<boolean> {
  if (!supabase) {
    const favs = getDemoFavorites(userId)
    return favs.some((f) => f.item_type === type && f.item_id === itemId)
  }
  if (!isUuid(itemId)) return false
  const uid = await resolveSupabaseUserId()
  if (!uid) return false

  const { data, error } = await supabase
    .from('favorites')
    .select('id')
    .eq('user_id', uid)
    .eq('item_type', type)
    .eq('item_id', itemId)
    .maybeSingle()
  fail(error)
  return Boolean(data)
}

export async function toggleFavorite(userId: string, type: FavoriteItemType, itemId: string): Promise<boolean> {
  if (!supabase) {
    await demoDelay(150)
    const favs = getDemoFavorites(userId)
    const exists = favs.some((f) => f.item_type === type && f.item_id === itemId)
    const next = exists
      ? favs.filter((f) => !(f.item_type === type && f.item_id === itemId))
      : [{ id: crypto.randomUUID(), user_id: userId, item_type: type, item_id: itemId, created_at: new Date().toISOString() }, ...favs]
    demoStore.set(`favorites:${userId}`, next)
    return !exists
  }
  if (!isUuid(itemId)) {
    throw new Error('Geçersiz içerik kimliği.')
  }
  const uid = (await resolveSupabaseUserId({ required: true }))!

  const { data: existing, error: lookupError } = await supabase
    .from('favorites')
    .select('id')
    .eq('user_id', uid)
    .eq('item_type', type)
    .eq('item_id', itemId)
    .maybeSingle()
  fail(lookupError)

  if (existing) {
    const { data: deleted, error: delError } = await supabase
      .from('favorites')
      .delete()
      .eq('id', existing.id)
      .eq('user_id', uid)
      .select('id')
      .maybeSingle()
    fail(delError)
    if (!deleted && (await isFavorite(uid, type, itemId))) {
      throw new Error('Favori kaldırılamadı. Lütfen tekrar deneyin.')
    }
    return false
  }

  const { data: inserted, error: insError } = await supabase
    .from('favorites')
    .insert({ user_id: uid, item_type: type, item_id: itemId })
    .select('id')
    .single()
  if (insError?.code === '23505') return true
  fail(insError)
  if (!inserted) {
    throw new Error('Favori kaydedilemedi. Lütfen tekrar deneyin.')
  }
  return true
}

// ---------------------------------------------------------------
// Test sonuçları
// ---------------------------------------------------------------
export async function getQuizResults(userId: string): Promise<QuizResult[]> {
  if (!supabase) {
    await demoDelay()
    const saved = demoStore.get<QuizResult[]>('quiz_results', []).filter((r) => r.user_id === userId)
    const seeded = mockQuizResults.filter((r) => r.user_id === userId)
    return [...saved, ...seeded].sort((a, b) => b.created_at.localeCompare(a.created_at))
  }
  const { data, error } = await supabase
    .from('quiz_results')
    .select('id, quiz_id, user_id, score, total, duration_seconds, created_at, quiz:quizzes(id, title, slug)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100)
  fail(error)
  return (data ?? []) as unknown as QuizResult[]
}

// ---------------------------------------------------------------
// Yönetim paneli
// ---------------------------------------------------------------
export async function getAdminStats(): Promise<AdminStats> {
  if (!supabase) {
    await demoDelay()
    const hiddenMsgs = new Set(demoStore.get<string[]>('messages_deleted', []))
    const msgs = [...demoStore.get<ContactMessage[]>('messages', []), ...mockContactMessages].filter(
      (m) => !hiddenMsgs.has(m.id),
    )
    const deletedUsers = new Set(demoStore.get<string[]>('users_deleted', []))
    const openReports = getMergedDemoReports().filter((r) => r.status === 'open').length
    return {
      users: mockProfiles.filter((p) => !deletedUsers.has(p.id)).length,
      contents: getMergedDemoContents().length + getMergedDemoResources().length,
      topics: getMergedDemoTopics().length,
      quizzes: getMergedDemoQuizzes().length,
      activities: getMergedDemoActivities().length,
      books: getMergedDemoBooks().length,
      newMessages: msgs.filter((m) => m.status === 'new').length,
      openReports,
    }
  }
  const count = async (table: string, filter?: [string, string]) => {
    let q = supabase!.from(table).select('id', { count: 'exact', head: true })
    if (filter) q = q.eq(filter[0], filter[1])
    const { count: c } = await q
    return c ?? 0
  }
  const countNonActivityContents = async () => {
    const { count: c } = await supabase!
      .from('contents')
      .select('id', { count: 'exact', head: true })
      .not('tags', 'cs', `{${ACTIVITY_MODULE_TAG}}`)
    return c ?? 0
  }
  const countActivities = async () => {
    const { count: c } = await supabase!
      .from('contents')
      .select('id', { count: 'exact', head: true })
      .contains('tags', [ACTIVITY_MODULE_TAG])
    return c ?? 0
  }
  const [users, contents, topics, quizzes, activities, books, newMessages, openReports] = await Promise.all([
    count('profiles'),
    countNonActivityContents(),
    count('forum_topics'),
    count('quizzes'),
    countActivities(),
    count('books'),
    count('contact_messages', ['status', 'new']),
    count('reports', ['status', 'open']).catch(() => 0),
  ])
  return { users, contents, topics, quizzes, activities, books, newMessages, openReports }
}

export async function getContactMessages(): Promise<ContactMessage[]> {
  if (!supabase) {
    await demoDelay()
    const hidden = new Set(demoStore.get<string[]>('messages_deleted', []))
    return [...demoStore.get<ContactMessage[]>('messages', []), ...mockContactMessages].filter((m) => !hidden.has(m.id))
  }
  const { data, error } = await supabase.from('contact_messages').select('*').order('created_at', { ascending: false }).limit(50)
  fail(error)
  return (data ?? []) as ContactMessage[]
}

/** Yönetici: iletişim formu mesajını kalıcı olarak siler (RLS: contact_messages_delete_admin). */
export async function deleteContactMessage(messageId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(150)
    const stored = demoStore.get<ContactMessage[]>('messages', [])
    demoStore.set(
      'messages',
      stored.filter((m) => m.id !== messageId),
    )
    const hidden = demoStore.get<string[]>('messages_deleted', [])
    if (!hidden.includes(messageId)) demoStore.set('messages_deleted', [...hidden, messageId])
    return
  }
  const { data, error } = await supabase.from('contact_messages').delete().eq('id', messageId).select('id').maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Mesaj silinemedi veya bu işlem için yetkiniz yok.')
  }
}

/** Yönetici: öğretmenlik başvurusu bekleyen (role = student, requested_teacher = true) üyeler. */
export async function getTeacherRequests(): Promise<Profile[]> {
  if (!supabase) {
    const all = await getAllProfiles()
    return all.filter((p) => p.role === 'student' && p.requested_teacher)
  }
  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('role', 'student')
    .eq('requested_teacher', true)
    .order('created_at', { ascending: false })
    .limit(200)
  fail(error)
  return (data ?? []) as Profile[]
}

/**
 * Yönetici: öğretmenlik başvurusunu değerlendirir.
 * - Onay: role = 'teacher', requested_teacher = false
 * - Ret : requested_teacher = false (rol 'student' kalır)
 */
export async function reviewTeacherRequest(userId: string, approve: boolean): Promise<void> {
  if (!supabase) {
    await demoDelay(200)
    const patches = demoStore.get<Record<string, ProfilePatch>>('profiles', {})
    patches[userId] = { ...patches[userId], requested_teacher: false }
    demoStore.set('profiles', patches)
    if (approve) {
      const roles = demoStore.get<Record<string, Role>>('roles', {})
      roles[userId] = 'teacher'
      demoStore.set('roles', roles)
    }
    return
  }
  const patch = approve ? { role: 'teacher' as Role, requested_teacher: false } : { requested_teacher: false }
  const { data, error } = await supabase
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .eq('role', 'student')
    .select('id')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Başvuru güncellenemedi; kullanıcı bulunamadı, zaten değerlendirilmiş veya yetkiniz yok.')
  }
}

export async function getAllProfiles(): Promise<Profile[]> {
  if (!supabase) {
    await demoDelay()
    const deletedUsers = new Set(demoStore.get<string[]>('users_deleted', []))
    const roles = demoStore.get<Record<string, Role>>('roles', {})
    const patches = demoStore.get<Record<string, ProfilePatch>>('profiles', {})
    const bans = demoStore.get<
      Record<string, { is_banned: boolean; banned_until: string | null; ban_reason: string | null }>
    >('user_bans', {})
    return mockProfiles
      .filter((p) => !deletedUsers.has(p.id))
      .map((p) => {
        const nextRole = roles[p.id] ?? p.role
        const patched = patches[p.id] ?? {}
        const ban = bans[p.id]
        const streakState = getDemoStreakState(p.id, p)
        return {
          ...p,
          ...patched,
          ...(ban ?? {}),
          study_seconds: getDemoStudySeconds(p.id, p.study_seconds ?? 0),
          current_streak: streakState.current_streak,
          longest_streak: streakState.longest_streak,
          last_streak_date: streakState.last_streak_date,
          role: nextRole,
          requested_teacher: nextRole === 'student' ? Boolean(patched.requested_teacher ?? p.requested_teacher) : false,
        }
      })
  }

  const rpcRes = await supabase.rpc('admin_list_profiles')
  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    return rpcRes.data as Profile[]
  }
  if (rpcRes.error && rpcRes.error.code !== 'PGRST202' && rpcRes.error.code !== '42883') {
    fail(rpcRes.error)
  }

  const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false }).limit(200)
  fail(error)
  return (data ?? []) as Profile[]
}

export async function adminBanUser(
  userId: string,
  reason: string,
  durationHours: number | null,
  currentAdminId?: string | null,
): Promise<{ is_banned: boolean; banned_until: string | null; ban_reason: string | null }> {
  if (currentAdminId && userId === currentAdminId) {
    throw new Error('Yönetici kendi hesabını kısıtlayamaz.')
  }
  const cleanReason = reason.trim().slice(0, 1000) || null
  const normalizedHours = durationHours != null && durationHours > 0 ? Math.round(durationHours) : null

  if (!supabase) {
    await demoDelay(220)
    const bannedUntil =
      normalizedHours != null ? new Date(Date.now() + normalizedHours * 3_600_000).toISOString() : null
    const bans = demoStore.get<
      Record<string, { is_banned: boolean; banned_until: string | null; ban_reason: string | null }>
    >('user_bans', {})
    const nextBan = {
      is_banned: true,
      banned_until: bannedUntil,
      ban_reason: cleanReason,
    }
    bans[userId] = nextBan
    demoStore.set('user_bans', bans)
    return nextBan
  }

  const { data, error } = await supabase.rpc('admin_ban_user', {
    p_user_id: userId,
    p_reason: cleanReason ?? '',
    p_duration_hours: normalizedHours,
  })
  fail(error)

  const row = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>
  return {
    is_banned: true,
    banned_until: typeof row.banned_until === 'string' ? row.banned_until : null,
    ban_reason: typeof row.ban_reason === 'string' ? row.ban_reason : cleanReason,
  }
}

export async function adminUnbanUser(userId: string): Promise<void> {
  if (!supabase) {
    await demoDelay(180)
    const bans = demoStore.get<
      Record<string, { is_banned: boolean; banned_until: string | null; ban_reason: string | null }>
    >('user_bans', {})
    delete bans[userId]
    demoStore.set('user_bans', bans)
    return
  }

  const { error } = await supabase.rpc('admin_unban_user', { p_user_id: userId })
  fail(error)
}

export async function adminDeleteUser(userId: string, currentAdminId?: string | null): Promise<void> {
  if (currentAdminId && userId === currentAdminId) {
    throw new Error('Yönetici kendi hesabını silemez.')
  }

  if (!supabase) {
    await demoDelay(250)
    const deleted = demoStore.get<string[]>('users_deleted', [])
    if (!deleted.includes(userId)) {
      demoStore.set('users_deleted', [...deleted, userId])
    }
    const bans = demoStore.get<
      Record<string, { is_banned: boolean; banned_until: string | null; ban_reason: string | null }>
    >('user_bans', {})
    if (bans[userId]) {
      delete bans[userId]
      demoStore.set('user_bans', bans)
    }
    return
  }

  const { error } = await supabase.rpc('admin_delete_user', { p_user_id: userId })
  fail(error)
}

export async function setUserRole(userId: string, role: Role): Promise<void> {
  if (!supabase) {
    await demoDelay(250)
    const roles = demoStore.get<Record<string, Role>>('roles', {})
    roles[userId] = role
    demoStore.set('roles', roles)
    return
  }
  const { error } = await supabase.from('profiles').update({ role }).eq('id', userId)
  fail(error)
}

export async function getManagedContents(authorId: string, isAdmin: boolean): Promise<Content[]> {
  if (!supabase) {
    await demoDelay()
    const all = getMergedDemoContents()
    return isAdmin ? all : all.filter((c) => c.author_id === authorId)
  }
  let q = supabase
    .from('contents')
    .select(`*, ${AUTHOR}, ${CATEGORY}`)
    .not('tags', 'ov', `{${ALL_MODULE_TAGS.join(',')}}`)
    .order('created_at', { ascending: false })
    .limit(50)
  if (!isAdmin) q = q.eq('author_id', authorId)
  const { data, error } = await q
  fail(error)
  return (data ?? []) as unknown as Content[]
}

// ---------------------------------------------------------------
// Bildirimler (public.notifications)
// ---------------------------------------------------------------
function getMergedDemoNotifications(userId: string): AppNotification[] {
  const added = demoStore.get<AppNotification[]>('notifications_added', [])
  const readIds = new Set(demoStore.get<string[]>(`notifications_read:${userId}`, []))
  const all = [...added, ...mockNotifications].filter((n) => n.user_id === userId)
  return all
    .map((n) => ({
      ...n,
      is_read: n.is_read || readIds.has(n.id),
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function getUnreadNotificationCount(userId: string): Promise<number> {
  if (!userId) return 0
  if (!supabase) {
    return getMergedDemoNotifications(userId).filter((n) => !n.is_read).length
  }

  const uid = await resolveSupabaseUserId()
  if (!uid) return 0

  const { count, error } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', uid)
    .eq('is_read', false)

  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205') return 0
    fail(error)
  }
  return count ?? 0
}

export async function getNotifications(
  userId: string,
  limit = 25,
): Promise<{ items: AppNotification[]; unreadCount: number }> {
  if (!userId) return { items: [], unreadCount: 0 }

  if (!supabase) {
    await demoDelay(120)
    const all = getMergedDemoNotifications(userId)
    return {
      items: all.slice(0, limit),
      unreadCount: all.filter((n) => !n.is_read).length,
    }
  }

  const uid = await resolveSupabaseUserId()
  if (!uid) return { items: [], unreadCount: 0 }

  const [listRes, countRes] = await Promise.all([
    supabase
      .from('notifications')
      .select('id, user_id, actor_id, type, title, body, link, is_read, created_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(Math.max(1, Math.min(50, limit))),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', uid)
      .eq('is_read', false),
  ])

  if (listRes.error && (listRes.error.code === '42P01' || listRes.error.code === 'PGRST205')) {
    return { items: [], unreadCount: 0 }
  }
  fail(listRes.error)
  if (countRes.error && countRes.error.code !== '42P01' && countRes.error.code !== 'PGRST205') {
    fail(countRes.error)
  }

  type RawNotification = {
    id: string
    user_id: string
    actor_id: string | null
    type: string
    title: string
    body: string | null
    link: string | null
    is_read: boolean
    created_at: string
  }

  const rows = (listRes.data ?? []) as RawNotification[]
  const actorIds = Array.from(new Set(rows.map((r) => r.actor_id).filter(isUuid)))
  const actorMap = new Map<string, AuthorSummary>()

  if (actorIds.length > 0) {
    const { data: profs } = await supabase
      .from('profiles')
      .select('id, full_name, avatar_url, role')
      .in('id', actorIds)
    for (const p of (profs ?? []) as AuthorSummary[]) {
      actorMap.set(p.id, p)
    }
  }

  const normalizeType = (raw: string): NotificationType =>
    raw === 'forum_reply' || raw === 'comment_like' || raw === 'system' ? raw : 'system'

  const items: AppNotification[] = rows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    actor_id: r.actor_id ?? null,
    type: normalizeType(r.type),
    title: r.title,
    body: r.body ?? null,
    link: r.link ?? null,
    is_read: Boolean(r.is_read),
    created_at: r.created_at,
    actor: r.actor_id ? (actorMap.get(r.actor_id) ?? null) : null,
  }))

  return {
    items,
    unreadCount: countRes.count ?? items.filter((n) => !n.is_read).length,
  }
}

export async function markNotificationRead(notificationId: string, userId?: string | null): Promise<void> {
  if (!notificationId) return
  if (!supabase) {
    if (!userId) return
    const key = `notifications_read:${userId}`
    const current = demoStore.get<string[]>(key, [])
    if (!current.includes(notificationId)) {
      demoStore.set(key, [...current, notificationId])
    }
    return
  }

  const uid = await resolveSupabaseUserId()
  if (!uid || !isUuid(notificationId)) return

  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', notificationId)
    .eq('user_id', uid)
  fail(error)
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  if (!userId) return
  if (!supabase) {
    const allIds = getMergedDemoNotifications(userId).map((n) => n.id)
    demoStore.set(`notifications_read:${userId}`, Array.from(new Set(allIds)))
    return
  }

  const uid = await resolveSupabaseUserId()
  if (!uid) return

  const { error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('user_id', uid)
    .eq('is_read', false)
  fail(error)
}

// ---------------------------------------------------------------
// Raporlar / Şikayet Sistemi (public.reports)
// ---------------------------------------------------------------
function getMergedDemoReports(): ContentReport[] {
  const added = demoStore.get<ContentReport[]>('reports_added', [])
  const statusMap = demoStore.get<Record<string, ReportStatus>>('reports_status', {})
  return [...added, ...mockReports]
    .map((r) => ({
      ...r,
      status: statusMap[r.id] ?? r.status,
    }))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
}

export async function createReport(input: CreateReportInput, reporterId: string): Promise<void> {
  const cleanReason = input.reason.trim().slice(0, 1000)
  if (cleanReason.length < 3) {
    throw new Error('Lütfen en az 3 karakterlik bir şikayet sebebi belirtin.')
  }
  if (input.target_type !== 'forum_post' && input.target_type !== 'forum_comment') {
    throw new Error('Geçersiz rapor hedefi.')
  }
  if (!input.target_id.trim()) {
    throw new Error('Şikayet edilecek içerik bulunamadı.')
  }

  if (!supabase) {
    await demoDelay(180)
    assertDemoNotBanned(reporterId)
    let targetUserId = input.target_user_id ?? null
    if (input.target_type === 'forum_post') {
      const topic = getMergedDemoTopics(true).find((t) => t.id === input.target_id)
      if (!topic) throw new Error('Şikayet edilen forum gönderisi bulunamadı.')
      targetUserId = topic.author_id
    } else {
      const reply = getMergedDemoReplies(true).find((r) => r.id === input.target_id)
      if (!reply) throw new Error('Şikayet edilen yorum bulunamadı.')
      targetUserId = reply.author_id
    }

    const report: ContentReport = {
      id: `rep-custom-${crypto.randomUUID()}`,
      reporter_id: reporterId,
      target_type: input.target_type,
      target_id: input.target_id,
      target_user_id: targetUserId,
      reason: cleanReason,
      status: 'open',
      created_at: new Date().toISOString(),
    }
    const existing = demoStore.get<ContentReport[]>('reports_added', [])
    demoStore.set('reports_added', [report, ...existing])
    return
  }

  const uid = await resolveSupabaseUserId({ required: true })
  if (!isUuid(input.target_id)) {
    throw new Error('Geçersiz içerik kimliği.')
  }

  // Not: normal üyelerin public.reports tablosunda SELECT yetkisi yoktur; .select() kullanılmaz.
  const { error } = await supabase.from('reports').insert({
    reporter_id: uid!,
    target_type: input.target_type,
    target_id: input.target_id,
    target_user_id: toUuidOrNull(input.target_user_id),
    reason: cleanReason,
    status: 'open',
  })
  fail(error)
}

export async function getReports(statusFilter?: ReportStatus): Promise<ContentReport[]> {
  if (!supabase) {
    await demoDelay(150)
    const allTopics = getMergedDemoTopics(true)
    const allReplies = getMergedDemoReplies(true)
    const deletedUsers = new Set(demoStore.get<string[]>('users_deleted', []))
    const profileOf = (id: string | null): AuthorSummary | null => {
      if (!id || deletedUsers.has(id)) return null
      const p = mockProfiles.find((x) => x.id === id)
      return p ? { id: p.id, full_name: p.full_name, avatar_url: p.avatar_url, role: p.role } : null
    }

    return getMergedDemoReports()
      .filter((r) => !statusFilter || r.status === statusFilter)
      .map((r) => {
        let preview: ContentReport['target_preview'] = null
        if (r.target_type === 'forum_post') {
          const t = allTopics.find((x) => x.id === r.target_id)
          preview = t
            ? { title: t.title, excerpt: t.body.slice(0, 260), topic_id: t.id, exists: true }
            : { title: 'Silinmiş forum konusu', excerpt: 'Bu içerik sistemden kaldırılmış.', topic_id: null, exists: false }
        } else {
          const rep = allReplies.find((x) => x.id === r.target_id)
          const parent = rep ? allTopics.find((x) => x.id === rep.topic_id) : null
          preview = rep
            ? {
                title: parent?.title ?? 'Forum yorumu',
                excerpt: rep.body.slice(0, 260),
                topic_id: rep.topic_id,
                exists: true,
              }
            : { title: 'Silinmiş forum yorumu', excerpt: 'Bu yorum sistemden kaldırılmış.', topic_id: null, exists: false }
        }
        return {
          ...r,
          reporter: profileOf(r.reporter_id),
          target_user: profileOf(r.target_user_id),
          target_preview: preview,
        }
      })
  }

  let q = supabase
    .from('reports')
    .select('id, reporter_id, target_type, target_id, target_user_id, reason, status, created_at')
    .order('created_at', { ascending: false })
    .limit(150)

  if (statusFilter) {
    q = q.eq('status', statusFilter)
  }

  const { data, error } = await q
  if (error && (error.code === '42P01' || error.code === 'PGRST205')) {
    return []
  }
  fail(error)

  type RawReportRow = {
    id: string
    reporter_id: string
    target_type: ReportTargetType
    target_id: string
    target_user_id: string | null
    reason: string
    status: ReportStatus
    created_at: string
  }

  const rows = (data ?? []) as RawReportRow[]
  if (!rows.length) return []

  const userIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.reporter_id, r.target_user_id])
        .filter(isUuid),
    ),
  )
  const postIds = Array.from(
    new Set(rows.filter((r) => r.target_type === 'forum_post').map((r) => r.target_id).filter(isUuid)),
  )
  const commentIds = Array.from(
    new Set(rows.filter((r) => r.target_type === 'forum_comment').map((r) => r.target_id).filter(isUuid)),
  )

  const [profsRes, postsRes, commentsRes] = await Promise.all([
    userIds.length
      ? supabase.from('profiles').select('id, full_name, avatar_url, role').in('id', userIds)
      : Promise.resolve({ data: [], error: null }),
    postIds.length
      ? supabase.from('forum_topics').select('id, title, body, author_id').in('id', postIds)
      : Promise.resolve({ data: [], error: null }),
    commentIds.length
      ? supabase
          .from('forum_replies')
          .select('id, topic_id, body, author_id, topic:forum_topics(id, title)')
          .in('id', commentIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  const profMap = new Map<string, AuthorSummary>()
  for (const p of (profsRes.data ?? []) as AuthorSummary[]) {
    profMap.set(p.id, p)
  }

  type PostPreviewRow = { id: string; title: string; body: string; author_id: string }
  const postMap = new Map<string, PostPreviewRow>()
  for (const p of (postsRes.data ?? []) as PostPreviewRow[]) {
    postMap.set(p.id, p)
  }

  type CommentPreviewRow = {
    id: string
    topic_id: string
    body: string
    author_id: string
    topic: { id: string; title: string } | null
  }
  const commentMap = new Map<string, CommentPreviewRow>()
  for (const c of (commentsRes.data ?? []) as unknown as CommentPreviewRow[]) {
    commentMap.set(c.id, c)
  }

  return rows.map((r) => {
    let preview: ContentReport['target_preview'] = null
    let effectiveTargetUserId = r.target_user_id
    if (r.target_type === 'forum_post') {
      const post = postMap.get(r.target_id)
      if (post) {
        effectiveTargetUserId = effectiveTargetUserId ?? post.author_id
        preview = {
          title: post.title,
          excerpt: post.body.slice(0, 260),
          topic_id: post.id,
          exists: true,
        }
      } else {
        preview = {
          title: 'Silinmiş forum konusu',
          excerpt: 'Bu içerik kalıcı olarak silinmiş.',
          topic_id: null,
          exists: false,
        }
      }
    } else {
      const comment = commentMap.get(r.target_id)
      if (comment) {
        effectiveTargetUserId = effectiveTargetUserId ?? comment.author_id
        preview = {
          title: comment.topic?.title ?? 'Forum yorumu',
          excerpt: comment.body.slice(0, 260),
          topic_id: comment.topic_id,
          exists: true,
        }
      } else {
        preview = {
          title: 'Silinmiş forum yorumu',
          excerpt: 'Bu yorum kalıcı olarak silinmiş.',
          topic_id: null,
          exists: false,
        }
      }
    }

    return {
      ...r,
      target_user_id: effectiveTargetUserId,
      reporter: profMap.get(r.reporter_id) ?? null,
      target_user: effectiveTargetUserId ? (profMap.get(effectiveTargetUserId) ?? null) : null,
      target_preview: preview,
    }
  })
}

export async function updateReportStatus(reportId: string, status: ReportStatus): Promise<void> {
  if (!supabase) {
    await demoDelay(140)
    const statusMap = demoStore.get<Record<string, ReportStatus>>('reports_status', {})
    statusMap[reportId] = status
    demoStore.set('reports_status', statusMap)
    return
  }

  const { data, error } = await supabase
    .from('reports')
    .update({ status })
    .eq('id', reportId)
    .select('id')
    .maybeSingle()
  fail(error)
  if (!data) {
    throw new Error('Rapor durumu güncellenemedi veya yetkiniz yok.')
  }
}

export async function resolveReportsForTarget(
  targetType: ReportTargetType,
  targetId: string,
  status: 'resolved' | 'dismissed' = 'resolved',
): Promise<void> {
  if (!supabase) {
    const statusMap = demoStore.get<Record<string, ReportStatus>>('reports_status', {})
    for (const r of getMergedDemoReports()) {
      if (r.target_type === targetType && r.target_id === targetId && r.status === 'open') {
        statusMap[r.id] = status
      }
    }
    demoStore.set('reports_status', statusMap)
    return
  }

  if (!isUuid(targetId)) return
  const { error } = await supabase
    .from('reports')
    .update({ status })
    .eq('target_type', targetType)
    .eq('target_id', targetId)
    .eq('status', 'open')
  fail(error)
}
