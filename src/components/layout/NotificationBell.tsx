import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, Info, MessageSquare, ThumbsUp } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useDismiss } from '../../hooks'
import {
  getNotifications,
  getUnreadNotificationCount,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../services/api'
import { cn, isSafeRootRelativePath, timeAgo } from '../../lib/utils'
import { Avatar } from '../ui/Display'
import type { AppNotification, NotificationType } from '../../types'

function NotificationTypeBadge({ type }: { type: NotificationType }) {
  if (type === 'forum_reply') {
    return (
      <span className="grid size-5 place-items-center rounded-full bg-brand text-white ring-2 ring-card" aria-hidden>
        <MessageSquare className="size-2.5" />
      </span>
    )
  }
  if (type === 'comment_like') {
    return (
      <span className="grid size-5 place-items-center rounded-full bg-sun text-[#12204a] ring-2 ring-card" aria-hidden>
        <ThumbsUp className="size-2.5" />
      </span>
    )
  }
  return (
    <span className="grid size-5 place-items-center rounded-full bg-ink text-paper ring-2 ring-card dark:bg-sun dark:text-[#12204a]" aria-hidden>
      <Info className="size-2.5" />
    </span>
  )
}

/**
 * Navbar sağ üst bildirim zili ve açılır (dropdown) bildirim menüsü.
 * Sürekli polling yapmaz; yalnızca kullanıcı oturumu açıldığında okunmamış sayısını
 * ve menü açıldığında son bildirim listesini çeker.
 */
export function NotificationBell() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [markingAll, setMarkingAll] = useState(false)

  const userId = user?.id ?? null

  const close = useCallback(() => setOpen(false), [])
  const containerRef = useDismiss<HTMLDivElement>(open, close)

  // Yalnızca oturum açılışında (userId değiştiğinde) okunmamış sayısını bir kez çek
  useEffect(() => {
    let active = true
    if (!userId) {
      Promise.resolve().then(() => {
        if (!active) return
        setItems([])
        setUnreadCount(0)
        setOpen(false)
      })
      return () => {
        active = false
      }
    }

    getUnreadNotificationCount(userId)
      .then((count) => {
        if (active) setUnreadCount(count)
      })
      .catch(() => undefined)

    return () => {
      active = false
    }
  }, [userId])

  const loadLatest = useCallback(
    async (uid: string) => {
      setLoading(true)
      try {
        const res = await getNotifications(uid, 20)
        setItems(res.items)
        setUnreadCount(res.unreadCount)
      } catch {
        // Sessizce mevcut durumu koru
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  const handleToggle = () => {
    if (!userId) return
    const next = !open
    setOpen(next)
    if (next) {
      void loadLatest(userId)
    }
  }

  const handleItemClick = (item: AppNotification) => {
    setOpen(false)
    if (!item.is_read && userId) {
      setItems((prev) => prev.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)))
      setUnreadCount((prev) => Math.max(0, prev - 1))
      void markNotificationRead(item.id, userId).catch(() => undefined)
    }
    if (item.link && isSafeRootRelativePath(item.link)) {
      navigate(item.link)
    }
  }

  const handleMarkAllRead = async () => {
    if (!userId || markingAll || unreadCount === 0) return
    setMarkingAll(true)
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })))
    setUnreadCount(0)
    try {
      await markAllNotificationsRead(userId)
    } catch {
      void loadLatest(userId)
    } finally {
      setMarkingAll(false)
    }
  }

  if (!userId) return null

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label={unreadCount > 0 ? `Bildirimler (${unreadCount} okunmamış)` : 'Bildirimler'}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          'relative grid size-10 place-items-center rounded-xl border transition',
          open
            ? 'border-brand bg-card text-ink shadow-[0_0_0_3px_rgb(47_85_212/0.15)] dark:border-sun dark:bg-[#192b5e] dark:shadow-[0_0_0_3px_rgb(245_184_46/0.2)]'
            : 'border-line-strong bg-card text-ink hover:border-ink dark:hover:border-sun/60',
        )}
      >
        <Bell className="size-[18px]" aria-hidden />
        {unreadCount > 0 && (
          <span
            aria-hidden
            className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] leading-none font-extrabold text-white ring-2 ring-paper dark:ring-[#12204a]"
          >
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Bildirim listesi"
          className="fixed inset-x-3 top-[68px] z-50 origin-top-right animate-pop-in overflow-hidden rounded-2xl border border-line-strong bg-card shadow-[var(--shadow-pop)] sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96 dark:bg-[#192b5e] dark:ring-1 dark:ring-white/10"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <p className="text-sm font-extrabold text-ink">Bildirimler</p>
              {unreadCount > 0 && (
                <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                  {unreadCount} yeni
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-brand transition hover:bg-brand-soft disabled:opacity-50 dark:text-sun dark:hover:bg-white/10"
              >
                <CheckCheck className="size-3.5" aria-hidden />
                <span>Tümünü okundu işaretle</span>
              </button>
            )}
          </div>

          <div className="max-h-[68dvh] divide-y divide-line overflow-y-auto overscroll-contain sm:max-h-96">
            {loading && items.length === 0 ? (
              <div className="space-y-2.5 p-4" aria-hidden>
                {Array.from({ length: 3 }, (_, i) => (
                  <div key={i} className="skeleton h-14 w-full rounded-xl" />
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-paper-deep text-muted dark:bg-[#12204a]">
                  <Bell className="size-5" aria-hidden />
                </span>
                <p className="mt-3 text-sm font-bold text-ink">Henüz bildirimin yok</p>
                <p className="mt-1 text-xs text-muted">
                  Forum konularına yanıt geldiğinde veya yorumların beğenildiğinde burada görünür.
                </p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  onClick={() => handleItemClick(item)}
                  className={cn(
                    'flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-paper-deep/75 dark:hover:bg-[#0d1838]/85',
                    !item.is_read && 'bg-brand-soft/35 dark:bg-sun/10',
                  )}
                >
                  <div className="relative mt-0.5 shrink-0">
                    {item.actor ? (
                      <Avatar name={item.actor.full_name} src={item.actor.avatar_url} size="sm" />
                    ) : (
                      <span className="grid size-8 place-items-center rounded-full bg-paper-deep text-ink dark:bg-[#12204a]">
                        <Bell className="size-4" aria-hidden />
                      </span>
                    )}
                    <span className="absolute -right-1 -bottom-1">
                      <NotificationTypeBadge type={item.type} />
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={cn(
                          'text-[13px] leading-snug break-words',
                          item.is_read ? 'font-semibold text-ink-soft' : 'font-bold text-ink',
                        )}
                      >
                        {item.title}
                      </p>
                      {!item.is_read && (
                        <span
                          className="mt-1.5 size-2 shrink-0 rounded-full bg-brand dark:bg-sun"
                          aria-label="Okunmadı"
                        />
                      )}
                    </div>
                    {item.body && (
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed break-words text-muted">{item.body}</p>
                    )}
                    <p className="mt-1 text-[11px] font-medium text-muted">{timeAgo(item.created_at)}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
