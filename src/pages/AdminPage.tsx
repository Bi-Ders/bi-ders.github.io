import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Ban,
  BookMarked,
  BookOpen,
  Check,
  ClipboardCheck,
  Compass,
  Gamepad2,
  GraduationCap,
  Mail,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useAsync, useLockBody, usePageMeta } from '../hooks'
import {
  adminBanUser,
  adminDeleteUser,
  adminUnbanUser,
  deleteContactMessage,
  getAdminStats,
  getAllProfiles,
  getCategories,
  getContactMessages,
  getPendingForumDeletions,
  getTeacherRequests,
  purgeForumItem,
  restoreForumItem,
  reviewTeacherRequest,
  setUserRole,
} from '../services/api'
import { cn, formatDate, formatDateTime, formatRemainingBanTime, isBanActive, roleLabels } from '../lib/utils'
import type { AuthorSummary, PendingForumItem, Profile, Role } from '../types'
import { ResourceManager } from '../components/admin/ResourceManager'
import { ActivityManager } from '../components/admin/ActivityManager'
import { QuizManager } from '../components/admin/QuizManager'
import { BookManager } from '../components/admin/BookManager'
import { ContentGuide } from '../components/admin/ContentGuide'
import { Avatar, Badge, Chip, PageHeader, RoleBadge } from '../components/ui/Display'
import { Button } from '../components/ui/Button'
import { Alert, EmptyState, ErrorState, RowSkeleton, Skeleton } from '../components/ui/Feedback'

type AdminTab =
  | 'resources'
  | 'activities'
  | 'quizzes'
  | 'books'
  | 'guide'
  | 'messages'
  | 'users'
  | 'teacher-requests'
  | 'forum-moderation'

const VALID_TABS: AdminTab[] = [
  'resources',
  'activities',
  'quizzes',
  'books',
  'guide',
  'messages',
  'users',
  'teacher-requests',
  'forum-moderation',
]

/** Yalnızca `admin` rolünün görebileceği sekmeler */
const ADMIN_ONLY_TABS: AdminTab[] = ['messages', 'users', 'teacher-requests', 'forum-moderation']

export function AdminPage() {
  usePageMeta('Yönetim Paneli', 'Bi Ders! içerik ekleme, test oluşturma, oyun-etkinlik ve kitap mağazası yönetimi.')
  const { user, profile, isAdmin, isDemo } = useAuth()
  const [params, setParams] = useSearchParams()
  const [feedback, setFeedback] = useState<string | null>(null)

  const rawTab = params.get('sekme') as AdminTab | null
  const tab: AdminTab =
    rawTab && VALID_TABS.includes(rawTab) && (isAdmin || !ADMIN_ONLY_TABS.includes(rawTab))
      ? rawTab
      : 'resources'

  const setTab = (nextTab: AdminTab) => {
    const next = new URLSearchParams(params)
    next.set('sekme', nextTab)
    setParams(next, { replace: true })
    setFeedback(null)
  }

  const stats = useAsync(() => getAdminStats(), [])
  const categories = useAsync(() => getCategories(), [])
  const messages = useAsync(() => (isAdmin ? getContactMessages() : Promise.resolve([])), [isAdmin])
  const users = useAsync(() => (isAdmin ? getAllProfiles() : Promise.resolve([])), [isAdmin])
  const teacherRequests = useAsync(() => (isAdmin ? getTeacherRequests() : Promise.resolve([])), [isAdmin])
  const pendingForum = useAsync(
    () => (isAdmin ? getPendingForumDeletions() : Promise.resolve<PendingForumItem[]>([])),
    [isAdmin],
  )

  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [confirmMessageId, setConfirmMessageId] = useState<string | null>(null)
  const [confirmPurgeKey, setConfirmPurgeKey] = useState<string | null>(null)
  const [banTarget, setBanTarget] = useState<Profile | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Profile | null>(null)

  const currentAuthor: AuthorSummary = {
    id: profile?.id ?? user?.id ?? 'admin',
    full_name: profile?.full_name ?? 'Bi Ders! Editör',
    avatar_url: profile?.avatar_url ?? null,
    role: profile?.role ?? 'admin',
  }

  const handleRoleChange = async (userId: string, role: Role) => {
    setFeedback(null)
    try {
      await setUserRole(userId, role)
      users.setData((prev) =>
        prev?.map((u) =>
          u.id === userId ? { ...u, role, requested_teacher: role === 'student' ? u.requested_teacher : false } : u,
        ) ?? prev,
      )
      teacherRequests.reload()
      setFeedback(`Kullanıcı rolü "${roleLabels[role]}" olarak güncellendi.`)
    } catch (err) {
      setFeedback(`Hata: ${(err as Error).message}`)
    }
  }

  const handleTeacherReview = async (userId: string, approve: boolean) => {
    setFeedback(null)
    setBusyKey(`teacher:${userId}`)
    try {
      await reviewTeacherRequest(userId, approve)
      teacherRequests.setData((prev) => prev?.filter((u) => u.id !== userId) ?? prev)
      users.setData(
        (prev) =>
          prev?.map((u) =>
            u.id === userId ? { ...u, role: approve ? 'teacher' : u.role, requested_teacher: false } : u,
          ) ?? prev,
      )
      setFeedback(approve ? 'Öğretmenlik başvurusu onaylandı; kullanıcı artık öğretmen.' : 'Öğretmenlik başvurusu reddedildi.')
    } catch (err) {
      setFeedback(`Hata: ${(err as Error).message}`)
    } finally {
      setBusyKey(null)
    }
  }

  const handleDeleteMessage = async (messageId: string) => {
    setFeedback(null)
    setBusyKey(`message:${messageId}`)
    try {
      await deleteContactMessage(messageId)
      messages.setData((prev) => prev?.filter((m) => m.id !== messageId) ?? prev)
      setConfirmMessageId(null)
      stats.reload()
      setFeedback('Mesaj silindi.')
    } catch (err) {
      setFeedback(`Hata: ${(err as Error).message}`)
    } finally {
      setBusyKey(null)
    }
  }

  const handleForumModeration = async (item: PendingForumItem, action: 'restore' | 'purge') => {
    const key = `${item.type}:${item.id}`
    setFeedback(null)
    setBusyKey(`${action}:${key}`)
    try {
      if (action === 'restore') await restoreForumItem(item.type, item.id)
      else await purgeForumItem(item.type, item.id)
      pendingForum.setData(
        (prev) =>
          prev?.filter((p) => {
            if (p.type === item.type && p.id === item.id) return false
            // Konu kalıcı silinince ona ait bekleyen yorumlar da (cascade) kaldırılır.
            return !(action === 'purge' && item.type === 'topic' && p.type === 'reply' && p.topic_id === item.id)
          }) ?? prev,
      )
      setConfirmPurgeKey(null)
      stats.reload()
      const label = item.type === 'topic' ? 'Konu' : 'Yorum'
      setFeedback(action === 'restore' ? `${label} geri yüklendi ve forumda tekrar görünür.` : `${label} kalıcı olarak silindi.`)
    } catch (err) {
      setFeedback(`Hata: ${(err as Error).message}`)
    } finally {
      setBusyKey(null)
    }
  }

  const handleBanSubmit = async (targetUser: Profile, reason: string, durationHours: number | null) => {
    setFeedback(null)
    setBusyKey(`ban:${targetUser.id}`)
    try {
      const res = await adminBanUser(targetUser.id, reason, durationHours, user?.id)
      users.setData(
        (prev) =>
          prev?.map((u) =>
            u.id === targetUser.id
              ? {
                  ...u,
                  is_banned: res.is_banned,
                  banned_until: res.banned_until,
                  ban_reason: res.ban_reason,
                }
              : u,
          ) ?? prev,
      )
      setBanTarget(null)
      setFeedback(
        `"${targetUser.full_name ?? targetUser.email ?? 'Kullanıcı'}" hesabı kısıtlandı (${formatRemainingBanTime(res.banned_until)}).`,
      )
    } finally {
      setBusyKey(null)
    }
  }

  const handleUnbanUser = async (targetUser: Profile) => {
    setFeedback(null)
    setBusyKey(`unban:${targetUser.id}`)
    try {
      await adminUnbanUser(targetUser.id)
      users.setData(
        (prev) =>
          prev?.map((u) =>
            u.id === targetUser.id ? { ...u, is_banned: false, banned_until: null, ban_reason: null } : u,
          ) ?? prev,
      )
      setFeedback(`"${targetUser.full_name ?? targetUser.email ?? 'Kullanıcı'}" hesabının kısıtlaması kaldırıldı.`)
    } catch (err) {
      setFeedback(`Hata: ${(err as Error).message}`)
    } finally {
      setBusyKey(null)
    }
  }

  const handleDeleteUserConfirm = async (targetUser: Profile) => {
    setFeedback(null)
    setBusyKey(`delete-user:${targetUser.id}`)
    try {
      await adminDeleteUser(targetUser.id, user?.id)
      users.setData((prev) => prev?.filter((u) => u.id !== targetUser.id) ?? prev)
      teacherRequests.setData((prev) => prev?.filter((u) => u.id !== targetUser.id) ?? prev)
      setDeleteTarget(null)
      stats.reload()
      setFeedback(`"${targetUser.full_name ?? targetUser.email ?? 'Kullanıcı'}" hesabı kalıcı olarak silindi.`)
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <div>
      <PageHeader
        eyebrow={
          isDemo
            ? 'Yönetim Paneli · Demo Modu (localStorage Kalıcı)'
            : 'Yönetim Paneli · Supabase + Cloudflare R2 Canlı'
        }
        title="İçerik, modül ve mağaza yönetimi"
        description={
          isAdmin
            ? 'Ders notları, sunular, yazılılar, evraklar, iframe oyun/etkinlikler, online testler ve kitap mağazasını tek yerden yönet. Eklediğin her içerik ilgili modül sayfasında anında yayınlanır.'
            : 'Öğretmen hesabınla ders notları, sunular, etkinlikler, online testler ve kitap kayıtları oluşturabilirsin.'
        }
        actions={
          tab !== 'guide' ? (
            <Button
              type="button"
              variant="sun"
              size="sm"
              onClick={() => setTab('guide')}
              icon={<Compass className="size-4" aria-hidden />}
            >
              İçerik Ekleme Rehberi
            </Button>
          ) : undefined
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {stats.loading ? (
            Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-20 rounded-2xl" />)
          ) : stats.data ? (
            <>
              <StatTile icon={<BookOpen className="size-4" />} label="Doküman & Ders" value={stats.data.contents} />
              <StatTile icon={<Gamepad2 className="size-4" />} label="Oyun & Etkinlik" value={stats.data.activities} />
              <StatTile icon={<ClipboardCheck className="size-4" />} label="Online Test" value={stats.data.quizzes} />
              <StatTile icon={<BookMarked className="size-4" />} label="Kitaplar" value={stats.data.books} />
              <StatTile icon={<Users className="size-4" />} label="Üyeler" value={stats.data.users} />
              <StatTile
                icon={<Mail className="size-4" />}
                label="Yeni Mesaj"
                value={stats.data.newMessages}
                highlight={stats.data.newMessages > 0}
              />
            </>
          ) : null}
        </div>

        <div className="mt-6 flex flex-wrap gap-2" role="tablist" aria-label="Yönetim paneli sekmeleri">
          <Chip active={tab === 'resources'} onClick={() => setTab('resources')}>
            <BookOpen className="size-3.5" aria-hidden /> Doküman &amp; Dersler
          </Chip>
          <Chip active={tab === 'activities'} onClick={() => setTab('activities')}>
            <Gamepad2 className="size-3.5" aria-hidden /> Oyun &amp; Etkinlikler
          </Chip>
          <Chip active={tab === 'quizzes'} onClick={() => setTab('quizzes')}>
            <ClipboardCheck className="size-3.5" aria-hidden /> Online Testler
          </Chip>
          <Chip active={tab === 'books'} onClick={() => setTab('books')}>
            <BookMarked className="size-3.5" aria-hidden /> Kitap Mağazası
          </Chip>
          <Chip active={tab === 'guide'} onClick={() => setTab('guide')}>
            <Compass className="size-3.5" aria-hidden /> İçerik Ekleme Rehberi
          </Chip>
          {isAdmin && (
            <>
              <Chip active={tab === 'messages'} onClick={() => setTab('messages')}>
                <Mail className="size-3.5" aria-hidden /> Mesajlar ({messages.data?.length ?? 0})
              </Chip>
              <Chip active={tab === 'users'} onClick={() => setTab('users')}>
                <Users className="size-3.5" aria-hidden /> Kullanıcılar ({users.data?.length ?? 0})
              </Chip>
              <Chip active={tab === 'teacher-requests'} onClick={() => setTab('teacher-requests')}>
                <GraduationCap className="size-3.5" aria-hidden /> Öğretmen Talepleri ({teacherRequests.data?.length ?? 0})
              </Chip>
              <Chip active={tab === 'forum-moderation'} onClick={() => setTab('forum-moderation')}>
                <ShieldAlert className="size-3.5" aria-hidden /> Silinmesi Beklenen Forum İçerikleri (
                {pendingForum.data?.length ?? 0})
              </Chip>
            </>
          )}
        </div>
      </PageHeader>

      <section className="container-page py-10">
        {feedback && (
          <Alert tone={feedback.startsWith('Hata:') ? 'error' : 'success'} className="mb-6">
            {feedback}
          </Alert>
        )}

        {tab === 'resources' && user && (
          <ResourceManager
            categories={categories.data ?? []}
            author={currentAuthor}
            userId={user.id}
            isAdmin={isAdmin}
            onChanged={stats.reload}
          />
        )}

        {tab === 'activities' && (
          <ActivityManager
            categories={categories.data ?? []}
            author={currentAuthor}
            onChanged={stats.reload}
          />
        )}

        {tab === 'quizzes' && (
          <QuizManager
            categories={categories.data ?? []}
            author={currentAuthor}
            onChanged={stats.reload}
          />
        )}

        {tab === 'books' && user && (
          <BookManager
            categories={categories.data ?? []}
            userId={user.id}
            onChanged={stats.reload}
          />
        )}

        {tab === 'guide' && <ContentGuide onNavigateTab={(targetTab) => setTab(targetTab)} />}

        {tab === 'messages' && isAdmin && (
          <div className="card divide-y divide-line overflow-hidden">
            {messages.loading ? (
              <>
                <RowSkeleton />
                <RowSkeleton />
              </>
            ) : messages.error ? (
              <div className="p-5">
                <ErrorState message={messages.error} onRetry={messages.reload} />
              </div>
            ) : !messages.data?.length ? (
              <div className="p-6">
                <EmptyState icon={<Mail className="size-6" />} title="Gelen mesaj yok" />
              </div>
            ) : (
              messages.data.map((m) => (
                <div key={m.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-ink">
                      {m.name} <span className="font-normal text-muted">({m.email})</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={m.status === 'new' ? 'sun' : 'neutral'}>{m.status === 'new' ? 'Yeni' : 'Okundu'}</Badge>
                      <span className="text-xs text-muted">{formatDate(m.created_at)}</span>
                      {confirmMessageId === m.id ? (
                        <span className="inline-flex items-center gap-1.5 rounded-xl border border-danger/40 bg-danger-soft px-2.5 py-1">
                          <span className="text-xs font-bold text-danger">Emin misiniz?</span>
                          <Button
                            size="sm"
                            variant="danger"
                            loading={busyKey === `message:${m.id}`}
                            onClick={() => void handleDeleteMessage(m.id)}
                            className="h-7 px-2.5 text-xs"
                          >
                            Evet, Sil
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmMessageId(null)}
                            className="h-7 px-2 text-xs"
                          >
                            Vazgeç
                          </Button>
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => setConfirmMessageId(m.id)}
                          icon={<Trash2 className="size-3.5" />}
                          aria-label={`${m.name} adlı kişinin mesajını sil`}
                        >
                          Sil
                        </Button>
                      )}
                    </div>
                  </div>
                  {m.subject && <p className="mt-1 text-sm font-semibold text-ink-soft">{m.subject}</p>}
                  <p className="mt-1 text-sm text-muted">{m.message}</p>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'users' && isAdmin && (
          <div className="card divide-y divide-line overflow-hidden">
            {users.loading ? (
              <>
                <RowSkeleton />
                <RowSkeleton />
              </>
            ) : users.error ? (
              <div className="p-5">
                <ErrorState message={users.error} onRetry={users.reload} />
              </div>
            ) : !users.data?.length ? (
              <div className="p-6">
                <EmptyState icon={<Users className="size-6" />} title="Kayıtlı kullanıcı bulunamadı" />
              </div>
            ) : (
              users.data.map((u) => {
                const isSelf = u.id === user?.id
                const activelyBanned = isBanActive(u)
                const unbanBusy = busyKey === `unban:${u.id}`
                return (
                  <div key={u.id} className="flex flex-col gap-4 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <Link
                        to={`/profil/${u.id}`}
                        aria-label={`${u.full_name ?? 'İsimsiz üye'} profiline git`}
                        className="shrink-0 rounded-full transition hover:opacity-85"
                      >
                        <Avatar name={u.full_name} src={u.avatar_url} size="md" />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/profil/${u.id}`}
                            className="font-semibold text-ink hover:text-brand hover:underline"
                          >
                            {u.full_name ?? 'İsimsiz üye'}
                          </Link>
                          <RoleBadge role={u.role} />
                          {activelyBanned ? (
                            <Badge tone="danger">
                              Kısıtlı ({formatRemainingBanTime(u.banned_until)})
                            </Badge>
                          ) : (
                            <Badge tone="success">Aktif</Badge>
                          )}
                          {u.role === 'student' && u.requested_teacher && (
                            <Badge tone="sun">Öğretmenlik Talebi</Badge>
                          )}
                          {isSelf && <Badge tone="neutral">Siz</Badge>}
                        </div>

                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                          <span className="inline-flex items-center gap-1 font-medium text-ink-soft">
                            <Mail className="size-3.5 text-muted" aria-hidden />
                            {u.email ?? 'E-posta bilgisi yok'}
                          </span>
                          {u.username && <span>· @{u.username}</span>}
                          {u.school && <span>· {u.school}</span>}
                          {u.grade && <span>· {u.grade}</span>}
                          <span>· Kayıt: {formatDate(u.created_at)}</span>
                        </p>

                        {activelyBanned && (
                          <p className="mt-1.5 rounded-lg border border-danger/30 bg-danger-soft/60 px-2.5 py-1 text-xs text-danger dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-300">
                            <strong>Kısıtlama sebebi:</strong> {u.ban_reason?.trim() || 'Belirtilmedi'}
                            {u.banned_until ? ` · Bitiş: ${formatDateTime(u.banned_until)}` : ' · Süresiz'}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end">
                      <label className="sr-only" htmlFor={`role-${u.id}`}>
                        Rol seç
                      </label>
                      <select
                        id={`role-${u.id}`}
                        value={u.role}
                        disabled={isSelf}
                        onChange={(e) => void handleRoleChange(u.id, e.target.value as Role)}
                        className="h-9 rounded-xl border border-line-strong bg-card px-2.5 text-xs font-semibold text-ink disabled:opacity-50 dark:bg-[#0d1838]"
                      >
                        <option value="student">Öğrenci</option>
                        <option value="teacher">Öğretmen</option>
                        <option value="admin">Yönetici</option>
                      </select>

                      {!isSelf && (
                        <>
                          {activelyBanned ? (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={unbanBusy}
                                onClick={() => void handleUnbanUser(u)}
                                icon={<ShieldCheck className="size-3.5" aria-hidden />}
                              >
                                Kısıtlamayı Kaldır
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={unbanBusy}
                                onClick={() => setBanTarget(u)}
                                icon={<Ban className="size-3.5" aria-hidden />}
                              >
                                Kısıtla (Banla)
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setBanTarget(u)}
                              icon={<Ban className="size-3.5 text-danger" aria-hidden />}
                            >
                              Kısıtla (Banla)
                            </Button>
                          )}

                          <Button
                            size="sm"
                            variant="danger"
                            disabled={unbanBusy}
                            onClick={() => setDeleteTarget(u)}
                            icon={<Trash2 className="size-3.5" aria-hidden />}
                          >
                            Hesabı Sil
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}

        {tab === 'teacher-requests' && isAdmin && (
          <div className="card divide-y divide-line overflow-hidden">
            {teacherRequests.loading ? (
              <>
                <RowSkeleton />
                <RowSkeleton />
              </>
            ) : teacherRequests.error ? (
              <div className="p-5">
                <ErrorState message={teacherRequests.error} onRetry={teacherRequests.reload} />
              </div>
            ) : !teacherRequests.data?.length ? (
              <div className="p-6">
                <EmptyState
                  icon={<GraduationCap className="size-6" />}
                  title="Bekleyen öğretmen talebi yok"
                  description="Profilinde öğretmen hesabı talep eden üyeler burada listelenir."
                />
              </div>
            ) : (
              teacherRequests.data.map((u) => {
                const busy = busyKey === `teacher:${u.id}`
                return (
                  <div key={u.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                    <div className="flex items-center gap-3">
                      <Link
                        to={`/profil/${u.id}`}
                        aria-label={`${u.full_name ?? 'İsimsiz üye'} profiline git`}
                        className="shrink-0 rounded-full transition hover:opacity-85"
                      >
                        <Avatar name={u.full_name} src={u.avatar_url} size="sm" />
                      </Link>
                      <div>
                        <Link
                          to={`/profil/${u.id}`}
                          className="font-semibold text-ink hover:text-brand hover:underline"
                        >
                          {u.full_name ?? 'İsimsiz üye'}
                        </Link>
                        <dl className="mt-0.5 grid gap-x-4 text-xs text-muted sm:grid-cols-[auto_auto]">
                          <div>
                            <dt className="inline font-semibold text-ink-soft">Okul: </dt>
                            <dd className="inline">{u.school || 'Belirtilmemiş'}</dd>
                          </div>
                          <div>
                            <dt className="inline font-semibold text-ink-soft">Branş: </dt>
                            <dd className="inline">{u.grade || 'Belirtilmemiş'}</dd>
                          </div>
                        </dl>
                        <p className="mt-0.5 text-[11px] text-muted">
                          {u.username ? `@${u.username} · ` : ''}Kayıt: {formatDate(u.created_at)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        loading={busy}
                        onClick={() => void handleTeacherReview(u.id, true)}
                        icon={<Check className="size-3.5" />}
                      >
                        Onayla
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        onClick={() => void handleTeacherReview(u.id, false)}
                        icon={<X className="size-3.5" />}
                      >
                        Reddet
                      </Button>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}

        {tab === 'forum-moderation' && isAdmin && (
          <div className="space-y-4">
            <Alert tone="info">
              Öğretmenlerin forumda sildiği konu ve yorumlar kalıcı silinmez; kullanıcılardan gizlenir ve burada onayını
              bekler. “Kalıcı Sil” kaydı veritabanından tamamen kaldırır, “Geri Yükle” forumda tekrar görünür yapar.
            </Alert>
            <div className="card divide-y divide-line overflow-hidden">
              {pendingForum.loading ? (
                <>
                  <RowSkeleton />
                  <RowSkeleton />
                </>
              ) : pendingForum.error ? (
                <div className="p-5">
                  <ErrorState message={pendingForum.error} onRetry={pendingForum.reload} />
                </div>
              ) : !pendingForum.data?.length ? (
                <div className="p-6">
                  <EmptyState icon={<ShieldAlert className="size-6" />} title="Silinmesi beklenen forum içeriği yok" />
                </div>
              ) : (
                pendingForum.data.map((item) => {
                  const key = `${item.type}:${item.id}`
                  const anyBusy = busyKey === `restore:${key}` || busyKey === `purge:${key}`
                  return (
                    <div key={key} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={item.type === 'topic' ? 'sun' : 'neutral'}>
                              {item.type === 'topic' ? 'Konu' : 'Yorum'}
                            </Badge>
                            <Link
                              to={`/forum/${item.topic_id}`}
                              className="truncate font-semibold text-ink hover:underline"
                            >
                              {item.type === 'reply' ? `↳ ${item.title}` : item.title}
                            </Link>
                          </div>
                          <p className="mt-1 line-clamp-3 text-sm whitespace-pre-line text-muted">{item.body}</p>
                          <p className="mt-2 text-xs text-muted">
                            Yazan: <span className="font-semibold text-ink-soft">{item.author?.full_name ?? 'Üye'}</span>
                            {' · '}Silme talebi:{' '}
                            <span className="font-semibold text-ink-soft">{item.requested_by?.full_name ?? 'Öğretmen'}</span>
                            {' · '}
                            {formatDate(item.deletion_requested_at)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={busyKey === `restore:${key}`}
                            disabled={anyBusy}
                            onClick={() => void handleForumModeration(item, 'restore')}
                            icon={<RotateCcw className="size-3.5" />}
                          >
                            Geri Yükle
                          </Button>
                          {confirmPurgeKey === key ? (
                            <span className="inline-flex items-center gap-1.5 rounded-xl border border-danger/40 bg-danger-soft px-2.5 py-1">
                              <span className="text-xs font-bold text-danger">
                                {item.type === 'topic' ? 'Konu ve tüm yorumları silinecek. Emin misiniz?' : 'Emin misiniz?'}
                              </span>
                              <Button
                                size="sm"
                                variant="danger"
                                loading={busyKey === `purge:${key}`}
                                onClick={() => void handleForumModeration(item, 'purge')}
                                className="h-7 px-2.5 text-xs"
                              >
                                Evet, Sil
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => setConfirmPurgeKey(null)}
                                className="h-7 px-2 text-xs"
                              >
                                Vazgeç
                              </Button>
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="danger"
                              disabled={anyBusy}
                              onClick={() => setConfirmPurgeKey(key)}
                              icon={<Trash2 className="size-3.5" />}
                            >
                              Kalıcı Sil
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}
      </section>

      {banTarget && (
        <BanUserModal
          target={banTarget}
          busy={busyKey === `ban:${banTarget.id}`}
          onClose={() => {
            if (busyKey !== `ban:${banTarget.id}`) setBanTarget(null)
          }}
          onSubmit={(reason, durationHours) => handleBanSubmit(banTarget, reason, durationHours)}
        />
      )}

      {deleteTarget && (
        <DeleteUserModal
          target={deleteTarget}
          busy={busyKey === `delete-user:${deleteTarget.id}`}
          onClose={() => {
            if (busyKey !== `delete-user:${deleteTarget.id}`) setDeleteTarget(null)
          }}
          onConfirm={() => handleDeleteUserConfirm(deleteTarget)}
        />
      )}
    </div>
  )
}

const BAN_DURATION_OPTIONS: Array<{ label: string; hours: number | null }> = [
  { label: '24 Saat', hours: 24 },
  { label: '3 Gün', hours: 72 },
  { label: '7 Gün', hours: 168 },
  { label: '30 Gün', hours: 720 },
  { label: 'Süresiz', hours: null },
]

function BanUserModal({
  target,
  busy,
  onClose,
  onSubmit,
}: {
  target: Profile
  busy: boolean
  onClose: () => void
  onSubmit: (reason: string, durationHours: number | null) => Promise<void>
}) {
  useLockBody(true)
  const [reason, setReason] = useState(target.ban_reason ?? '')
  const [durationHours, setDurationHours] = useState<number | null>(168)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    const cleanReason = reason.trim()
    if (cleanReason.length < 3) {
      setError('Lütfen kısıtlama sebebini en az 3 karakter olacak şekilde yazın.')
      return
    }
    try {
      await onSubmit(cleanReason, durationHours)
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 animate-fade-in bg-[#091129]/60 backdrop-blur-[2px] dark:bg-[#050a1a]/80"
        onClick={() => !busy && onClose()}
        aria-hidden
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ban-user-title"
        className="relative max-h-[92dvh] w-full max-w-lg animate-pop-in overflow-y-auto rounded-t-3xl border border-danger/35 bg-paper p-6 shadow-[var(--shadow-pop)] sm:rounded-3xl sm:p-7"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          aria-label="Kapat"
          className="absolute top-4 right-4 grid size-9 place-items-center rounded-xl text-muted hover:bg-ink/5 hover:text-ink disabled:opacity-50 dark:hover:bg-white/10"
        >
          <X className="size-5" />
        </button>

        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-danger text-white">
            <Ban className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 pr-8">
            <p className="text-xs font-extrabold tracking-wider text-danger uppercase">Kullanıcı Kısıtlama</p>
            <h2 id="ban-user-title" className="truncate text-xl font-extrabold text-ink">
              {target.full_name ?? 'İsimsiz üye'}
            </h2>
          </div>
        </div>

        <p className="mt-2 text-xs text-muted">
          {target.email ? `${target.email} · ` : ''}Kısıtlanan kullanıcı hesabına giriş yaptığında sebep ve kalan süre
          bilgisini içeren kırmızı uyarı ekranıyla bilgilendirilir.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <span className="label">Kısıtlama Süresi</span>
            <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-5" role="radiogroup" aria-label="Kısıtlama süresi">
              {BAN_DURATION_OPTIONS.map((opt) => {
                const selected = durationHours === opt.hours
                return (
                  <button
                    key={opt.label}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={busy}
                    onClick={() => setDurationHours(opt.hours)}
                    className={cn(
                      'rounded-xl border px-3 py-2 text-xs font-bold transition',
                      selected
                        ? 'border-danger bg-danger text-white shadow-xs'
                        : 'border-line-strong bg-card text-ink-soft hover:border-danger/50 hover:text-ink',
                    )}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <label htmlFor="ban-reason" className="label">
              Kısıtlama Sebebi <span className="text-danger" aria-hidden>*</span>
            </label>
            <textarea
              id="ban-reason"
              rows={3}
              required
              maxLength={500}
              disabled={busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Örn: Topluluk kurallarına aykırı paylaşım / spam içerik…"
              className="input resize-y"
            />
          </div>

          {error && <Alert tone="error">{error}</Alert>}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
              Vazgeç
            </Button>
            <Button type="submit" variant="danger" loading={busy} icon={<Ban className="size-4" aria-hidden />}>
              Kısıtlamayı Uygula
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

function DeleteUserModal({
  target,
  busy,
  onClose,
  onConfirm,
}: {
  target: Profile
  busy: boolean
  onClose: () => void
  onConfirm: () => Promise<void>
}) {
  useLockBody(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const handleConfirm = async () => {
    setError(null)
    try {
      await onConfirm()
    } catch (err) {
      setError((err as Error).message)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 animate-fade-in bg-[#091129]/60 backdrop-blur-[2px] dark:bg-[#050a1a]/80"
        onClick={() => !busy && onClose()}
        aria-hidden
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-user-title"
        aria-describedby="delete-user-desc"
        className="relative w-full max-w-md animate-pop-in rounded-t-3xl border-2 border-danger/50 bg-paper p-6 shadow-[var(--shadow-pop)] sm:rounded-3xl sm:p-7"
      >
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-danger text-white">
            <AlertTriangle className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="delete-user-title" className="text-xl font-extrabold text-ink">
              Hesabı Kalıcı Olarak Sil
            </h2>
            <p id="delete-user-desc" className="mt-2 text-sm leading-relaxed text-ink-soft">
              <strong className="text-ink">{target.full_name ?? 'İsimsiz üye'}</strong>
              {target.email ? ` (${target.email})` : ''} adlı kullanıcının hesabını ve bağlı tüm profil verilerini{' '}
              <strong className="text-danger">kalıcı olarak silmek</strong> üzeresiniz. Bu işlem geri alınamaz.
            </p>
          </div>
        </div>

        {error && (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        )}

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Vazgeç
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={busy}
            onClick={() => void handleConfirm()}
            icon={<Trash2 className="size-4" aria-hidden />}
          >
            Evet, Hesabı Sil
          </Button>
        </div>
      </div>
    </div>
  )
}

function StatTile({ icon, label, value, highlight }: { icon: React.ReactNode; label: string; value: number; highlight?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${highlight ? 'border-ink bg-sun-soft dark:border-sun/60 dark:bg-[#1e3168]' : 'border-line bg-card'}`}>
      <div className="flex items-center gap-2 text-xs font-semibold text-muted">
        <span className="text-brand dark:text-sun" aria-hidden>
          {icon}
        </span>
        {label}
      </div>
      <p className="mt-1 font-display text-2xl font-extrabold text-ink">{value}</p>
    </div>
  )
}
