import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useLocation } from 'react-router-dom'
import { BookOpen, CheckCircle2, GraduationCap, LogOut, Sparkles } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useLockBody } from '../../hooks'
import { cn, slugify } from '../../lib/utils'
import { Avatar } from '../ui/Display'
import { Button } from '../ui/Button'
import { Alert } from '../ui/Feedback'

type AccountKind = 'student' | 'teacher'

const STUDENT_GRADE_PRESETS = ['5. Sınıf', '6. Sınıf', '7. Sınıf', '8. Sınıf / LGS']
const TEACHER_BRANCH_PRESETS = [
  'Türkçe',
  'Matematik',
  'Fen Bilimleri',
  'Sosyal Bilgiler',
  'İngilizce',
  'Din Kültürü',
  'İnkılap Tarihi',
]

function suggestUsername(fullName: string, email?: string | null): string {
  const baseSource = fullName.trim() || email?.split('@')[0] || ''
  const slug = slugify(baseSource).replace(/-/g, '.')
  const cleaned = slug.replace(/[^a-z0-9_.]/g, '').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '')
  if (cleaned.length >= 3) return cleaned.slice(0, 24)
  return ''
}

/**
 * Giriş yapmış kullanıcının `username`, `school` veya `grade` alanlarından biri eksikse
 * site içinde gezinmeden önce gösterilen kapatılamayan "Profilini Tamamla" ekranı/modalı.
 */
export function ProfileOnboardingModal() {
  const { user, profile, needsOnboarding, updateProfile, signOut } = useAuth()
  const location = useLocation()
  const dialogRef = useRef<HTMLDivElement>(null)

  const isAuthHandshakeRoute =
    location.pathname.startsWith('/auth/callback') || location.pathname.startsWith('/sifre-yenile')
  const open = Boolean(user && profile && needsOnboarding && !isAuthHandshakeRoute)

  useLockBody(open)

  const [accountKind, setAccountKind] = useState<AccountKind>('student')
  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [school, setSchool] = useState('')
  const [grade, setGrade] = useState('')
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const initializedForUser = useRef<string | null>(null)

  useEffect(() => {
    if (!open || !profile) return
    if (initializedForUser.current === profile.id) return
    initializedForUser.current = profile.id
    const initialKind: AccountKind =
      profile.role === 'teacher' || profile.role === 'admin' || profile.requested_teacher ? 'teacher' : 'student'
    setAccountKind(initialKind)
    setFullName(profile.full_name ?? '')
    setUsername(profile.username ?? '')
    setSchool(profile.school ?? '')
    setGrade(profile.grade ?? '')
    setTouched(false)
    setError(null)
  }, [open, profile])

  useEffect(() => {
    if (!user) {
      initializedForUser.current = null
    }
  }, [user])

  // Escape ile kapanmayı engelle ve klavye odağını modal içinde tut
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )
        const first = focusables[0]
        const last = focusables[focusables.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last?.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first?.focus()
        }
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    requestAnimationFrame(() => {
      dialogRef.current?.querySelector<HTMLElement>('input')?.focus()
    })
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [open])

  const suggestedUsername = useMemo(() => suggestUsername(fullName, profile?.email), [fullName, profile?.email])

  if (!open || !profile) return null

  const cleanUsername = username.trim().toLowerCase()
  const nameInvalid = touched && (fullName.trim().length < 2 || fullName.trim().length > 120)
  const usernameInvalid = touched && !/^[a-z0-9_.]{3,30}$/.test(cleanUsername)
  const schoolInvalid = touched && (school.trim().length < 2 || school.trim().length > 160)
  const gradeInvalid = touched && (grade.trim().length < 2 || grade.trim().length > 40)

  const handleKindChange = (next: AccountKind) => {
    if (next === accountKind) return
    setAccountKind(next)
    if (next === 'teacher' && STUDENT_GRADE_PRESETS.includes(grade.trim())) {
      setGrade('')
    } else if (next === 'student' && TEACHER_BRANCH_PRESETS.includes(grade.trim())) {
      setGrade('')
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    setError(null)

    const trimmedName = fullName.trim()
    const trimmedSchool = school.trim()
    const trimmedGrade = grade.trim()

    if (trimmedName.length < 2 || trimmedName.length > 120) return
    if (!/^[a-z0-9_.]{3,30}$/.test(cleanUsername)) return
    if (trimmedSchool.length < 2 || trimmedSchool.length > 160) return
    if (trimmedGrade.length < 2 || trimmedGrade.length > 40) return

    setSaving(true)
    try {
      await updateProfile({
        full_name: trimmedName,
        username: cleanUsername,
        school: trimmedSchool,
        grade: trimmedGrade,
        requested_teacher: profile.role === 'student' ? accountKind === 'teacher' : false,
      })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const presets = accountKind === 'teacher' ? TEACHER_BRANCH_PRESETS : STUDENT_GRADE_PRESETS

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-[#091129]/65 backdrop-blur-[3px] dark:bg-[#050a1a]/82" aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-title"
        aria-describedby="onboarding-subtitle"
        className="relative max-h-[94dvh] w-full animate-pop-in overflow-y-auto rounded-t-3xl border border-line bg-paper p-6 shadow-[var(--shadow-pop)] dark:bg-card sm:max-w-[540px] sm:rounded-3xl sm:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <Avatar name={fullName || profile.full_name} src={profile.avatar_url} size="lg" />
            <div>
              <span className="inline-flex items-center gap-1 rounded-full bg-sun-soft px-2.5 py-0.5 text-xs font-bold text-sun-dark dark:bg-sun/20 dark:text-sun">
                <Sparkles className="size-3.5" aria-hidden /> Son bir adım
              </span>
              <h2 id="onboarding-title" className="mt-1 text-2xl font-extrabold text-ink">
                Profilini Tamamla
              </h2>
              {profile.email && <p className="text-xs text-muted">{profile.email}</p>}
            </div>
          </div>
        </div>

        <p id="onboarding-subtitle" className="mt-3 text-sm leading-relaxed text-muted">
          Bi Ders! içeriklerine devam etmeden önce seni daha iyi tanımamız için aşağıdaki zorunlu bilgileri doldur.
          Bu bilgileri dilediğin zaman profil sayfandan güncelleyebilirsin.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          {/* Öğrenciyim / Öğretmenim seçimi */}
          <fieldset>
            <legend className="label">Hesap Türü *</legend>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                aria-pressed={accountKind === 'student'}
                onClick={() => handleKindChange('student')}
                className={cn(
                  'flex items-center gap-2.5 rounded-2xl border p-3 text-left transition',
                  accountKind === 'student'
                    ? 'border-ink bg-sun-soft text-ink shadow-[0_2px_0_0_var(--color-ink)] dark:border-sun dark:bg-[#1b2e66] dark:shadow-none'
                    : 'border-line-strong bg-card text-ink-soft hover:border-ink/60 dark:hover:border-sun/50',
                )}
              >
                <span
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-xl',
                    accountKind === 'student'
                      ? 'bg-[#12204a] text-sun dark:bg-sun dark:text-[#12204a]'
                      : 'bg-paper-deep text-muted',
                  )}
                  aria-hidden
                >
                  <GraduationCap className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-extrabold text-ink">Öğrenciyim</span>
                  <span className="block truncate text-xs text-muted">Ders, test &amp; forum</span>
                </span>
              </button>

              <button
                type="button"
                aria-pressed={accountKind === 'teacher'}
                onClick={() => handleKindChange('teacher')}
                className={cn(
                  'flex items-center gap-2.5 rounded-2xl border p-3 text-left transition',
                  accountKind === 'teacher'
                    ? 'border-ink bg-sun-soft text-ink shadow-[0_2px_0_0_var(--color-ink)] dark:border-sun dark:bg-[#1b2e66] dark:shadow-none'
                    : 'border-line-strong bg-card text-ink-soft hover:border-ink/60 dark:hover:border-sun/50',
                )}
              >
                <span
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-xl',
                    accountKind === 'teacher'
                      ? 'bg-[#12204a] text-sun dark:bg-sun dark:text-[#12204a]'
                      : 'bg-paper-deep text-muted',
                  )}
                  aria-hidden
                >
                  <BookOpen className="size-5" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-extrabold text-ink">Öğretmenim</span>
                  <span className="block truncate text-xs text-muted">İçerik &amp; zümre</span>
                </span>
              </button>
            </div>
            {accountKind === 'teacher' && profile.role === 'student' && (
              <p className="mt-2 rounded-xl border border-brand/25 bg-brand-soft/60 px-3 py-2 text-xs font-medium text-brand-dark dark:border-sun/30 dark:bg-[#152555] dark:text-ink-soft">
                Öğretmen başvurunuz kaydedilecek; yönetici onayının ardından içerik ve test ekleme paneli hesabınıza açılacaktır.
              </p>
            )}
          </fieldset>

          {/* Ad Soyad & Kullanıcı Adı */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="onb-fullname" className="label">
                Ad Soyad *
              </label>
              <input
                id="onb-fullname"
                className="input"
                autoComplete="name"
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={nameInvalid}
                placeholder="Örn. Elif Yılmaz"
              />
              {nameInvalid && (
                <p className="mt-1 text-xs font-medium text-danger">Lütfen adınızı ve soyadınızı girin (en az 2 karakter).</p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="onb-username" className="label">
                  Kullanıcı Adı *
                </label>
                {!username.trim() && suggestedUsername && (
                  <button
                    type="button"
                    onClick={() => setUsername(suggestedUsername)}
                    className="mb-1 text-xs font-semibold text-brand hover:underline dark:text-sun"
                  >
                    Öner: {suggestedUsername}
                  </button>
                )}
              </div>
              <input
                id="onb-username"
                className="input"
                autoComplete="username"
                maxLength={30}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                aria-invalid={usernameInvalid}
                placeholder="ornek.kullanici"
              />
              {usernameInvalid ? (
                <p className="mt-1 text-xs font-medium text-danger">
                  3–30 karakter; yalnızca küçük harf, rakam, &quot;_&quot; ve &quot;.&quot; kullanılabilir.
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-muted">Küçük harf, rakam, nokta ve alt çizgi (3–30 karakter).</p>
              )}
            </div>
          </div>

          {/* Okul */}
          <div>
            <label htmlFor="onb-school" className="label">
              Okul *
            </label>
            <input
              id="onb-school"
              className="input"
              autoComplete="organization"
              maxLength={160}
              value={school}
              onChange={(e) => setSchool(e.target.value)}
              aria-invalid={schoolInvalid}
              placeholder={accountKind === 'teacher' ? 'Görev yaptığınız okul' : 'Okuduğunuz ortaokul / kurum'}
            />
            {schoolInvalid && <p className="mt-1 text-xs font-medium text-danger">Lütfen okul adını yazın.</p>}
          </div>

          {/* Sınıf / Hedef veya Branş */}
          <div>
            <label htmlFor="onb-grade" className="label">
              {accountKind === 'teacher' ? 'Branş *' : 'Sınıf / Hedef *'}
            </label>
            <input
              id="onb-grade"
              className="input"
              maxLength={40}
              value={grade}
              onChange={(e) => setGrade(e.target.value)}
              aria-invalid={gradeInvalid}
              placeholder={accountKind === 'teacher' ? 'Örn. Matematik, Fen Bilimleri' : 'Örn. 8. Sınıf / LGS'}
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {presets.map((item) => {
                const selected = grade.trim() === item
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setGrade(item)}
                    className={cn(
                      'rounded-full border px-2.5 py-1 text-xs font-semibold transition',
                      selected
                        ? 'border-ink bg-ink text-paper dark:border-sun dark:bg-sun dark:text-[#12204a]'
                        : 'border-line-strong bg-card text-ink-soft hover:border-ink hover:text-ink dark:hover:border-sun/60',
                    )}
                  >
                    {item}
                  </button>
                )
              })}
            </div>
            {gradeInvalid && (
              <p className="mt-1 text-xs font-medium text-danger">
                {accountKind === 'teacher' ? 'Lütfen branşınızı girin.' : 'Lütfen sınıf veya hedef bilginizi girin.'}
              </p>
            )}
          </div>

          {error && <Alert tone="error">{error}</Alert>}

          <div className="pt-1">
            <Button
              id="onb-submit"
              type="submit"
              size="lg"
              className="w-full"
              loading={saving}
              icon={<CheckCircle2 className="size-4" aria-hidden />}
            >
              Profilimi Tamamla ve Başla
            </Button>
          </div>
        </form>

        <div className="mt-4 border-t border-line pt-3 text-center">
          <button
            type="button"
            disabled={saving}
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted transition hover:text-danger disabled:opacity-50"
          >
            <LogOut className="size-3.5" aria-hidden /> Farklı bir hesapla giriş yap (Çıkış yap)
          </button>
        </div>
      </div>
    </div>
  )
}
