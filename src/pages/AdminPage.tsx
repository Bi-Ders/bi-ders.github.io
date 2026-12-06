import { useCallback, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Ban,
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Compass,
  ExternalLink,
  Flag,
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
import { useAsync, useDismiss, useLockBody, usePageMeta } from '../hooks'
import {
  adminBanUser,
  adminDeleteUser,
  adminUnbanUser,
  deleteContactMessage,
  deleteForumReply,
  deleteForumTopic,
  getAdminStats,
  getAllProfiles,
  getCategories,
  getContactMessages,
  getPendingForumDeletions,
  getReports,
  getTeacherRequests,
  purgeForumItem,
  resolveReportsForTarget,
  restoreForumItem,
  reviewTeacherRequest,
  setUserRole,
  updateReportStatus,
} from '../services/api'
import { cn, formatDate, formatDateTime, formatRemainingBanTime, isBanActive, roleLabels } from '../lib/utils'
import type { AuthorSummary, ContentReport, PendingForumItem, Profile, ReportStatus, Role } from '../types'
import { ResourceManager } from '../components/admin/ResourceManager'
import { ActivityManager } from '../components/admin/ActivityManager'
import { QuizManager } from '../components/admin/QuizManager'
import { BookManager } from '../components/admin/BookManager'
import { ContentGuide } from '../components/admin/ContentGuide'
import { Avatar, Badge, Chip, RoleBadge } from '../components/ui/Display'
import { Button } from '../components/ui/Button'
import { Alert, EmptyState, ErrorState, RowSkeleton, Skeleton } from '../components/ui/Feedback'

type AdminTab =
  | 'resources'
  | 'activities'
  | 'quizzes'
  | 'books'
  | 'guide'
  | 'users'
  | 'reports'
  | 'teacher-requests'
  | 'forum-moderation'
  | 'messages'

const VALID_TABS: AdminTab[] = [
  'resources',
  'activities',
  'quizzes',
  'books',
  'guide',
  'users',
  'reports',
  'teacher-requests',
  'forum-moderation',
  'messages',
]

/** Yalnızca `admin` rolünün görebileceği bölümler */
const ADMIN_ONLY_TABS: AdminTab[] = ['users', 'reports', 'teacher-requests', 'forum-moderation', 'messages']

type AdminSectionMeta = {
  id: AdminTab
  label: string
  subtitle: string
  group: 'content' | 'moderation'
  icon: ReactNode
  badgeCount?: number
  badgeHighlight?: boolean
}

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
  const reports = useAsync(
    () => (isAdmin ? getReports() : Promise.resolve<ContentReport[]>([])),
    [isAdmin],
  )

  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [confirmMessageId, setConfirmMessageId] = useState<string | null>(null)
  const [confirmPurgeKey, setConfirmPurgeKey] = useState<string | null>(null)
  const [confirmReportDeleteId, setConfirmReportDeleteId] = useState<string | null>(null)
  const [reportFilter, setReportFilter] = useState<'all' | ReportStatus>('all')
  const [banTarget, setBanTarget] = useState<Profile | null>(null)
  const [banSourceReportId, setBanSourceReportId] = useState<string | null>(null)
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
      if (banSourceReportId) {
        await updateReportStatus(banSourceReportId, 'resolved').catch(() => undefined)
        reports.setData((prev) =>
          prev?.map((r) => (r.id === banSourceReportId ? { ...r, status: 'resolved' } : r)) ?? prev,
        )
        stats.reload()
      }
      setBanTarget(null)
      setBanSourceReportId(null)
      setFeedback(
        `"${targetUser.full_name ?? targetUser.email ?? 'Kullanıcı'}" hesabı kısıtlandı (${formatRemainingBanTime(res.banned_until)}).`,
      )
    } finally {
      setBusyKey(null)
    }
  }

  const handleReportStatusChange = async (rep: ContentReport, nextStatus: 'resolved' | 'dismissed') => {
    setFeedback(null)
    setBusyKey(`report-status:${rep.id}`)
    try {
      await updateReportStatus(rep.id, nextStatus)
      reports.setData((prev) => prev?.map((r) => (r.id === rep.id ? { ...r, status: nextStatus } : r)) ?? prev)
      stats.reload()
      setFeedback(nextStatus === 'dismissed' ? 'Rapor kapatıldı / reddedildi.' : 'Rapor çözüldü olarak işaretlendi.')
    } catch (err) {
      setFeedback(`Hata: ${(err as Error).message}`)
    } finally {
      setBusyKey(null)
    }
  }

  const handleReportDeleteContent = async (rep: ContentReport) => {
    setFeedback(null)
    setBusyKey(`report-del:${rep.id}`)
    try {
      if (rep.target_preview?.exists !== false) {
        if (rep.target_type === 'forum_post') {
          await deleteForumTopic(rep.target_id)
        } else {
          await deleteForumReply(rep.target_id)
        }
      }
      await resolveReportsForTarget(rep.target_type, rep.target_id, 'resolved').catch(() => undefined)
      if (rep.status === 'open') {
        await updateReportStatus(rep.id, 'resolved').catch(() => undefined)
      }
      reports.setData((prev) =>
        prev?.map((r) => {
          const sameTarget = r.target_type === rep.target_type && r.target_id === rep.target_id
          const removedPostChild =
            rep.target_type === 'forum_post' && r.target_preview?.topic_id === rep.target_id
          if (!sameTarget && !removedPostChild && r.id !== rep.id) return r
          return {
            ...r,
            status: sameTarget || r.id === rep.id ? 'resolved' : r.status,
            target_preview: r.target_preview
              ? { ...r.target_preview, exists: false, topic_id: null }
              : null,
          }
        }) ?? prev,
      )
      setConfirmReportDeleteId(null)
      stats.reload()
      setFeedback(
        rep.target_type === 'forum_post'
          ? 'Şikayet edilen forum gönderisi silindi ve rapor çözüldü olarak işaretlendi.'
          : 'Şikayet edilen yorum silindi ve rapor çözüldü olarak işaretlendi.',
      )
    } catch (err) {
      setFeedback(`Hata: ${(err as Error).message}`)
    } finally {
      setBusyKey(null)
    }
  }

  const handleOpenBanFromReport = (rep: ContentReport) => {
    const targetId = rep.target_user_id
    if (!targetId) return
    if (targetId === user?.id) {
      setFeedback('Hata: Yönetici kendi hesabını kısıtlayamaz.')
      return
    }
    const existingProfile = users.data?.find((u) => u.id === targetId)
    const fallbackProfile: Profile = existingProfile ?? {
      id: targetId,
      full_name: rep.target_user?.full_name ?? 'Üye',
      username: null,
      avatar_url: rep.target_user?.avatar_url ?? null,
      bio: null,
      school: null,
      grade: null,
      role: rep.target_user?.role ?? 'student',
      ban_reason: rep.reason,
      created_at: rep.created_at,
    }
    setBanSourceReportId(rep.id)
    setBanTarget({
      ...fallbackProfile,
      ban_reason: fallbackProfile.ban_reason || rep.reason,
    })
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

  const openReportCount =
    reports.data?.filter((r) => r.status === 'open').length ?? stats.data?.openReports ?? 0

  const sections: AdminSectionMeta[] = [
    {
      id: 'resources',
      label: 'İçerik Ekleme (Doküman & Dersler)',
      subtitle: 'Ders notu, sunu, yazılı, sınav ve konu anlatımı',
      group: 'content',
      icon: <BookOpen className="size-4" aria-hidden />,
      badgeCount: stats.data?.contents,
    },
    {
      id: 'activities',
      label: 'Oyun & Etkinlikler',
      subtitle: 'Güvenli iframe oyun ve simülasyonlar',
      group: 'content',
      icon: <Gamepad2 className="size-4" aria-hidden />,
      badgeCount: stats.data?.activities,
    },
    {
      id: 'quizzes',
      label: 'Online Testler',
      subtitle: 'Çoktan seçmeli süreli test motoru',
      group: 'content',
      icon: <ClipboardCheck className="size-4" aria-hidden />,
      badgeCount: stats.data?.quizzes,
    },
    {
      id: 'books',
      label: 'Kitap Mağazası',
      subtitle: 'Kaynak kitaplar, kapak ve örnek PDF yönetimi',
      group: 'content',
      icon: <BookMarked className="size-4" aria-hidden />,
      badgeCount: stats.data?.books,
    },
    {
      id: 'guide',
      label: 'İçerik Ekleme Rehberi',
      subtitle: 'Adım adım materyal yayınlama kılavuzu',
      group: 'content',
      icon: <Compass className="size-4" aria-hidden />,
    },
    ...(isAdmin
      ? ([
          {
            id: 'users',
            label: 'Kullanıcılar',
            subtitle: 'Üye rolleri, kısıtlama (ban) ve hesap yönetimi',
            group: 'moderation',
            icon: <Users className="size-4" aria-hidden />,
            badgeCount: users.data?.length ?? stats.data?.users,
          },
          {
            id: 'reports',
            label: 'Raporlar',
            subtitle: 'Üyelerden gelen forum gönderi ve yorum şikayetleri',
            group: 'moderation',
            icon: <Flag className="size-4" aria-hidden />,
            badgeCount: openReportCount,
            badgeHighlight: openReportCount > 0,
          },
          {
            id: 'teacher-requests',
            label: 'Öğretmen Talepleri',
            subtitle: 'Onay bekleyen öğretmenlik başvuruları',
            group: 'moderation',
            icon: <GraduationCap className="size-4" aria-hidden />,
            badgeCount: teacherRequests.data?.length ?? 0,
            badgeHighlight: (teacherRequests.data?.length ?? 0) > 0,
          },
          {
            id: 'forum-moderation',
            label: 'Bekleyen Forum Silmeleri',
            subtitle: 'Öğretmenlerin sildiği konu ve yorum onayları',
            group: 'moderation',
            icon: <ShieldAlert className="size-4" aria-hidden />,
            badgeCount: pendingForum.data?.length ?? 0,
            badgeHighlight: (pendingForum.data?.length ?? 0) > 0,
          },
          {
            id: 'messages',
            label: 'İletişim Mesajları',
            subtitle: 'İletişim formundan gelen mesajlar',
            group: 'moderation',
            icon: <Mail className="size-4" aria-hidden />,
            badgeCount: messages.data?.length ?? stats.data?.newMessages ?? 0,
            badgeHighlight: (stats.data?.newMessages ?? 0) > 0,
          },
        ] satisfies AdminSectionMeta[])
      : []),
  ]

  return (
    <div className="overflow-x-clip">
      <header className="relative z-20 border-b border-line bg-paper-deep/60">
        <div className="container-page py-3.5 sm:py-6 md:py-9">
          <div className="flex items-start justify-between gap-2.5 sm:items-end sm:gap-4">
            <div className="min-w-0 max-w-2xl">
              <p className="eyebrow text-[10px] sm:text-xs">
                {isDemo
                  ? 'Yönetim Paneli · Demo Modu'
                  : 'Yönetim Paneli · Supabase + R2 Canlı'}
              </p>
              <h1 className="mt-0.5 text-lg leading-snug font-extrabold break-words text-ink sm:text-2xl md:text-3xl">
                İçerik, modül ve mağaza yönetimi
              </h1>
              <p className="mt-1.5 hidden text-sm leading-relaxed text-muted md:block">
                {isAdmin
                  ? 'Ders notları, sunular, yazılılar, evraklar, iframe oyun/etkinlikler, online testler, kitap mağazası ve üye moderasyonunu tek yerden yönet.'
                  : 'Öğretmen hesabınla ders notları, sunular, etkinlikler, online testler ve kitap kayıtları oluşturabilirsin.'}
              </p>
            </div>

            {tab !== 'guide' && (
              <Button
                type="button"
                variant="sun"
                size="sm"
                onClick={() => setTab('guide')}
                icon={<Compass className="size-3.5 sm:size-4" aria-hidden />}
                className="shrink-0 max-sm:h-8 max-sm:px-2.5 max-sm:text-xs"
              >
                <span className="sm:hidden">Rehber</span>
                <span className="hidden sm:inline">İçerik Ekleme Rehberi</span>
              </Button>
            )}
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1.5 sm:mt-5 sm:gap-2.5 lg:grid-cols-6">
            {stats.loading ? (
              Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-12 rounded-xl md:h-20 md:rounded-2xl" />
              ))
            ) : stats.data ? (
              <>
                <StatTile icon={<BookOpen className="size-4" />} label="Doküman & Ders" value={stats.data.contents} />
                <StatTile icon={<Gamepad2 className="size-4" />} label="Oyun & Etkinlik" value={stats.data.activities} />
                <StatTile icon={<ClipboardCheck className="size-4" />} label="Online Test" value={stats.data.quizzes} />
                <StatTile icon={<BookMarked className="size-4" />} label="Kitaplar" value={stats.data.books} />
                <StatTile icon={<Users className="size-4" />} label="Üyeler" value={stats.data.users} />
                {isAdmin && openReportCount > 0 ? (
                  <StatTile
                    icon={<Flag className="size-4" />}
                    label="Açık Rapor"
                    value={openReportCount}
                    highlight
                  />
                ) : (
                  <StatTile
                    icon={<Mail className="size-4" />}
                    label="Yeni Mesaj"
                    value={stats.data.newMessages}
                    highlight={stats.data.newMessages > 0}
                  />
                )}
              </>
            ) : null}
          </div>

          {/* Butona yapışık (anchored) bölüm geçiş menüsü */}
          <div className="mt-2.5 sm:mt-4 md:mt-5">
            <AdminSectionPopover sections={sections} value={tab} onChange={setTab} />
          </div>
        </div>
      </header>

      <section className="container-page py-4 sm:py-6 md:py-9">
        {feedback && (
          <Alert tone={feedback.startsWith('Hata:') ? 'error' : 'success'} className="mb-4 md:mb-6">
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
              <div className="p-4 sm:p-5">
                <ErrorState message={messages.error} onRetry={messages.reload} />
              </div>
            ) : !messages.data?.length ? (
              <div className="p-5 sm:p-6">
                <EmptyState icon={<Mail className="size-6" />} title="Gelen mesaj yok" />
              </div>
            ) : (
              messages.data.map((m) => (
                <div key={m.id} className="px-4 py-4 sm:px-5">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="min-w-0 font-semibold break-words text-ink">
                      {m.name} <span className="font-normal break-all text-muted">({m.email})</span>
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={m.status === 'new' ? 'sun' : 'neutral'}>{m.status === 'new' ? 'Yeni' : 'Okundu'}</Badge>
                      <span className="text-xs text-muted">{formatDate(m.created_at)}</span>
                      {confirmMessageId === m.id ? (
                        <span className="flex flex-wrap items-center gap-1.5 rounded-xl border border-danger/40 bg-danger-soft px-2.5 py-1.5">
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
                  {m.subject && <p className="mt-1.5 text-sm font-semibold break-words text-ink-soft">{m.subject}</p>}
                  <p className="mt-1 text-sm break-words whitespace-pre-line text-muted">{m.message}</p>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'reports' && isAdmin && (
          <div className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-extrabold text-ink">
                  Şikayet ve İçerik Raporları ({reports.data?.length ?? 0})
                </h2>
                <p className="text-xs text-muted">
                  Üyelerin forum gönderileri ve yorumları için ilettiği bildirimleri inceleyin ve hızlıca işlem yapın.
                </p>
              </div>
              <div className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible sm:pb-0 [&::-webkit-scrollbar]:hidden">
                <Chip active={reportFilter === 'all'} onClick={() => setReportFilter('all')}>
                  Tümü ({reports.data?.length ?? 0})
                </Chip>
                <Chip active={reportFilter === 'open'} onClick={() => setReportFilter('open')}>
                  Açık ({openReportCount})
                </Chip>
                <Chip active={reportFilter === 'resolved'} onClick={() => setReportFilter('resolved')}>
                  Çözülenler ({reports.data?.filter((r) => r.status === 'resolved').length ?? 0})
                </Chip>
                <Chip active={reportFilter === 'dismissed'} onClick={() => setReportFilter('dismissed')}>
                  Reddedilenler ({reports.data?.filter((r) => r.status === 'dismissed').length ?? 0})
                </Chip>
              </div>
            </div>

            <div className="card divide-y divide-line overflow-hidden">
              {reports.loading ? (
                <>
                  <RowSkeleton />
                  <RowSkeleton />
                </>
              ) : reports.error ? (
                <div className="p-4 sm:p-5">
                  <ErrorState message={reports.error} onRetry={reports.reload} />
                </div>
              ) : (() => {
                  const filteredReports = (reports.data ?? []).filter(
                    (r) => reportFilter === 'all' || r.status === reportFilter,
                  )
                  if (!filteredReports.length) {
                    return (
                      <div className="p-5 sm:p-6">
                        <EmptyState
                          icon={<Flag className="size-6" />}
                          title="Bu filtrede şikayet veya rapor yok"
                          description="Forum gönderi ve yorumlarından bildirilen içerikler burada listelenir."
                        />
                      </div>
                    )
                  }
                  return filteredReports.map((rep) => {
                    const statusBusy = busyKey === `report-status:${rep.id}`
                    const delBusy = busyKey === `report-del:${rep.id}`
                    const anyBusy = statusBusy || delBusy
                    const contentExists = rep.target_preview?.exists !== false
                    const targetHref = rep.target_preview?.topic_id
                      ? rep.target_type === 'forum_comment'
                        ? `/forum/${rep.target_preview.topic_id}#yorum-${rep.target_id}`
                        : `/forum/${rep.target_preview.topic_id}`
                      : null
                    const targetUserIsSelf = Boolean(rep.target_user_id && rep.target_user_id === user?.id)

                    return (
                      <div key={rep.id} className="space-y-3.5 px-4 py-4 sm:px-5 sm:py-5">
                        {/* Üst satır: durum, tür ve tarih */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              tone={
                                rep.status === 'open'
                                  ? 'danger'
                                  : rep.status === 'resolved'
                                    ? 'success'
                                    : 'neutral'
                              }
                            >
                              {rep.status === 'open'
                                ? 'Açık Rapor'
                                : rep.status === 'resolved'
                                  ? 'Çözüldü'
                                  : 'Reddedildi'}
                            </Badge>
                            <Badge tone="brand">
                              {rep.target_type === 'forum_post' ? 'Forum Gönderisi' : 'Forum Yorumu'}
                            </Badge>
                            {!contentExists && <Badge tone="neutral">İçerik Silinmiş</Badge>}
                          </div>
                          <span className="text-xs text-muted">{formatDateTime(rep.created_at)}</span>
                        </div>

                        {/* Şikayet sebebi */}
                        <div className="rounded-xl border border-danger/30 bg-danger-soft/45 px-3.5 py-2.5 dark:border-red-500/35 dark:bg-red-950/35">
                          <p className="text-[11px] font-extrabold tracking-wider text-danger uppercase dark:text-red-300">
                            Şikayet Sebebi
                          </p>
                          <p className="mt-0.5 text-sm font-semibold break-words whitespace-pre-line text-ink">
                            {rep.reason}
                          </p>
                        </div>

                        {/* Şikayet edilen içerik özeti */}
                        {rep.target_preview && (
                          <div className="rounded-xl border border-line bg-paper/75 p-3.5 dark:bg-[#0d1838]/75">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="min-w-0 text-xs font-extrabold text-ink">
                                {rep.target_preview.title}
                              </p>
                              {targetHref && contentExists && (
                                <Link
                                  to={targetHref}
                                  className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-brand hover:underline dark:text-sun"
                                >
                                  İçeriğe Git <ExternalLink className="size-3" aria-hidden />
                                </Link>
                              )}
                            </div>
                            <p className="mt-1 line-clamp-3 text-xs leading-relaxed break-words whitespace-pre-line text-muted">
                              {rep.target_preview.excerpt}
                            </p>
                          </div>
                        )}

                        {/* Şikayet eden & edilen kullanıcılar + Hızlı Aksiyonlar */}
                        <div className="flex flex-col gap-3 pt-0.5 lg:flex-row lg:items-center lg:justify-between">
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="font-semibold text-muted">Şikayet eden:</span>
                              <Link
                                to={`/profil/${rep.reporter_id}`}
                                className="inline-flex min-w-0 items-center gap-1.5 font-bold text-ink hover:text-brand hover:underline"
                              >
                                <Avatar
                                  name={rep.reporter?.full_name}
                                  src={rep.reporter?.avatar_url}
                                  size="sm"
                                  className="size-6 text-[10px]"
                                />
                                <span className="truncate">{rep.reporter?.full_name ?? 'Üye'}</span>
                              </Link>
                            </div>

                            <div className="flex min-w-0 items-center gap-2">
                              <span className="font-semibold text-muted">İçerik sahibi:</span>
                              {rep.target_user_id ? (
                                <Link
                                  to={`/profil/${rep.target_user_id}`}
                                  className="inline-flex min-w-0 items-center gap-1.5 font-bold text-ink hover:text-brand hover:underline"
                                >
                                  <Avatar
                                    name={rep.target_user?.full_name}
                                    src={rep.target_user?.avatar_url}
                                    size="sm"
                                    className="size-6 text-[10px]"
                                  />
                                  <span className="truncate">{rep.target_user?.full_name ?? 'Üye'}</span>
                                </Link>
                              ) : (
                                <span className="text-muted">Bilinmiyor</span>
                              )}
                              {rep.target_user?.role && <RoleBadge role={rep.target_user.role} />}
                            </div>
                          </div>

                          {/* Hızlı Aksiyonlar */}
                          <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
                            {contentExists &&
                              (confirmReportDeleteId === rep.id ? (
                                <span className="flex flex-wrap items-center gap-1.5 rounded-xl border border-danger/40 bg-danger-soft px-2.5 py-1.5">
                                  <span className="text-xs font-bold text-danger">İçerik silinsin mi?</span>
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    loading={delBusy}
                                    onClick={() => void handleReportDeleteContent(rep)}
                                    className="h-7 px-2.5 text-xs"
                                  >
                                    Evet, Sil
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    disabled={delBusy}
                                    onClick={() => setConfirmReportDeleteId(null)}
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
                                  onClick={() => setConfirmReportDeleteId(rep.id)}
                                  icon={<Trash2 className="size-3.5" aria-hidden />}
                                >
                                  İçeriği Sil
                                </Button>
                              ))}

                            {rep.target_user_id && !targetUserIsSelf && (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={anyBusy}
                                onClick={() => handleOpenBanFromReport(rep)}
                                icon={<Ban className="size-3.5 text-danger" aria-hidden />}
                              >
                                Kullanıcıyı Kısıtla
                              </Button>
                            )}

                            {rep.status === 'open' && (
                              <>
                                {!contentExists && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    loading={statusBusy}
                                    disabled={anyBusy}
                                    onClick={() => void handleReportStatusChange(rep, 'resolved')}
                                    icon={<CheckCircle2 className="size-3.5 text-success" aria-hidden />}
                                  >
                                    Çözüldü
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  loading={statusBusy}
                                  disabled={anyBusy}
                                  onClick={() => void handleReportStatusChange(rep, 'dismissed')}
                                  icon={<X className="size-3.5" aria-hidden />}
                                >
                                  Kapat / Reddet
                                </Button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })
                })()}
            </div>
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
              <div className="p-4 sm:p-5">
                <ErrorState message={users.error} onRetry={users.reload} />
              </div>
            ) : !users.data?.length ? (
              <div className="p-5 sm:p-6">
                <EmptyState icon={<Users className="size-6" />} title="Kayıtlı kullanıcı bulunamadı" />
              </div>
            ) : (
              users.data.map((u) => {
                const isSelf = u.id === user?.id
                const activelyBanned = isBanActive(u)
                const unbanBusy = busyKey === `unban:${u.id}`
                return (
                  <div key={u.id} className="flex flex-col gap-3.5 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <Link
                        to={`/profil/${u.id}`}
                        aria-label={`${u.full_name ?? 'İsimsiz üye'} profiline git`}
                        className="shrink-0 rounded-full transition hover:opacity-85"
                      >
                        <Avatar name={u.full_name} src={u.avatar_url} size="md" />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          <Link
                            to={`/profil/${u.id}`}
                            className="font-semibold break-words text-ink hover:text-brand hover:underline"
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
                          <span className="inline-flex min-w-0 items-center gap-1 font-medium break-all text-ink-soft">
                            <Mail className="size-3.5 shrink-0 text-muted" aria-hidden />
                            <span className="min-w-0 break-all">{u.email ?? 'E-posta bilgisi yok'}</span>
                          </span>
                          {u.username && <span className="break-all">· @{u.username}</span>}
                          {u.school && <span className="break-words">· {u.school}</span>}
                          {u.grade && <span>· {u.grade}</span>}
                          <span>· Kayıt: {formatDate(u.created_at)}</span>
                        </p>

                        {activelyBanned && (
                          <p className="mt-1.5 rounded-lg border border-danger/30 bg-danger-soft/60 px-2.5 py-1 text-xs break-words text-danger dark:border-red-500/40 dark:bg-red-950/40 dark:text-red-300">
                            <strong>Kısıtlama sebebi:</strong> {u.ban_reason?.trim() || 'Belirtilmedi'}
                            {u.banned_until ? ` · Bitiş: ${formatDateTime(u.banned_until)}` : ' · Süresiz'}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap sm:items-center lg:shrink-0 lg:justify-end">
                      <label className="sr-only" htmlFor={`role-${u.id}`}>
                        Rol seç
                      </label>
                      <select
                        id={`role-${u.id}`}
                        value={u.role}
                        disabled={isSelf}
                        onChange={(e) => void handleRoleChange(u.id, e.target.value as Role)}
                        className="h-9 w-full rounded-xl border border-line-strong bg-card px-2.5 text-xs font-semibold text-ink disabled:opacity-50 sm:w-auto dark:bg-[#0d1838]"
                      >
                        <option value="student">Öğrenci</option>
                        <option value="teacher">Öğretmen</option>
                        <option value="admin">Yönetici</option>
                      </select>

                      {!isSelf && (
                        <div className="flex flex-wrap items-center gap-2">
                          {activelyBanned ? (
                            <>
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={unbanBusy}
                                onClick={() => void handleUnbanUser(u)}
                                icon={<ShieldCheck className="size-3.5" aria-hidden />}
                                className="flex-1 sm:flex-initial"
                              >
                                Kısıtlamayı Kaldır
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={unbanBusy}
                                onClick={() => setBanTarget(u)}
                                icon={<Ban className="size-3.5" aria-hidden />}
                                className="flex-1 sm:flex-initial"
                              >
                                Süreyi Güncelle
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => setBanTarget(u)}
                              icon={<Ban className="size-3.5 text-danger" aria-hidden />}
                              className="flex-1 sm:flex-initial"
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
                            className="flex-1 sm:flex-initial"
                          >
                            Hesabı Sil
                          </Button>
                        </div>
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
              <div className="p-4 sm:p-5">
                <ErrorState message={teacherRequests.error} onRetry={teacherRequests.reload} />
              </div>
            ) : !teacherRequests.data?.length ? (
              <div className="p-5 sm:p-6">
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
                  <div key={u.id} className="flex flex-col gap-3.5 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="flex min-w-0 items-start gap-3">
                      <Link
                        to={`/profil/${u.id}`}
                        aria-label={`${u.full_name ?? 'İsimsiz üye'} profiline git`}
                        className="shrink-0 rounded-full transition hover:opacity-85"
                      >
                        <Avatar name={u.full_name} src={u.avatar_url} size="sm" />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link
                          to={`/profil/${u.id}`}
                          className="font-semibold break-words text-ink hover:text-brand hover:underline"
                        >
                          {u.full_name ?? 'İsimsiz üye'}
                        </Link>
                        <dl className="mt-0.5 grid gap-x-4 gap-y-0.5 text-xs text-muted sm:grid-cols-[auto_auto]">
                          <div className="min-w-0 break-words">
                            <dt className="inline font-semibold text-ink-soft">Okul: </dt>
                            <dd className="inline">{u.school || 'Belirtilmemiş'}</dd>
                          </div>
                          <div className="min-w-0 break-words">
                            <dt className="inline font-semibold text-ink-soft">Branş: </dt>
                            <dd className="inline">{u.grade || 'Belirtilmemiş'}</dd>
                          </div>
                        </dl>
                        <p className="mt-0.5 text-[11px] break-words text-muted">
                          {u.username ? `@${u.username} · ` : ''}Kayıt: {formatDate(u.created_at)}
                        </p>
                      </div>
                    </div>
                    <div className="flex w-full items-center gap-2 sm:w-auto sm:shrink-0">
                      <Button
                        size="sm"
                        loading={busy}
                        onClick={() => void handleTeacherReview(u.id, true)}
                        icon={<Check className="size-3.5" />}
                        className="flex-1 sm:flex-initial"
                      >
                        Onayla
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={busy}
                        onClick={() => void handleTeacherReview(u.id, false)}
                        icon={<X className="size-3.5" />}
                        className="flex-1 sm:flex-initial"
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
                <div className="p-4 sm:p-5">
                  <ErrorState message={pendingForum.error} onRetry={pendingForum.reload} />
                </div>
              ) : !pendingForum.data?.length ? (
                <div className="p-5 sm:p-6">
                  <EmptyState icon={<ShieldAlert className="size-6" />} title="Silinmesi beklenen forum içeriği yok" />
                </div>
              ) : (
                pendingForum.data.map((item) => {
                  const key = `${item.type}:${item.id}`
                  const anyBusy = busyKey === `restore:${key}` || busyKey === `purge:${key}`
                  return (
                    <div key={key} className="px-4 py-4 sm:px-5">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone={item.type === 'topic' ? 'sun' : 'neutral'}>
                              {item.type === 'topic' ? 'Konu' : 'Yorum'}
                            </Badge>
                            <Link
                              to={`/forum/${item.topic_id}`}
                              className="min-w-0 font-semibold break-words text-ink hover:underline"
                            >
                              {item.type === 'reply' ? `↳ ${item.title}` : item.title}
                            </Link>
                          </div>
                          <p className="mt-1 line-clamp-3 text-sm break-words whitespace-pre-line text-muted">{item.body}</p>
                          <p className="mt-2 text-xs break-words text-muted">
                            Yazan: <span className="font-semibold text-ink-soft">{item.author?.full_name ?? 'Üye'}</span>
                            {' · '}Silme talebi:{' '}
                            <span className="font-semibold text-ink-soft">{item.requested_by?.full_name ?? 'Öğretmen'}</span>
                            {' · '}
                            {formatDate(item.deletion_requested_at)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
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
                            <span className="flex flex-wrap items-center gap-1.5 rounded-xl border border-danger/40 bg-danger-soft px-2.5 py-1.5">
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
            if (busyKey !== `ban:${banTarget.id}`) {
              setBanTarget(null)
              setBanSourceReportId(null)
            }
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

function AdminSectionPopover({
  sections,
  value,
  onChange,
}: {
  sections: AdminSectionMeta[]
  value: AdminTab
  onChange: (next: AdminTab) => void
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const close = useCallback(() => setOpen(false), [])
  const containerRef = useDismiss<HTMLDivElement>(open, close)

  const active = sections.find((s) => s.id === value) ?? sections[0]!
  const contentGroup = sections.filter((s) => s.group === 'content')
  const moderationGroup = sections.filter((s) => s.group === 'moderation')
  const totalAlertCount = moderationGroup.reduce(
    (sum, s) => sum + (s.badgeHighlight && s.badgeCount ? s.badgeCount : 0),
    0,
  )

  const handleSelect = (id: AdminTab) => {
    onChange(id)
    setOpen(false)
  }

  return (
    <div ref={containerRef} className="relative inline-block w-full sm:w-auto sm:max-w-full">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cn(
          'flex min-h-11 w-full items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-left transition select-none sm:min-w-[340px] md:min-h-12 md:gap-3 md:rounded-2xl md:px-4 md:py-2.5',
          open
            ? 'border-brand bg-card shadow-[0_0_0_4px_rgb(47_85_212/0.15)] dark:border-sun dark:bg-[#192b5e] dark:shadow-[0_0_0_4px_rgb(245_184_46/0.2)]'
            : 'border-line-strong bg-card hover:border-ink dark:bg-[#0d1838] dark:hover:border-sun/65 dark:hover:bg-[#192b5e]',
        )}
      >
        <span className="flex min-w-0 items-center gap-2.5 md:gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-ink text-paper md:size-9 md:rounded-xl dark:bg-sun dark:text-[#12204a]">
            {active.icon}
          </span>
          <span className="min-w-0">
            <span className="block text-[10px] font-extrabold tracking-wider text-muted uppercase md:text-[11px]">
              Yönetim Bölümü
            </span>
            <span className="block truncate text-[13px] font-extrabold text-ink sm:text-[15px]">
              {active.label}
            </span>
          </span>
        </span>

        <span className="flex shrink-0 items-center gap-2">
          {active.badgeCount !== undefined && (
            <span
              className={cn(
                'rounded-lg px-2 py-0.5 text-xs font-extrabold',
                active.badgeHighlight
                  ? 'bg-danger text-white'
                  : 'bg-paper-deep text-ink-soft dark:bg-[#12204a] dark:text-ink',
              )}
            >
              {active.badgeCount}
            </span>
          )}
          {!active.badgeHighlight && totalAlertCount > 0 && (
            <span
              title={`${totalAlertCount} bekleyen moderasyon bildirimi`}
              className="size-2.5 rounded-full bg-danger ring-2 ring-card"
              aria-hidden
            />
          )}
          <ChevronDown
            className={cn('size-4 text-muted transition-transform duration-200', open && 'rotate-180')}
            aria-hidden
          />
        </span>
      </button>

      {open && (
        <div
          id={menuId}
          role="listbox"
          aria-label="Yönetim paneli bölümleri"
          className="absolute top-full left-0 z-30 mt-1.5 w-full max-w-[calc(100vw-2rem)] origin-top-left animate-pop-in overflow-hidden rounded-2xl border border-line-strong bg-card p-1 shadow-[var(--shadow-pop)] sm:w-[400px] md:mt-2 md:p-1.5 dark:border-line-strong dark:bg-[#192b5e] dark:ring-1 dark:ring-white/10"
        >
          <div className="max-h-[55vh] overflow-y-auto overscroll-contain py-0.5">
            <p className="px-3 pt-1 pb-0.5 text-[10px] font-extrabold tracking-wider text-muted uppercase md:pt-1.5 md:pb-1 md:text-[11px]">
              İçerik Ekleme &amp; Modüller
            </p>
            {contentGroup.map((item) => (
              <SectionOptionRow
                key={item.id}
                item={item}
                selected={value === item.id}
                onSelect={() => handleSelect(item.id)}
              />
            ))}

            {moderationGroup.length > 0 && (
              <>
                <div className="my-1 border-t border-line md:my-1.5" role="separator" />
                <p className="px-3 pt-1 pb-0.5 text-[10px] font-extrabold tracking-wider text-muted uppercase md:pb-1 md:text-[11px]">
                  Üye Yönetimi &amp; Moderasyon
                </p>
                {moderationGroup.map((item) => (
                  <SectionOptionRow
                    key={item.id}
                    item={item}
                    selected={value === item.id}
                    onSelect={() => handleSelect(item.id)}
                  />
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function SectionOptionRow({
  item,
  selected,
  onSelect,
}: {
  item: AdminSectionMeta
  selected: boolean
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left transition md:gap-2.5 md:py-2.5',
        selected
          ? 'bg-brand-soft text-brand-dark dark:bg-sun/18 dark:text-sun'
          : 'text-ink hover:bg-paper-deep dark:text-ink dark:hover:bg-[#0d1838]',
      )}
    >
      <span className="flex min-w-0 items-center gap-2 md:gap-2.5">
        <span
          className={cn(
            'grid size-7 shrink-0 place-items-center rounded-lg md:size-8',
            selected
              ? 'bg-brand text-white dark:bg-sun dark:text-[#12204a]'
              : 'bg-paper-deep text-ink-soft dark:bg-[#12204a] dark:text-ink-soft',
          )}
        >
          {item.icon}
        </span>
        <span className="min-w-0">
          <span className={cn('block truncate text-[13px] md:text-sm', selected ? 'font-extrabold' : 'font-semibold')}>
            {item.label}
          </span>
          <span className="hidden truncate text-xs text-muted md:block">{item.subtitle}</span>
        </span>
      </span>

      <span className="flex shrink-0 items-center gap-1.5">
        {item.badgeCount !== undefined && (
          <span
            className={cn(
              'rounded-md px-1.5 py-0.5 text-[11px] font-extrabold',
              item.badgeHighlight
                ? 'bg-danger text-white'
                : selected
                  ? 'bg-brand/15 text-brand-dark dark:bg-sun/25 dark:text-sun'
                  : 'bg-paper-deep text-muted dark:bg-[#12204a]',
            )}
          >
            {item.badgeCount}
          </span>
        )}
        {selected && <Check className="size-4 shrink-0 text-brand-dark dark:text-sun" aria-hidden />}
      </span>
    </button>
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
        className="relative max-h-[92dvh] w-full max-w-lg animate-pop-in overflow-x-hidden overflow-y-auto rounded-t-3xl border border-danger/35 bg-paper p-5 shadow-[var(--shadow-pop)] sm:rounded-3xl sm:p-7"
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
            <h2 id="ban-user-title" className="truncate text-lg font-extrabold text-ink sm:text-xl">
              {target.full_name ?? 'İsimsiz üye'}
            </h2>
          </div>
        </div>

        <p className="mt-2 text-xs break-words text-muted">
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

          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" disabled={busy} onClick={onClose} className="w-full sm:w-auto">
              Vazgeç
            </Button>
            <Button
              type="submit"
              variant="danger"
              loading={busy}
              icon={<Ban className="size-4" aria-hidden />}
              className="w-full sm:w-auto"
            >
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
        className="relative max-h-[92dvh] w-full max-w-md animate-pop-in overflow-x-hidden overflow-y-auto rounded-t-3xl border-2 border-danger/50 bg-paper p-5 shadow-[var(--shadow-pop)] sm:rounded-3xl sm:p-7"
      >
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-danger text-white">
            <AlertTriangle className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="delete-user-title" className="text-lg font-extrabold text-ink sm:text-xl">
              Hesabı Kalıcı Olarak Sil
            </h2>
            <p id="delete-user-desc" className="mt-2 text-sm leading-relaxed break-words text-ink-soft">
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

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose} className="w-full sm:w-auto">
            Vazgeç
          </Button>
          <Button
            type="button"
            variant="danger"
            loading={busy}
            onClick={() => void handleConfirm()}
            icon={<Trash2 className="size-4" aria-hidden />}
            className="w-full sm:w-auto"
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
    <div
      className={cn(
        'min-w-0 rounded-xl border px-2.5 py-2 md:rounded-2xl md:p-3.5',
        highlight
          ? 'border-ink bg-sun-soft dark:border-sun/60 dark:bg-[#1e3168]'
          : 'border-line bg-card',
      )}
    >
      <div className="flex min-w-0 items-center gap-1 text-[11px] font-semibold text-muted md:gap-1.5 md:text-xs">
        <span className="shrink-0 text-brand dark:text-sun [&_svg]:size-3.5 md:[&_svg]:size-4" aria-hidden>
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </div>
      <p className="mt-0.5 font-display text-base leading-tight font-extrabold tabular-nums text-ink md:mt-1 md:text-2xl">
        {value}
      </p>
    </div>
  )
}
