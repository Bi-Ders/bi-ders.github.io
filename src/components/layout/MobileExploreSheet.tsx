import { useEffect } from 'react'
import { Link, NavLink, useLocation } from 'react-router-dom'
import {
  Award,
  BookMarked,
  ClipboardCheck,
  FilePenLine,
  FolderOpen,
  Gamepad2,
  Info,
  LayoutDashboard,
  LogOut,
  Mail,
  NotebookText,
  Presentation,
  Sparkles,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { CURRENT_VERSION } from '../../data/changelog'
import { useLockBody } from '../../hooks'
import { cn } from '../../lib/utils'
import { ThemeToggleRow } from '../ui/ThemeToggle'
import { SearchBar } from './SearchBar'

const EXPLORE_ITEMS = [
  { label: 'Online Test', to: '/testler', icon: ClipboardCheck },
  { label: 'Sunular', to: '/sunular', icon: Presentation },
  { label: 'Ders Notları', to: '/ders-notlari', icon: NotebookText },
  { label: 'Kitaplar', to: '/kitaplar', icon: BookMarked },
  { label: 'Oyun & Etkinlikler', to: '/etkinlikler', icon: Gamepad2 },
  { label: 'Yazılılar', to: '/yazililar', icon: FilePenLine },
  { label: 'Sınavlar', to: '/sinavlar', icon: Award },
  { label: 'Evraklar', to: '/evraklar', icon: FolderOpen },
] as const

type MobileExploreSheetProps = {
  open: boolean
  onClose: () => void
}

export function MobileExploreSheet({ open, onClose }: MobileExploreSheetProps) {
  const { user, isStaff, signOut } = useAuth()
  const location = useLocation()

  useLockBody(open)

  // Sayfa değiştiğinde çekmeceyi otomatik kapat
  useEffect(() => {
    if (open) onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search])

  // Escape ile kapat
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 md:hidden" role="dialog" aria-modal="true" aria-labelledby="mobile-explore-title">
      {/* Kararan arka plan — tıklayınca kapanır */}
      <div
        className="fixed inset-0 animate-fade-in bg-[#091129]/55 backdrop-blur-[2px] dark:bg-[#040917]/75"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Alttan kayan çekmece */}
      <div
        id="mobile-explore-sheet"
        className="fixed inset-x-0 bottom-0 flex max-h-[85dvh] animate-sheet-up flex-col rounded-t-3xl border-t border-line-strong bg-paper shadow-[var(--shadow-pop)] dark:bg-[#12204a]"
      >
        {/* Sürükleme çubuğu (handle) ve başlık */}
        <div className="shrink-0 px-4 pt-3 pb-2">
          <div className="mx-auto mb-3 h-1.5 w-11 rounded-full bg-line-strong" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2">
            <h2 id="mobile-explore-title" className="font-display text-lg font-extrabold text-ink">
              Keşfet
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Keşfet menüsünü kapat"
              className="grid size-9 place-items-center rounded-xl border border-line-strong bg-card text-ink transition hover:border-ink dark:hover:border-sun/60"
            >
              <X className="size-4.5" aria-hidden />
            </button>
          </div>
        </div>

        {/* Kaydırılabilir içerik */}
        <div className="overflow-y-auto overscroll-contain px-4 pt-2 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          <SearchBar id="mobile-explore-search" onSubmitted={onClose} />

          {/* 8 İkincil Bölüm — 2 sütunlu kart/ikon ızgarası */}
          <p className="eyebrow mt-5">Bölümler</p>
          <nav aria-label="Keşfet bölümleri" className="mt-2.5 grid grid-cols-2 gap-2.5">
            {EXPLORE_ITEMS.map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={onClose}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2.5 rounded-2xl border px-3 py-3 text-sm font-bold transition',
                      isActive
                        ? 'border-ink bg-ink text-paper shadow-xs dark:border-sun/70 dark:bg-sun dark:text-[#12204a]'
                        : 'border-line bg-card text-ink hover:border-line-strong dark:bg-[#192b5e] dark:hover:border-sun/45',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span
                        className={cn(
                          'grid size-8 shrink-0 place-items-center rounded-xl',
                          isActive
                            ? 'bg-white/15 text-paper dark:bg-[#12204a]/15 dark:text-[#12204a]'
                            : 'bg-paper-deep text-brand dark:bg-[#0d1838] dark:text-sun',
                        )}
                      >
                        <Icon className="size-4" aria-hidden />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </>
                  )}
                </NavLink>
              )
            })}
          </nav>

          {/* Tema Değiştirici */}
          <div className="mt-5 border-t border-line pt-4">
            <ThemeToggleRow />
          </div>

          {/* İkincil Bağlantılar */}
          <div className="mt-4 space-y-1.5">
            <div className="grid grid-cols-2 gap-2">
              <Link
                to="/hakkimizda"
                onClick={onClose}
                className="flex items-center gap-2.5 rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink dark:bg-[#192b5e]"
              >
                <Info className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="truncate">Hakkımızda</span>
              </Link>
              <Link
                to="/iletisim"
                onClick={onClose}
                className="flex items-center gap-2.5 rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm font-semibold text-ink-soft transition hover:border-line-strong hover:text-ink dark:bg-[#192b5e]"
              >
                <Mail className="size-4 shrink-0 text-muted" aria-hidden />
                <span className="truncate">İletişim</span>
              </Link>
            </div>

            {isStaff && (
              <Link
                to="/admin"
                onClick={onClose}
                className="flex items-center gap-2.5 rounded-xl border border-line bg-card px-3.5 py-2.5 text-sm font-semibold text-ink transition hover:border-line-strong dark:bg-[#192b5e] dark:hover:border-sun/50"
              >
                <LayoutDashboard className="size-4 shrink-0 text-brand dark:text-sun" aria-hidden />
                <span>Yönetim Paneli</span>
              </Link>
            )}

            {user && (
              <button
                type="button"
                onClick={() => {
                  onClose()
                  void signOut()
                }}
                className="flex w-full items-center gap-2.5 rounded-xl border border-danger/30 bg-card px-3.5 py-2.5 text-sm font-semibold text-danger transition hover:bg-danger-soft dark:bg-[#192b5e] dark:hover:bg-danger-soft"
              >
                <LogOut className="size-4 shrink-0" aria-hidden />
                <span>Çıkış Yap</span>
              </button>
            )}
          </div>

          <div className="mt-4 flex justify-center border-t border-line pt-3">
            <Link
              to="/yenilikler"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-card px-3.5 py-1.5 text-xs font-bold text-ink-soft transition hover:border-ink hover:text-ink dark:bg-[#192b5e] dark:hover:border-sun/60 dark:hover:text-sun"
            >
              <Sparkles className="size-3.5 text-brand dark:text-sun" aria-hidden />
              <span>{CURRENT_VERSION} · Yenilikler</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
