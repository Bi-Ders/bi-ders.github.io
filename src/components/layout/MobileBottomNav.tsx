import { Link, useLocation } from 'react-router-dom'
import { BookOpen, Compass, Home, MessageSquare, User } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { cn } from '../../lib/utils'

const EXPLORE_PREFIXES = [
  '/testler',
  '/sunular',
  '/ders-notlari',
  '/kitaplar',
  '/etkinlikler',
  '/yazililar',
  '/sinavlar',
  '/evraklar',
  '/hakkimizda',
  '/iletisim',
  '/admin',
  '/ara',
]

type MobileBottomNavProps = {
  exploreOpen: boolean
  onToggleExplore: () => void
  onCloseExplore: () => void
}

export function MobileBottomNav({
  exploreOpen,
  onToggleExplore,
  onCloseExplore,
}: MobileBottomNavProps) {
  const { user, openAuth } = useAuth()
  const { pathname } = useLocation()

  const isHome = pathname === '/'
  const isLessons = pathname === '/dersler' || pathname.startsWith('/dersler/')
  const isForum = pathname === '/forum' || pathname.startsWith('/forum/')
  const isProfile = pathname === '/profil' || pathname === '/giris'
  const isExploreRoute = EXPLORE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  )
  const isExploreActive = exploreOpen || isExploreRoute

  const itemClass = (active: boolean) =>
    cn(
      'group flex h-full flex-col items-center justify-center gap-1 rounded-xl px-1 transition-colors',
      active ? 'text-brand dark:text-sun' : 'text-muted hover:text-ink',
    )

  const iconWrapClass = (active: boolean) =>
    cn(
      'grid h-7 w-12 place-items-center rounded-full transition-colors',
      active
        ? 'bg-brand-soft text-brand dark:bg-sun/16 dark:text-sun'
        : 'group-hover:bg-ink/5 dark:group-hover:bg-white/6',
    )

  return (
    <nav
      aria-label="Alt gezinme çubuğu"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/92 pb-[env(safe-area-inset-bottom)] backdrop-blur-md supports-[backdrop-filter]:bg-paper/82 md:hidden dark:bg-[#0d1838]/92 dark:supports-[backdrop-filter]:bg-[#0d1838]/84"
    >
      <div className="grid h-16 grid-cols-5 items-center px-1.5">
        <Link
          to="/"
          onClick={onCloseExplore}
          aria-current={isHome && !exploreOpen ? 'page' : undefined}
          className={itemClass(isHome && !exploreOpen)}
        >
          <span className={iconWrapClass(isHome && !exploreOpen)}>
            <Home className="size-[19px]" strokeWidth={isHome && !exploreOpen ? 2.3 : 1.9} aria-hidden />
          </span>
          <span className={cn('text-[11px] leading-none', isHome && !exploreOpen ? 'font-bold' : 'font-medium')}>
            Ana Sayfa
          </span>
        </Link>

        <Link
          to="/dersler"
          onClick={onCloseExplore}
          aria-current={isLessons && !exploreOpen ? 'page' : undefined}
          className={itemClass(isLessons && !exploreOpen)}
        >
          <span className={iconWrapClass(isLessons && !exploreOpen)}>
            <BookOpen className="size-[19px]" strokeWidth={isLessons && !exploreOpen ? 2.3 : 1.9} aria-hidden />
          </span>
          <span className={cn('text-[11px] leading-none', isLessons && !exploreOpen ? 'font-bold' : 'font-medium')}>
            Dersler
          </span>
        </Link>

        <Link
          to="/forum"
          onClick={onCloseExplore}
          aria-current={isForum && !exploreOpen ? 'page' : undefined}
          className={itemClass(isForum && !exploreOpen)}
        >
          <span className={iconWrapClass(isForum && !exploreOpen)}>
            <MessageSquare className="size-[19px]" strokeWidth={isForum && !exploreOpen ? 2.3 : 1.9} aria-hidden />
          </span>
          <span className={cn('text-[11px] leading-none', isForum && !exploreOpen ? 'font-bold' : 'font-medium')}>
            Forum
          </span>
        </Link>

        <button
          type="button"
          onClick={onToggleExplore}
          aria-expanded={exploreOpen}
          aria-controls="mobile-explore-sheet"
          className={itemClass(isExploreActive)}
        >
          <span className={iconWrapClass(isExploreActive)}>
            <Compass className="size-[19px]" strokeWidth={isExploreActive ? 2.3 : 1.9} aria-hidden />
          </span>
          <span className={cn('text-[11px] leading-none', isExploreActive ? 'font-bold' : 'font-medium')}>
            Keşfet
          </span>
        </button>

        {user ? (
          <Link
            to="/profil"
            onClick={onCloseExplore}
            aria-current={isProfile && !exploreOpen ? 'page' : undefined}
            className={itemClass(isProfile && !exploreOpen)}
          >
            <span className={iconWrapClass(isProfile && !exploreOpen)}>
              <User className="size-[19px]" strokeWidth={isProfile && !exploreOpen ? 2.3 : 1.9} aria-hidden />
            </span>
            <span className={cn('text-[11px] leading-none', isProfile && !exploreOpen ? 'font-bold' : 'font-medium')}>
              Profil
            </span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => {
              onCloseExplore()
              openAuth('login')
            }}
            className={itemClass(isProfile && !exploreOpen)}
          >
            <span className={iconWrapClass(isProfile && !exploreOpen)}>
              <User className="size-[19px]" strokeWidth={isProfile && !exploreOpen ? 2.3 : 1.9} aria-hidden />
            </span>
            <span className={cn('text-[11px] leading-none', isProfile && !exploreOpen ? 'font-bold' : 'font-medium')}>
              Profil
            </span>
          </button>
        )}
      </div>
    </nav>
  )
}
