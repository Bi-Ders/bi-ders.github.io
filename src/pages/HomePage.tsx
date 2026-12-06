import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Layers,
  MessageSquare,
  NotebookText,
  Sparkles,
} from 'lucide-react'
import { siteConfig } from '../config/site'
import { useAuth } from '../context/AuthContext'
import { useAsync, usePageMeta } from '../hooks'
import { getBooks, getCategories, getContents, getForumTopics, getQuizzes } from '../services/api'
import {
  cn,
  contentTypeLabels,
  difficultyLabels,
  formatNumber,
  formatPrice,
  formatStudyDuration,
  getEffectiveStreak,
  getIstanbulDateKey,
  getStreakStageLabel,
  timeAgo,
} from '../lib/utils'
import { BookCover } from '../components/books/BookCover'
import { SearchBar } from '../components/layout/SearchBar'
import { ModuleIcon } from '../components/modules/ModuleIcon'
import { Button, ButtonLink } from '../components/ui/Button'
import { Avatar, Badge, CategoryTag } from '../components/ui/Display'
import { EmptyState, ErrorState, GridSkeleton, RowSkeleton, Skeleton } from '../components/ui/Feedback'
import { StreakFlame } from '../components/ui/StreakFlame'

export function HomePage() {
  usePageMeta('', siteConfig.description)
  const { user, profile, openAuth } = useAuth()

  const categories = useAsync(() => getCategories(), [])
  const contents = useAsync(() => getContents({ limit: 3 }), [])
  const topics = useAsync(() => getForumTopics({ limit: 4 }), [])
  const quizzes = useAsync(() => getQuizzes({ limit: 3 }), [])
  const books = useAsync(() => getBooks({ limit: 3 }), [])

  return (
    <div>
      {/* Hero */}
      <section className="border-b border-line bg-paper-deep/50">
        <div className="container-page grid items-center gap-8 py-7 sm:py-11 lg:grid-cols-12 lg:gap-10 lg:py-16">
          <div className="relative z-20 animate-fade-up lg:col-span-7">
            <h1 className="text-3xl leading-[1.1] font-extrabold sm:text-5xl lg:text-[54px] lg:leading-[1.08]">
              Öğrenmenin en kısa yolu: <span className="marker">Bi Ders!</span>
            </h1>
            <p className="mt-3.5 max-w-xl text-base leading-relaxed text-ink-soft sm:mt-5 sm:text-lg">
              Ders notları, konu tarama testleri, ücretsiz kaynak kitaplar ve takıldığın soruları birlikte çözeceğin öğrenci forumu tek yerde.
            </p>

            <SearchBar
              id="hero-search"
              size="lg"
              className="mt-5 max-w-xl sm:mt-7"
              placeholder="Konu, test veya kitap ara..."
            />

            <div className="mt-4 flex flex-row items-center gap-2.5 sm:mt-6 sm:gap-3">
              <ButtonLink
                to="/dersler"
                size="lg"
                icon={<BookOpen className="size-4 shrink-0" aria-hidden />}
                className="flex-1 max-sm:h-11 max-sm:gap-1.5 max-sm:px-3.5 max-sm:text-sm max-[360px]:px-2.5 max-[360px]:text-[13px] sm:flex-none"
              >
                Derslere Başla
              </ButtonLink>
              {user ? (
                <ButtonLink
                  to="/profil"
                  variant="secondary"
                  size="lg"
                  className="flex-1 max-sm:h-11 max-sm:gap-1.5 max-sm:px-3.5 max-sm:text-sm max-[360px]:px-2.5 max-[360px]:text-[13px] sm:flex-none"
                >
                  Profilime Git
                </ButtonLink>
              ) : (
                <Button
                  variant="sun"
                  size="lg"
                  onClick={() => openAuth('register')}
                  icon={<Sparkles className="size-4 shrink-0" aria-hidden />}
                  className="flex-1 max-sm:h-11 max-sm:gap-1.5 max-sm:px-3.5 max-sm:text-sm max-[360px]:px-2.5 max-[360px]:text-[13px] sm:flex-none dark:border-sun/65 dark:bg-card dark:text-sun dark:shadow-none dark:hover:bg-[#203673]"
                >
                  Ücretsiz Katıl
                </Button>
              )}
            </div>
          </div>

          <div className="hidden lg:col-span-5 lg:block">
            <HeroOverviewCard isLoggedIn={Boolean(user)} profile={profile} />
          </div>
        </div>
      </section>

      {/* 8 Ana Eğitim Modülü */}
      <section aria-labelledby="sec-modules" className="container-page pt-8 sm:pt-12 lg:pt-14">
        <div className="flex flex-wrap items-end justify-between gap-3 sm:gap-4">
          <div>
            <p className="eyebrow">8 Eğitim Modülü</p>
            <h2 id="sec-modules" className="mt-1 text-2xl font-extrabold sm:text-3xl">
              İhtiyacın olan tüm kaynaklar tek çatı altında
            </h2>
          </div>
          <p className="text-sm text-muted">Ders notlarından interaktif oyunlara, online testlerden öğretmen evraklarına.</p>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-6 sm:gap-4 lg:grid-cols-4">
          {siteConfig.educationModules.map((mod) => (
            <Link
              key={mod.key}
              to={mod.to}
              className="group card card-hover flex flex-col overflow-hidden max-sm:rounded-xl"
            >
              <div className={`flex h-14 items-center justify-between gap-1.5 bg-gradient-to-br ${mod.gradient} px-3 py-2.5 text-white sm:h-24 sm:items-start sm:p-4`}>
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/20 backdrop-blur-xs transition-transform duration-200 group-hover:scale-105 sm:size-10 sm:rounded-xl">
                  <ModuleIcon name={mod.icon} className="size-4 sm:size-5" />
                </span>
                <span className="truncate rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold backdrop-blur-xs sm:px-2.5 sm:text-[11px]">
                  {mod.badge}
                </span>
              </div>
              <div className="flex flex-1 flex-col p-3 sm:p-4">
                <h3 className="flex items-center justify-between gap-1.5 font-display text-[15px] leading-snug font-extrabold text-ink group-hover:text-brand sm:gap-2 sm:text-lg">
                  <span className="truncate sm:hidden">{mod.shortLabel}</span>
                  <span className="hidden truncate sm:inline">{mod.label}</span>
                  <ArrowRight className="size-3.5 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand sm:size-4" aria-hidden />
                </h3>
                <p className="mt-1 line-clamp-2 text-xs leading-snug text-muted sm:mt-1.5 sm:line-clamp-none sm:text-sm sm:leading-relaxed">
                  {mod.description}
                </p>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Ders Kategorileri */}
      <section aria-labelledby="sec-categories" className="container-page pt-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Derslere Göre Keşfet</p>
            <h2 id="sec-categories" className="mt-1 text-2xl font-extrabold sm:text-3xl">
              Hangi derse çalışmak istiyorsun?
            </h2>
          </div>
          <Link to="/dersler" className="inline-flex items-center gap-1.5 text-sm font-bold text-brand hover:underline">
            Tüm dersler <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>

        {categories.loading ? (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-hidden>
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton
                key={i}
                className={cn('h-12 w-full rounded-2xl', i === 6 && 'col-span-2 sm:col-span-3 lg:col-span-2')}
              />
            ))}
          </div>
        ) : categories.error ? (
          <div className="mt-6">
            <ErrorState message={categories.error} onRetry={categories.reload} />
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {(categories.data ?? []).map((c, idx, arr) => {
              const isWideLast = arr.length === 7 && idx === 6
              return (
                <Link
                  key={c.id}
                  to={`/dersler?kategori=${c.slug}`}
                  className={cn(
                    'card card-hover flex items-center gap-3 px-4 py-3.5',
                    isWideLast && 'col-span-2 justify-center sm:col-span-3 lg:col-span-2 lg:justify-start',
                  )}
                >
                  <span
                    className="size-3 shrink-0 rounded-full"
                    style={{ backgroundColor: c.color ?? 'var(--color-brand)' }}
                    aria-hidden
                  />
                  <span className="leading-snug font-semibold text-ink">{c.name}</span>
                </Link>
              )
            })}
          </div>
        )}
      </section>

      {/* Son Ders Notları */}
      <section aria-labelledby="sec-lessons" className="container-page pt-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Öne Çıkan İçerikler</p>
            <h2 id="sec-lessons" className="mt-1 text-2xl font-extrabold sm:text-3xl">
              Güncel konu anlatımları
            </h2>
          </div>
          <Link to="/dersler" className="inline-flex items-center gap-1.5 text-sm font-bold text-brand hover:underline">
            Tümünü gör <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>

        <div className="mt-6">
          {contents.loading ? (
            <GridSkeleton count={3} />
          ) : contents.error ? (
            <ErrorState message={contents.error} onRetry={contents.reload} />
          ) : !contents.data?.length ? (
            <EmptyState icon={<BookOpen className="size-6" />} title="Henüz içerik eklenmedi" description="Yakında yeni ders notları burada olacak." />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {contents.data.map((item) => {
                const authorId = item.author?.id || item.author_id
                return (
                  <article key={item.id} className="card card-hover relative flex flex-col p-5">
                    <div className="flex items-center justify-between gap-2">
                      {item.category ? <CategoryTag name={item.category.name} color={item.category.color} /> : <span />}
                      <Badge tone="neutral">{contentTypeLabels[item.type]}</Badge>
                    </div>
                    <h3 className="mt-3 text-lg leading-snug font-bold text-ink">
                      <Link to={`/dersler/${item.slug}`} className="after:absolute after:inset-0 hover:underline">
                        {item.title}
                      </Link>
                    </h3>
                    {item.summary && <p className="mt-2 line-clamp-3 flex-1 text-sm leading-relaxed text-muted">{item.summary}</p>}
                    <div className="mt-5 flex items-center justify-between border-t border-line pt-4 text-xs text-muted">
                      {authorId ? (
                        <Link
                          to={`/profil/${authorId}`}
                          className="relative z-10 inline-flex min-w-0 items-center gap-2 font-medium text-ink-soft transition hover:text-brand"
                        >
                          <Avatar name={item.author?.full_name} src={item.author?.avatar_url} size="sm" />
                          <span className="truncate hover:underline">{item.author?.full_name ?? 'Bi Ders!'}</span>
                        </Link>
                      ) : (
                        <span className="inline-flex items-center gap-2 font-medium text-ink-soft">
                          <Avatar name={item.author?.full_name} src={item.author?.avatar_url} size="sm" />
                          {item.author?.full_name ?? 'Bi Ders!'}
                        </span>
                      )}
                      <span className="inline-flex shrink-0 items-center gap-1">
                        <Eye className="size-3.5" aria-hidden /> {formatNumber(item.view_count)}
                      </span>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* Forum & Testler */}
      <section className="container-page grid gap-10 pt-16 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Öğrenci Forumu</p>
              <h2 className="mt-1 text-2xl font-extrabold">Son soru ve tartışmalar</h2>
            </div>
            <Link to="/forum" className="inline-flex items-center gap-1 text-sm font-bold text-brand hover:underline">
              Foruma git <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>

          <div className="card mt-5 divide-y divide-line overflow-hidden">
            {topics.loading ? (
              <>
                <RowSkeleton />
                <RowSkeleton />
                <RowSkeleton />
              </>
            ) : topics.error ? (
              <div className="p-5">
                <ErrorState message={topics.error} onRetry={topics.reload} />
              </div>
            ) : !topics.data?.length ? (
              <div className="p-6">
                <EmptyState icon={<MessageSquare className="size-6" />} title="Henüz konu açılmadı" />
              </div>
            ) : (
              topics.data.map((t) => {
                const authorId = t.author?.id || t.author_id
                const authorName = t.author?.full_name ?? 'Üye'
                return (
                  <article key={t.id} className="relative flex items-start gap-3.5 px-5 py-4 transition hover:bg-paper/70">
                    {authorId ? (
                      <Link
                        to={`/profil/${authorId}`}
                        aria-label={`${authorName} profili`}
                        className="relative z-10 shrink-0 rounded-full transition hover:opacity-85"
                      >
                        <Avatar name={t.author?.full_name} src={t.author?.avatar_url} size="md" />
                      </Link>
                    ) : (
                      <Avatar name={t.author?.full_name} src={t.author?.avatar_url} size="md" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {t.is_pinned && <Badge tone="sun">Sabit</Badge>}
                        {t.is_solved && (
                          <Badge tone="success">
                            <CheckCircle2 className="size-3" aria-hidden /> Çözüldü
                          </Badge>
                        )}
                        {t.category && <CategoryTag name={t.category.name} color={t.category.color} />}
                      </div>
                      <h3 className="mt-1 font-sans text-[15px] font-bold text-ink">
                        <Link to={`/forum/${t.id}`} className="after:absolute after:inset-0 hover:underline">
                          {t.title}
                        </Link>
                      </h3>
                      <p className="mt-1 text-xs text-muted">
                        {authorId ? (
                          <Link
                            to={`/profil/${authorId}`}
                            className="relative z-10 font-semibold text-ink-soft hover:text-brand hover:underline"
                          >
                            {authorName}
                          </Link>
                        ) : (
                          authorName
                        )}{' '}
                        · {timeAgo(t.last_activity_at)}
                      </p>
                    </div>
                    <div className="hidden shrink-0 items-center gap-1 rounded-lg bg-paper-deep px-2.5 py-1 text-xs font-bold text-ink-soft sm:flex">
                      <MessageSquare className="size-3.5" aria-hidden /> {t.reply_count}
                    </div>
                  </article>
                )
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Kendini Dene</p>
              <h2 className="mt-1 text-2xl font-extrabold">Popüler testler</h2>
            </div>
            <Link to="/testler" className="inline-flex items-center gap-1 text-sm font-bold text-brand hover:underline">
              Tüm testler <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>

          <div className="mt-5 space-y-3.5">
            {quizzes.loading ? (
              <>
                <Skeleton className="h-28 w-full rounded-2xl" />
                <Skeleton className="h-28 w-full rounded-2xl" />
                <Skeleton className="h-28 w-full rounded-2xl" />
              </>
            ) : quizzes.error ? (
              <ErrorState message={quizzes.error} onRetry={quizzes.reload} />
            ) : (
              (quizzes.data ?? []).map((q) => (
                <Link key={q.id} to={`/testler/${q.id}`} className="card card-hover block p-4">
                  <div className="flex items-center justify-between gap-2">
                    {q.category ? <CategoryTag name={q.category.name} color={q.category.color} /> : <span />}
                    <Badge tone={q.difficulty === 'hard' ? 'danger' : q.difficulty === 'easy' ? 'success' : 'brand'}>
                      {difficultyLabels[q.difficulty]}
                    </Badge>
                  </div>
                  <h3 className="mt-2 font-sans text-base font-bold">{q.title}</h3>
                  <p className="mt-1.5 flex items-center gap-3 text-xs font-medium text-muted">
                    <span className="inline-flex items-center gap-1">
                      <ClipboardCheck className="size-3.5" aria-hidden /> {q.question_count ?? 0} soru
                    </span>
                    {q.time_limit_minutes && <span>{q.time_limit_minutes} dk</span>}
                    {q.grade && <span>{q.grade}</span>}
                  </p>
                </Link>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Kitaplık */}
      <section aria-labelledby="sec-books" className="container-page pt-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Açık Kütüphane</p>
            <h2 id="sec-books" className="mt-1 text-2xl font-extrabold sm:text-3xl">
              Önerilen kitaplar ve kaynaklar
            </h2>
          </div>
          <Link to="/kitaplar" className="inline-flex items-center gap-1.5 text-sm font-bold text-brand hover:underline">
            Kitaplığa git <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>

        <div className="mt-6">
          {books.loading ? (
            <GridSkeleton count={3} />
          ) : books.error ? (
            <ErrorState message={books.error} onRetry={books.reload} />
          ) : (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {(books.data ?? []).map((b) => (
                <Link key={b.id} to={`/kitaplar/${b.slug}`} className="card card-hover flex gap-4 p-4">
                  <BookCover book={b} size="sm" />
                  <div className="flex min-w-0 flex-1 flex-col justify-between">
                    <div>
                      <h3 className="line-clamp-2 font-sans text-base font-bold text-ink">{b.title}</h3>
                      {b.author && <p className="mt-0.5 truncate text-sm text-muted">{b.author}</p>}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <Badge tone={b.price && b.price > 0 ? 'sun' : 'success'}>{formatPrice(b.price)}</Badge>
                      {b.grade && <Badge tone="neutral">{b.grade}</Badge>}
                      {b.page_count && <Badge tone="neutral">{b.page_count} sf.</Badge>}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function HeroOverviewCard({
  isLoggedIn,
  profile,
}: {
  isLoggedIn: boolean
  profile: ReturnType<typeof useAuth>['profile']
}) {
  if (isLoggedIn) {
    const currentStreak = getEffectiveStreak(profile)
    const todayKey = getIstanbulDateKey()
    const completedToday = profile?.last_streak_date?.slice(0, 10) === todayKey
    const todaySeconds =
      profile?.daily_study_date?.slice(0, 10) === todayKey ? Math.max(0, profile.daily_study_seconds ?? 0) : 0
    const remainingMinutes = Math.max(1, Math.ceil((300 - todaySeconds) / 60))
    const displayName = profile?.username?.trim() || profile?.full_name?.trim() || 'Öğrenci'

    return (
      <aside
        aria-label="Hızlı bakış"
        className="animate-fade-up rounded-3xl border border-line-strong/80 bg-card/80 p-6 shadow-[var(--shadow-card)] backdrop-blur-md dark:border-white/12 dark:bg-[#192b5e]/70"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line pb-4">
          <div className="min-w-0">
            <p className="eyebrow">Hızlı Bakış</p>
            <p className="mt-0.5 truncate font-display text-lg font-extrabold text-ink">
              Hoş geldin, {displayName}
            </p>
          </div>
          <span className="shrink-0 rounded-full border border-line-strong bg-paper-deep/80 px-3 py-1 text-xs font-bold text-ink-soft dark:bg-[#0d1838]/80">
            {getStreakStageLabel(currentStreak)}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="flex items-center gap-3 rounded-2xl border border-line bg-paper/75 p-3.5 dark:bg-[#0d1838]/75">
            <StreakFlame days={currentStreak} size="md" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-wide text-muted uppercase">Günlük Seri</p>
              <p className="font-display text-xl leading-tight font-extrabold text-ink">{currentStreak} gün</p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-2xl border border-line bg-paper/75 p-3.5 dark:bg-[#0d1838]/75">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand dark:bg-sun/15 dark:text-sun">
              <Clock className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-wide text-muted uppercase">Çalışma Süresi</p>
              <p className="truncate font-display text-xl leading-tight font-extrabold text-ink">
                {formatStudyDuration(profile?.study_seconds)}
              </p>
            </div>
          </div>
        </div>

        <p className="mt-3 rounded-xl border border-line bg-paper-deep/65 px-3.5 py-2 text-xs leading-relaxed text-ink-soft dark:bg-[#0d1838]/65">
          {completedToday
            ? 'Bugünkü çalışma hedefin tamamlandı. Hızlı kısayollarla pratik yapmaya devam edebilirsin.'
            : `Serini korumak için bugün ${remainingMinutes} dk daha çalışabilir veya 1 online test çözebilirsin.`}
        </p>

        <div className="mt-4 grid grid-cols-3 gap-2">
          <Link
            to="/testler"
            className="group flex flex-col items-start gap-1.5 rounded-xl border border-line bg-card/90 p-3 transition hover:border-line-strong dark:bg-[#12204a]/75 dark:hover:border-sun/50"
          >
            <ClipboardCheck className="size-4 text-brand dark:text-sun" aria-hidden />
            <span className="text-xs font-bold text-ink group-hover:text-brand dark:group-hover:text-sun">
              Test Çöz
            </span>
          </Link>
          <Link
            to="/ders-notlari"
            className="group flex flex-col items-start gap-1.5 rounded-xl border border-line bg-card/90 p-3 transition hover:border-line-strong dark:bg-[#12204a]/75 dark:hover:border-sun/50"
          >
            <NotebookText className="size-4 text-brand dark:text-sun" aria-hidden />
            <span className="text-xs font-bold text-ink group-hover:text-brand dark:group-hover:text-sun">
              Ders Notları
            </span>
          </Link>
          <Link
            to="/forum"
            className="group flex flex-col items-start gap-1.5 rounded-xl border border-line bg-card/90 p-3 transition hover:border-line-strong dark:bg-[#12204a]/75 dark:hover:border-sun/50"
          >
            <MessageSquare className="size-4 text-brand dark:text-sun" aria-hidden />
            <span className="text-xs font-bold text-ink group-hover:text-brand dark:group-hover:text-sun">
              Soru Sor
            </span>
          </Link>
        </div>
      </aside>
    )
  }

  return (
    <aside
      aria-label="Platform özeti"
      className="animate-fade-up rounded-3xl border border-line-strong/80 bg-card/80 p-6 shadow-[var(--shadow-card)] backdrop-blur-md dark:border-white/12 dark:bg-[#192b5e]/70"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="eyebrow">Platform Özeti</p>
          <h2 className="mt-0.5 font-display text-lg font-extrabold text-ink">
            Tek çatı altında ücretsiz öğrenme
          </h2>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line-strong bg-paper-deep/80 px-3 py-1 text-xs font-bold text-ink-soft dark:bg-[#0d1838]/80">
          <Layers className="size-3.5 text-brand dark:text-sun" aria-hidden />
          8 Modül
        </span>
      </div>

      <div className="mt-4 space-y-2.5">
        <Link
          to="/ders-notlari"
          className="group flex items-center gap-3.5 rounded-2xl border border-line bg-paper/75 p-3.5 transition hover:border-line-strong dark:bg-[#0d1838]/75 dark:hover:border-sun/45"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand dark:bg-sun/15 dark:text-sun">
            <NotebookText className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-ink group-hover:text-brand dark:group-hover:text-sun">
              Ders Notları &amp; Sunular
            </p>
            <p className="truncate text-xs text-muted">Ünite özetleri, kavram haritaları ve ders slaytları</p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>

        <Link
          to="/testler"
          className="group flex items-center gap-3.5 rounded-2xl border border-line bg-paper/75 p-3.5 transition hover:border-line-strong dark:bg-[#0d1838]/75 dark:hover:border-sun/45"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand dark:bg-sun/15 dark:text-sun">
            <ClipboardCheck className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-ink group-hover:text-brand dark:group-hover:text-sun">
              Online Test &amp; Denemeler
            </p>
            <p className="truncate text-xs text-muted">Süreli çoktan seçmeli test motoru ve yazılı soruları</p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>

        <Link
          to="/forum"
          className="group flex items-center gap-3.5 rounded-2xl border border-line bg-paper/75 p-3.5 transition hover:border-line-strong dark:bg-[#0d1838]/75 dark:hover:border-sun/45"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand dark:bg-sun/15 dark:text-sun">
            <MessageSquare className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-ink group-hover:text-brand dark:group-hover:text-sun">
              Öğrenci Forumu
            </p>
            <p className="truncate text-xs text-muted">Takıldığın soruları paylaş, akranların ve öğretmenlerle çöz</p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
      </div>
    </aside>
  )
}
