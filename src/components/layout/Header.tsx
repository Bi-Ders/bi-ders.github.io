import { useCallback, useEffect, useState } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import { ChevronDown, LayoutDashboard, LogIn, LogOut, User } from 'lucide-react'
import { siteConfig } from '../../config/site'
import { useAuth } from '../../context/AuthContext'
import { useDismiss } from '../../hooks'
import { cn, getEffectiveStreak, getIstanbulDateKey, getStreakStageLabel, roleLabels } from '../../lib/utils'
import { ModuleIcon } from '../modules/ModuleIcon'
import { Avatar, Logo } from '../ui/Display'
import { Button } from '../ui/Button'
import { StreakFlame } from '../ui/StreakFlame'
import { ThemeToggle } from '../ui/ThemeToggle'
import { NotificationBell } from './NotificationBell'
import { SearchBar } from './SearchBar'

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'relative shrink-0 whitespace-nowrap rounded-lg px-2 py-2 text-[13px] font-semibold transition-colors lg:px-3 lg:text-[14px]',
    isActive
      ? 'text-ink after:absolute after:inset-x-2 after:-bottom-[13px] after:h-[3px] after:rounded-full after:bg-sun lg:after:inset-x-3'
      : 'text-ink-soft hover:bg-ink/5 hover:text-ink dark:hover:bg-white/6',
  )

const moduleLinkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-bold whitespace-nowrap transition',
    isActive
      ? 'bg-ink text-paper shadow-xs dark:bg-sun dark:text-[#12204a]'
      : 'text-ink-soft hover:bg-card hover:text-ink dark:hover:bg-[#192b5e]',
  )

export function Header() {
  const { user, loading } = useAuth()

  return (
    <header className="relative border-b border-line bg-paper/92 backdrop-blur-md supports-[backdrop-filter]:bg-paper/82 dark:bg-[#12204a]/92 dark:supports-[backdrop-filter]:bg-[#12204a]/84">
      {/* Üst Satır: Mobilde Logo + Seri/Bildirim (veya Giriş); Masaüstünde Logo, Menü, Arama, Araçlar */}
      <div className="relative z-50 container-page flex h-16 items-center justify-between gap-3 md:gap-4 lg:gap-6">
        <div className="flex min-w-0 shrink-0 items-center gap-3 lg:gap-5">
          <Logo className="shrink-0" />

          <nav aria-label="Genel menü" className="hidden items-center gap-0.5 md:flex lg:gap-1">
            {siteConfig.mainNav.map((item) => (
              <NavLink key={item.to} to={item.to} className={navLinkClass}>
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <SearchBar
          id="header-search"
          className="hidden min-w-0 flex-1 max-w-xs md:block lg:max-w-sm"
        />

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2 lg:gap-2.5">
          <ThemeToggle className="hidden md:grid" />

          {loading ? (
            <div className="skeleton h-10 w-24 rounded-xl" aria-hidden />
          ) : user ? (
            <>
              <StreakMenu />
              <NotificationBell />
              <div className="hidden md:block">
                <UserMenu />
              </div>
            </>
          ) : (
            <LoginButton />
          )}
        </div>
      </div>

      {/* Alt Satır (Sadece >= 768px): 8 Ana Eğitim Modülü Hızlı Erişim Menüsü */}
      <div className="relative z-40 hidden border-t border-line/70 bg-paper-deep/65 md:block dark:bg-[#0d1838]/90">
        <nav
          aria-label="Eğitim modülleri"
          className="container-page flex items-center justify-between gap-1.5 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {siteConfig.educationModules.map((mod) => (
            <NavLink key={mod.key} to={mod.to} className={moduleLinkClass}>
              <ModuleIcon name={mod.icon} className="size-3.5" />
              <span>{mod.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}

function LoginButton() {
  const { openAuth } = useAuth()
  return (
    <Button id="header-login" size="sm" onClick={() => openAuth('login')} icon={<LogIn className="size-4" aria-hidden />} className="h-10 shrink-0">
      <span>Giriş Yap</span>
    </Button>
  )
}

function StreakMenu() {
  const { profile } = useAuth()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const ref = useDismiss<HTMLDivElement>(open, close)
  const location = useLocation()
  useEffect(close, [location.pathname, close])

  const currentStreak = getEffectiveStreak(profile)
  const longestStreak = Math.max(profile?.longest_streak ?? 0, currentStreak)
  const todayKey = getIstanbulDateKey()
  const completedToday = profile?.last_streak_date?.slice(0, 10) === todayKey
  const todaySeconds =
    profile?.daily_study_date?.slice(0, 10) === todayKey ? Math.max(0, profile.daily_study_seconds ?? 0) : 0
  const remainingMinutes = Math.max(1, Math.ceil((300 - todaySeconds) / 60))
  const isBlueFlame = currentStreak >= 5

  return (
    <div className="relative" ref={ref}>
      <button
        id="streak-menu-button"
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Günlük seri: ${currentStreak} gün (En uzun: ${longestStreak} gün)`}
        title={`Güncel seri: ${currentStreak} gün · En uzun seri: ${longestStreak} gün`}
        className={cn(
          'flex h-10 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-sm font-extrabold transition',
          isBlueFlame
            ? 'border-sky-500/45 bg-sky-500/10 text-sky-700 hover:border-sky-500 dark:border-sky-400/45 dark:bg-sky-400/14 dark:text-sky-200 dark:hover:border-sky-300'
            : currentStreak > 0
              ? 'border-amber-500/45 bg-sun-soft/80 text-sun-dark hover:border-amber-500 dark:border-sun/45 dark:bg-sun/12 dark:text-sun dark:hover:border-sun'
              : 'border-line-strong bg-card text-muted hover:border-ink hover:text-ink dark:hover:border-sun/60',
        )}
      >
        <StreakFlame days={currentStreak} size="sm" />
        <span className="tabular-nums">{currentStreak}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-labelledby="streak-menu-title"
          className="card fixed inset-x-3 top-[68px] z-50 origin-top-right animate-pop-in overflow-hidden p-4 shadow-[var(--shadow-pop)] sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-80"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <p id="streak-menu-title" className="text-sm font-extrabold text-ink">
                Günlük Çalışma Serisi
              </p>
              <p className="text-xs text-muted">{getStreakStageLabel(currentStreak)}</p>
            </div>
            {isBlueFlame && (
              <span className="rounded-full border border-sky-500/35 bg-sky-500/12 px-2.5 py-0.5 text-[11px] font-extrabold text-sky-700 dark:border-sky-400/35 dark:text-sky-200">
                5+ Mavi Alev
              </span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="flex items-center gap-2.5 rounded-xl border border-line bg-paper/75 p-2.5 dark:bg-[#0d1838]/85">
              <StreakFlame days={currentStreak} size="md" />
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-wide text-muted uppercase">Güncel</p>
                <p className="font-display text-lg leading-tight font-extrabold text-ink">{currentStreak} gün</p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-xl border border-line bg-paper/75 p-2.5 dark:bg-[#0d1838]/85">
              <StreakFlame days={longestStreak} size="md" />
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-wide text-muted uppercase">En Uzun</p>
                <p className="font-display text-lg leading-tight font-extrabold text-ink">{longestStreak} gün</p>
              </div>
            </div>
          </div>

          <p className="mt-3 rounded-xl border border-line bg-paper-deep/65 px-3 py-2 text-xs leading-relaxed text-ink-soft dark:bg-[#0d1838]/70">
            {completedToday
              ? 'Bugünkü seri hedefin tamamlandı! Yarın da uğrayarak alevini büyütmeye devam et.'
              : `Serini ilerletmek için bugün ${remainingMinutes} dk daha çalış veya 1 online test çöz.`}
          </p>

          <Link
            to="/profil"
            onClick={close}
            className="mt-3 flex w-full items-center justify-center rounded-xl border border-line-strong bg-card px-3 py-2 text-xs font-bold text-ink transition hover:border-ink dark:hover:border-sun/60"
          >
            Profil İstatistiklerimi Gör
          </Link>
        </div>
      )}
    </div>
  )
}

function UserMenu() {
  const { profile, isStaff, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const ref = useDismiss<HTMLDivElement>(open, close)
  const location = useLocation()
  useEffect(close, [location.pathname, close])

  const username = profile?.username?.trim() || ''
  const fullName = profile?.full_name?.trim() || ''
  const displayName = username || fullName || 'Hesabım'
  const currentStreak = getEffectiveStreak(profile)
  const longestStreak = Math.max(profile?.longest_streak ?? 0, currentStreak)

  return (
    <div className="relative" ref={ref}>
      <button
        id="user-menu-button"
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${displayName} hesap menüsü`}
        className="flex h-10 shrink-0 items-center gap-2 rounded-xl border border-line-strong bg-card px-1 transition hover:border-ink min-[900px]:pr-2.5 min-[900px]:pl-1 dark:hover:border-sun/60"
      >
        <Avatar name={fullName || displayName} src={profile?.avatar_url} size="sm" className="ring-0" />
        <span className="hidden max-w-[100px] truncate text-sm font-semibold min-[900px]:block lg:max-w-[128px]">
          {displayName}
        </span>
        <ChevronDown className={cn('hidden size-4 text-muted transition-transform min-[900px]:block', open && 'rotate-180')} aria-hidden />
      </button>

      {open && (
        <div role="menu" aria-labelledby="user-menu-button" className="card absolute right-0 mt-2 w-64 origin-top-right animate-pop-in overflow-hidden p-1.5">
          <div className="border-b border-line px-3 pt-2 pb-3">
            <p className="truncate font-semibold text-ink">{displayName}</p>
            {username && fullName && (
              <p className="truncate text-xs text-ink-soft">{fullName}</p>
            )}
            <p className="truncate text-xs text-muted">
              {profile?.email ? `${profile.email} · ` : ''}
              {profile ? roleLabels[profile.role] : ''}
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-line bg-paper/75 px-2.5 py-1.5 text-xs dark:bg-[#0d1838]/85">
              <span className="inline-flex items-center gap-1.5 font-bold text-ink">
                <StreakFlame days={currentStreak} size="xs" />
                <span>Seri: {currentStreak} gün</span>
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-muted">
                <StreakFlame days={longestStreak} size="xs" />
                <span>Rekor: {longestStreak}</span>
              </span>
            </div>
          </div>
          <div className="py-1">
            <MenuLink to="/profil" icon={<User className="size-4" />}>
              Profilim
            </MenuLink>
            {isStaff && (
              <MenuLink to="/admin" icon={<LayoutDashboard className="size-4" />}>
                Yönetim Paneli
              </MenuLink>
            )}
          </div>
          <div className="border-t border-line pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                close()
                void signOut()
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-danger transition hover:bg-danger-soft"
            >
              <LogOut className="size-4" aria-hidden /> Çıkış Yap
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function MenuLink({ to, icon, children }: { to: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <Link role="menuitem" to={to} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-ink-soft transition hover:bg-paper hover:text-ink dark:hover:bg-[#0d1838]">
      <span className="text-muted" aria-hidden>
        {icon}
      </span>
      {children}
    </Link>
  )
}
