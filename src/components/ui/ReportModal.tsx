import { useEffect, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, Flag, X } from 'lucide-react'
import { useLockBody } from '../../hooks'
import { createReport } from '../../services/api'
import { cn } from '../../lib/utils'
import { Button } from './Button'
import { Alert } from './Feedback'
import type { ReportTargetType } from '../../types'

const PRESET_REASONS = [
  'Uygunsuz dil, hakaret veya zorbalık',
  'Spam, reklam veya alakasız bağlantı',
  'Konu dışı veya yanıltıcı paylaşım',
  'Kişisel veri veya gizlilik ihlali',
  'Diğer',
] as const

export function ReportModal({
  targetType,
  targetId,
  targetUserId,
  targetLabel,
  reporterId,
  onClose,
}: {
  targetType: ReportTargetType
  targetId: string
  targetUserId?: string | null
  targetLabel?: string
  reporterId: string
  onClose: () => void
}) {
  useLockBody(true)
  const [selectedPreset, setSelectedPreset] = useState<string>(PRESET_REASONS[0])
  const [details, setDetails] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)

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

    const cleanDetails = details.trim()
    if (selectedPreset === 'Diğer' && cleanDetails.length < 5) {
      setError('Lütfen "Diğer" seçeneği için kısaca şikayet açıklamasını yazın.')
      return
    }

    const composedReason =
      selectedPreset === 'Diğer'
        ? cleanDetails
        : cleanDetails
          ? `${selectedPreset} — ${cleanDetails}`
          : selectedPreset

    setBusy(true)
    try {
      await createReport(
        {
          target_type: targetType,
          target_id: targetId,
          target_user_id: targetUserId ?? null,
          reason: composedReason,
        },
        reporterId,
      )
      setSubmitted(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  if (typeof document === 'undefined') return null

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 animate-fade-in bg-[#091129]/60 backdrop-blur-[2px] dark:bg-[#050a1a]/80"
        onClick={() => !busy && onClose()}
        aria-hidden
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-modal-title"
        className="relative max-h-[92dvh] w-full max-w-md animate-pop-in overflow-x-hidden overflow-y-auto rounded-t-3xl border border-line-strong bg-paper p-5 shadow-[var(--shadow-pop)] sm:rounded-3xl sm:p-6"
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

        {submitted ? (
          <div className="py-4 text-center">
            <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-success-soft text-success">
              <CheckCircle2 className="size-6" aria-hidden />
            </span>
            <h2 id="report-modal-title" className="mt-3 text-xl font-extrabold text-ink">
              Bildiriminiz Alındı
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-muted">
              Topluluk güvenliğine katkınız için teşekkürler. Yönetici ekibimiz içeriği inceleyerek gerekli işlemi
              uygulayacaktır.
            </p>
            <div className="mt-5 flex justify-center">
              <Button type="button" onClick={onClose}>
                Tamam
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 pr-8">
              <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-danger-soft text-danger">
                <Flag className="size-5" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold tracking-wider text-danger uppercase">İçerik Bildir</p>
                <h2 id="report-modal-title" className="truncate text-lg font-extrabold text-ink">
                  {targetType === 'forum_post' ? 'Forum Gönderisini Raporla' : 'Yorumu Raporla'}
                </h2>
              </div>
            </div>

            {targetLabel && (
              <p className="mt-2.5 truncate rounded-xl border border-line bg-card px-3 py-2 text-xs text-muted">
                İçerik: <span className="font-semibold text-ink-soft">{targetLabel}</span>
              </p>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <fieldset>
                <legend className="label">Şikayet Sebebi Seçin</legend>
                <div className="mt-1.5 space-y-1.5">
                  {PRESET_REASONS.map((preset) => {
                    const checked = selectedPreset === preset
                    return (
                      <label
                        key={preset}
                        className={cn(
                          'flex cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition sm:text-sm',
                          checked
                            ? 'border-ink bg-sun-soft/65 text-ink dark:border-sun dark:bg-[#1e3168] dark:text-ink'
                            : 'border-line bg-card text-ink-soft hover:border-line-strong hover:text-ink',
                        )}
                      >
                        <input
                          type="radio"
                          name="report-reason"
                          value={preset}
                          checked={checked}
                          onChange={() => setSelectedPreset(preset)}
                          className="size-4 accent-brand"
                        />
                        <span className="min-w-0 break-words">{preset}</span>
                      </label>
                    )
                  })}
                </div>
              </fieldset>

              <div>
                <label htmlFor="report-details" className="label">
                  Açıklama {selectedPreset === 'Diğer' ? '*' : '(İsteğe bağlı)'}
                </label>
                <textarea
                  id="report-details"
                  rows={3}
                  maxLength={500}
                  disabled={busy}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder="Eklemek istediğiniz kısa bir not varsa yazabilirsiniz…"
                  className="input resize-y text-sm"
                />
              </div>

              {error && <Alert tone="error">{error}</Alert>}

              <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                <Button type="button" variant="ghost" disabled={busy} onClick={onClose} className="w-full sm:w-auto">
                  Vazgeç
                </Button>
                <Button
                  type="submit"
                  variant="danger"
                  loading={busy}
                  icon={<Flag className="size-4" aria-hidden />}
                  className="w-full sm:w-auto"
                >
                  Raporu Gönder
                </Button>
              </div>
            </form>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}
