import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock, FileWarning, LogOut, ShieldAlert } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLockBody } from '../../hooks'
import { formatDateTime, formatRemainingBanTime, isBanActive } from '../../lib/utils'
import { Button } from '../ui/Button'

/**
 * Giriş yapmış kullanıcının kendi hesabı aktif olarak kısıtlanmışsa (`is_banned === true` ve
 * `banned_until === null` veya `banned_until > now()`, admin hariç) uygulama genelinde yalnızca hesap
 * sahibine gösterilen kırmızı uyarı banner'ı ve detay popup'ı.
 * Not: Banner, Layout içindeki ortak sticky üst çubukta Header'ın hemen üstünde yer alır;
 * böylece kaydırma sırasında navbar ile asla üst üste binmez.
 */
export function BannedAccountModal() {
  const { user, profile, signOut } = useAuth()
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [dismissedKey, setDismissedKey] = useState<string | null>(null)

  const isOwner = Boolean(user && profile && profile.id === user.id && profile.role !== 'admin')
  const hasBanFlag = Boolean(isOwner && profile?.is_banned)

  useEffect(() => {
    if (!hasBanFlag) return
    const timer = window.setInterval(() => {
      setNowMs(Date.now())
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [hasBanFlag, profile?.banned_until])

  const activeBan = Boolean(isOwner && profile && isBanActive(profile, nowMs))
  const banSignature =
    activeBan && profile ? `${profile.id}:${profile.banned_until ?? 'permanent'}:${profile.ban_reason ?? ''}` : null
  const modalOpen = Boolean(activeBan && banSignature && dismissedKey !== banSignature)

  useLockBody(modalOpen)

  if (!activeBan || !profile || !banSignature) return null

  const remainingText = formatRemainingBanTime(profile.banned_until, nowMs)
  const reasonText = profile.ban_reason?.trim() || 'Topluluk ve kullanım kuralları ihlali.'

  return (
    <>
      <div
        role="alert"
        className="relative z-40 border-b border-red-900/30 bg-red-600 text-white shadow-xs dark:bg-red-700"
      >
        <div className="container-page flex flex-wrap items-center justify-between gap-2 py-2 text-xs sm:py-2.5 sm:text-sm">
          <div className="flex min-w-0 items-center gap-2 font-semibold">
            <ShieldAlert className="size-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">
              <strong>Hesabınız kısıtlanmıştır</strong> · Kalan süre: {remainingText}
            </span>
          </div>
          {!modalOpen && (
            <button
              type="button"
              onClick={() => setDismissedKey(null)}
              className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-bold text-white transition hover:bg-white/25"
            >
              Detayları Gör
            </button>
          )}
        </div>
      </div>

      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
            <div
              className="absolute inset-0 animate-fade-in bg-[#1a0508]/70 backdrop-blur-[3px]"
              aria-hidden
            />
            <div
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="banned-account-title"
              aria-describedby="banned-account-desc"
              className="relative max-h-[92dvh] w-full max-w-lg animate-pop-in overflow-y-auto rounded-t-3xl border-2 border-red-600 bg-paper shadow-[var(--shadow-pop)] sm:rounded-3xl dark:border-red-500"
            >
              {/* Kırmızı uyarı başlık şeridi */}
              <div className="bg-gradient-to-br from-red-600 via-red-700 to-rose-800 px-5 py-5 text-white sm:px-7 sm:py-6">
                <div className="flex items-center gap-3.5">
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-white/15 ring-1 ring-white/30 backdrop-blur-xs sm:size-12">
                    <ShieldAlert className="size-6 text-white" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold tracking-widest text-red-100 uppercase">
                      Hesap Güvenlik Bildirimi
                    </p>
                    <h2 id="banned-account-title" className="mt-0.5 font-display text-xl font-extrabold text-white sm:text-2xl">
                      Hesabınız kısıtlanmıştır
                    </h2>
                  </div>
                </div>
              </div>

              {/* Detaylar */}
              <div id="banned-account-desc" className="space-y-4 p-5 sm:p-7">
                <p className="text-sm leading-relaxed text-ink-soft">
                  Hesabınıza yönetici tarafından erişim kısıtlaması uygulanmıştır. Kısıtlama süresince forumda konu
                  açma, yorum yazma ve beğenme özellikleri devre dışıdır.
                </p>

                <div className="space-y-3 rounded-2xl border border-red-500/35 bg-red-50/90 p-4 dark:border-red-500/40 dark:bg-red-950/40">
                  <div className="flex items-start gap-3">
                    <FileWarning className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-extrabold tracking-wide text-red-700 uppercase dark:text-red-300">
                        Kısıtlanma Sebebi
                      </p>
                      <p className="mt-1 text-sm font-semibold break-words whitespace-pre-line text-ink">{reasonText}</p>
                    </div>
                  </div>

                  <div className="border-t border-red-500/20 pt-3 dark:border-red-500/30">
                    <div className="flex items-start gap-3">
                      <Clock className="mt-0.5 size-4 shrink-0 text-red-600 dark:text-red-400" aria-hidden />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-extrabold tracking-wide text-red-700 uppercase dark:text-red-300">
                          Kalan Süre
                        </p>
                        <p className="mt-1 text-base font-extrabold text-red-700 dark:text-red-300">{remainingText}</p>
                        {profile.banned_until && (
                          <p className="mt-0.5 text-xs text-muted">
                            Kısıtlama bitiş tarihi: {formatDateTime(profile.banned_until)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                  <Button type="button" variant="secondary" onClick={() => setDismissedKey(banSignature)}>
                    Anladım
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    onClick={() => void signOut()}
                    icon={<LogOut className="size-4" aria-hidden />}
                  >
                    Çıkış Yap
                  </Button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
