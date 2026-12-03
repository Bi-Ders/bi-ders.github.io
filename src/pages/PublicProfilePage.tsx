import { Link, useParams } from 'react-router-dom'
import {
  Award,
  Calendar,
  ClipboardCheck,
  Clock,
  Mail,
  Settings,
  ShieldAlert,
  UserX,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useAsync, usePageMeta } from '../hooks'
import { getPublicProfile } from '../services/api'
import {
  cn,
  formatDate,
  formatDateTime,
  formatNumber,
  formatRemainingBanTime,
  formatStudyDuration,
  getStreakStageLabel,
  isBanActive,
} from '../lib/utils'
import { Avatar, Badge, PageHeader, RoleBadge } from '../components/ui/Display'
import { ButtonLink } from '../components/ui/Button'
import { EmptyState, ErrorState, RowSkeleton, Skeleton } from '../components/ui/Feedback'
import { StreakFlame } from '../components/ui/StreakFlame'

export function PublicProfilePage() {
  const { userId = '' } = useParams()
  const { user, isAdmin } = useAuth()
  const { data, loading, error, reload } = useAsync(
    () => getPublicProfile(userId, { id: user?.id, isAdmin }),
    [userId, user?.id, isAdmin],
  )

  const displayName = data?.full_name?.trim() || 'İsimsiz Kullanıcı'
  usePageMeta(
    data ? `${displayName} — Kullanıcı Profili` : 'Kullanıcı Profili',
    'Bi Ders! kullanıcı profili, toplam çalışma süresi ve test başarı istatistikleri.',
  )

  if (loading) {
    return (
      <div>
        <div className="border-b border-line bg-paper-deep/60">
          <div className="container-page py-10 sm:py-14">
            <div className="flex items-center gap-4">
              <Skeleton className="size-20 rounded-full" />
              <div className="space-y-2.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-9 w-56" />
                <Skeleton className="h-4 w-40" />
              </div>
            </div>
          </div>
        </div>
        <section className="container-page max-w-4xl space-y-6 py-10">
          <div className="grid gap-4 sm:grid-cols-3">
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
            <Skeleton className="h-28 rounded-2xl" />
          </div>
          <div className="card divide-y divide-line overflow-hidden">
            <RowSkeleton />
            <RowSkeleton />
          </div>
        </section>
      </div>
    )
  }

  if (error) {
    return (
      <div className="container-page max-w-3xl py-16">
        <ErrorState message={error} onRetry={reload} />
      </div>
    )
  }

  if (!data) {
    return (
      <div className="container-page max-w-3xl py-16">
        <EmptyState
          icon={<UserX className="size-6" />}
          title="Kullanıcı bulunamadı"
          description="Aradığınız kullanıcı profili mevcut değil veya kaldırılmış olabilir."
          action={<ButtonLink to="/">Ana sayfaya dön</ButtonLink>}
        />
      </div>
    )
  }

  const isOwnProfile = Boolean(user?.id && user.id === data.id)
  const canViewPrivate = isAdmin || isOwnProfile
  const showActiveBan = canViewPrivate && isBanActive(data)
  const currentStreak = Math.max(0, Math.floor(data.current_streak ?? 0))
  const longestStreak = Math.max(Math.floor(data.longest_streak ?? 0), currentStreak)

  return (
    <div>
      <PageHeader
        eyebrow="Kullanıcı Profili"
        title={
          <span className="flex flex-wrap items-center gap-4">
            <Avatar name={displayName} src={data.avatar_url} size="xl" />
            <span className="min-w-0">
              <span className="block break-words">{displayName}</span>
            </span>
          </span>
        }
        description={
          <span className="inline-flex flex-wrap items-center gap-2.5 text-sm">
            <RoleBadge role={data.role} />
            {showActiveBan && <Badge tone="danger">Hesap Kısıtlı</Badge>}
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-0.5 text-xs font-bold',
                currentStreak >= 5
                  ? 'border-sky-500/40 bg-sky-500/10 text-sky-700 dark:border-sky-400/40 dark:bg-sky-400/15 dark:text-sky-200'
                  : currentStreak > 0
                    ? 'border-amber-500/40 bg-sun-soft text-sun-dark dark:border-sun/40 dark:text-sun'
                    : 'border-line bg-card text-muted',
              )}
            >
              <StreakFlame days={currentStreak} size="xs" />
              <span>Güncel Seri: {formatNumber(currentStreak)} gün</span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-0.5 text-xs font-bold text-ink-soft">
              <StreakFlame days={longestStreak} size="xs" />
              <span>En Uzun: {formatNumber(longestStreak)} gün</span>
            </span>
            {data.created_at && (
              <span className="inline-flex items-center gap-1.5 text-muted">
                <Calendar className="size-3.5" aria-hidden />
                Üyelik: {formatDate(data.created_at)}
              </span>
            )}
            {canViewPrivate && data.email && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
                <Mail className="size-3.5 text-brand dark:text-sun" aria-hidden />
                {data.email}
              </span>
            )}
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {isOwnProfile && (
              <ButtonLink to="/profil" variant="secondary" size="sm" icon={<Settings className="size-4" aria-hidden />}>
                Profili Düzenle
              </ButtonLink>
            )}
            {isAdmin && !isOwnProfile && (
              <ButtonLink
                to="/admin?sekme=users"
                variant="sun"
                size="sm"
                icon={<ShieldAlert className="size-4" aria-hidden />}
              >
                Kullanıcı Yönetimi
              </ButtonLink>
            )}
          </div>
        }
      />

      <section className="container-page max-w-4xl space-y-8 py-10">
        {/* Ban Durumu (Yalnızca yöneticiye veya hesabın kendi sahibine görünür) */}
        {showActiveBan && (
          <div
            role="region"
            aria-label="Hesap kısıtlama durumu"
            className="rounded-2xl border-2 border-danger/50 bg-danger-soft/80 p-5 text-ink dark:border-red-500/60 dark:bg-red-950/45"
          >
            <div className="flex items-start gap-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-danger text-white">
                <ShieldAlert className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-extrabold text-danger dark:text-red-300">
                    {isOwnProfile ? 'Hesabınız kısıtlanmıştır' : 'Bu hesap kısıtlanmıştır'}
                  </h2>
                  <Badge tone="danger">{formatRemainingBanTime(data.banned_until)}</Badge>
                </div>
                <p className="text-sm text-ink-soft">
                  <span className="font-bold text-ink">Kısıtlanma sebebi:</span>{' '}
                  {data.ban_reason?.trim() || 'Yönetici tarafından belirtilmedi.'}
                </p>
                <p className="text-xs text-muted">
                  <span className="font-semibold text-ink-soft">Süre durumu:</span>{' '}
                  {data.banned_until
                    ? `${formatRemainingBanTime(data.banned_until)} (Bitiş: ${formatDateTime(data.banned_until)})`
                    : 'Süresiz'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Günlük Seri ve Çalışma / Test Başarı İstatistikleri */}
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div
              className={cn(
                'card flex items-center gap-4 p-5',
                currentStreak >= 5 && 'border-sky-500/35 dark:border-sky-400/35',
              )}
            >
              <span
                className={cn(
                  'grid size-14 shrink-0 place-items-center rounded-2xl border',
                  currentStreak >= 5
                    ? 'border-sky-500/30 bg-sky-500/10 dark:border-sky-400/30 dark:bg-sky-400/12'
                    : currentStreak > 0
                      ? 'border-amber-500/30 bg-sun-soft dark:border-sun/30'
                      : 'border-line bg-paper-deep/80 dark:bg-[#0d1838]',
                )}
              >
                <StreakFlame days={currentStreak} size="lg" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-wide text-muted uppercase">Güncel Seri</p>
                <p className="mt-1 font-display text-3xl font-extrabold text-ink">
                  {formatNumber(currentStreak)} <span className="text-base font-bold text-muted">gün</span>
                </p>
                <p className="mt-0.5 text-xs text-muted">{getStreakStageLabel(currentStreak)}</p>
              </div>
            </div>

            <div
              className={cn(
                'card flex items-center gap-4 p-5',
                longestStreak >= 5 && 'border-sky-500/30 dark:border-sky-400/30',
              )}
            >
              <span
                className={cn(
                  'grid size-14 shrink-0 place-items-center rounded-2xl border',
                  longestStreak >= 5
                    ? 'border-sky-500/30 bg-sky-500/10 dark:border-sky-400/30 dark:bg-sky-400/12'
                    : longestStreak > 0
                      ? 'border-amber-500/30 bg-sun-soft dark:border-sun/30'
                      : 'border-line bg-paper-deep/80 dark:bg-[#0d1838]',
                )}
              >
                <StreakFlame days={longestStreak} size="lg" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-wide text-muted uppercase">En Uzun Seri</p>
                <p className="mt-1 font-display text-3xl font-extrabold text-ink">
                  {formatNumber(longestStreak)} <span className="text-base font-bold text-muted">gün</span>
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {longestStreak >= 5
                    ? 'Mavi alev barajı aşıldı (5+ gün)'
                    : longestStreak > 0
                      ? 'Ulaşılan en yüksek kesintisiz seri'
                      : 'Henüz seri başlatılmadı'}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="card p-5">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-muted uppercase">
                <span className="grid size-8 place-items-center rounded-xl bg-brand-soft text-brand-dark">
                  <Clock className="size-4" aria-hidden />
                </span>
                Toplam Çalışma Süresi
              </div>
              <p className="mt-3 font-display text-3xl font-extrabold text-ink">
                {formatStudyDuration(data.study_seconds)}
              </p>
              <p className="mt-1 text-xs text-muted">Platformda geçirilen toplam aktif çalışma süresi</p>
            </div>

            <div className="card p-5">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-muted uppercase">
                <span className="grid size-8 place-items-center rounded-xl bg-sun-soft text-sun-dark">
                  <ClipboardCheck className="size-4" aria-hidden />
                </span>
                Çözülen Test
              </div>
              <p className="mt-3 font-display text-3xl font-extrabold text-ink">
                {formatNumber(data.quiz_count)}
              </p>
              <p className="mt-1 text-xs text-muted">Tamamlanan online test sayısı</p>
            </div>

            <div className="card p-5">
              <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-muted uppercase">
                <span className="grid size-8 place-items-center rounded-xl bg-success-soft text-success">
                  <Award className="size-4" aria-hidden />
                </span>
                Ortalama Başarı
              </div>
              <p className="mt-3 font-display text-3xl font-extrabold text-ink">
                {data.quiz_count > 0 ? `%${data.avg_score}` : '—'}
              </p>
              <p className="mt-1 text-xs text-muted">
                {data.quiz_count > 0 ? `${data.quiz_count} testin genel başarı ortalaması` : 'Henüz test çözülmedi'}
              </p>
            </div>
          </div>
        </div>

        {/* Son Çözülen Testler Özeti */}
        <div>
          <h2 className="text-xl font-extrabold text-ink">Son Çözülen Testler</h2>
          <p className="mt-1 text-sm text-muted">Kullanıcının tamamladığı son online testlerin başarı özeti.</p>

          <div className="card mt-4 divide-y divide-line overflow-hidden">
            {!data.recent_quizzes.length ? (
              <div className="p-6">
                <EmptyState
                  icon={<ClipboardCheck className="size-6" />}
                  title="Henüz tamamlanmış test yok"
                  description="Bu kullanıcı henüz herhangi bir online testi tamamlamamış."
                />
              </div>
            ) : (
              data.recent_quizzes.map((quiz) => (
                <Link
                  key={quiz.id}
                  to={`/testler/${quiz.quiz_id}`}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition hover:bg-paper/70"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-ink">{quiz.quiz_title}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {formatDate(quiz.created_at)}
                      {quiz.duration_seconds != null && quiz.duration_seconds > 0
                        ? ` · ${formatStudyDuration(quiz.duration_seconds)}`
                        : ''}
                    </p>
                  </div>
                  <Badge tone={quiz.percentage >= 75 ? 'success' : quiz.percentage >= 50 ? 'brand' : 'danger'}>
                    {quiz.score}/{quiz.total} (%{quiz.percentage})
                  </Badge>
                </Link>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
