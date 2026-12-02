import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { getSiteUrl, isDemoMode, supabase } from '../lib/supabase'
import { isBanActive, isSafeHttpsUrl } from '../lib/utils'
import { getDemoProfile } from '../data/mockData'
import {
  fetchProfile,
  getDemoProfilePatch,
  getDemoStreakState,
  getDemoStudySeconds,
  incrementStudySeconds,
  updateProfile as apiUpdateProfile,
  type ProfilePatch,
} from '../services/api'
import type { Profile, Role, StudyProgressUpdate } from '../types'

export type AuthMode = 'login' | 'register' | 'forgot'

export type SignUpPayload = {
  fullName: string
  username: string
  school: string
  grade: string
  email: string
  password: string
  requestedTeacher?: boolean
}

type AuthUser = { id: string; email: string | null }

/** Kullanıcının zorunlu onboarding alanlarından (`username`, `school`, `grade`) biri eksik mi? */
export function isProfileIncomplete(profile: Profile | null | undefined): boolean {
  if (!profile) return true
  return !profile.username?.trim() || !profile.school?.trim() || !profile.grade?.trim()
}

function extractOAuthUserMeta(meta: Record<string, unknown>): { fullName: string | null; avatarUrl: string | null } {
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    null
  const fullName = rawName ? rawName.slice(0, 120) : null

  const rawAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null
  const avatarUrl = rawAvatar && isSafeHttpsUrl(rawAvatar) && rawAvatar.length <= 2048 ? rawAvatar : null

  return { fullName, avatarUrl }
}

type AuthContextValue = {
  user: AuthUser | null
  profile: Profile | null
  /** İlk oturum kontrolü sürüyor mu? */
  loading: boolean
  /** Oturum açıldıktan sonra kullanıcı profili veritabanından yükleniyor mu? */
  profileLoading: boolean
  /** Zorunlu profil alanları (`username`, `school`, `grade`) eksik mi? */
  needsOnboarding: boolean
  /** Kullanıcının hesabı aktif olarak kısıtlanmış (banlı) mı? */
  isBanned: boolean
  isDemo: boolean
  role: Role | null
  isStaff: boolean
  isAdmin: boolean
  signInWithGoogle: (next?: string) => Promise<void>
  signInWithEmail: (email: string, password: string) => Promise<void>
  signUpWithEmail: (payload: SignUpPayload) => Promise<{ needsConfirmation: boolean }>
  sendPasswordReset: (email: string) => Promise<void>
  updatePassword: (password: string) => Promise<void>
  signInAsDemo: (role: 'student' | 'admin') => void
  signOut: () => Promise<void>
  updateProfile: (patch: ProfilePatch) => Promise<void>
  syncStreakProgress: (
    patch: Pick<StudyProgressUpdate, 'current_streak' | 'longest_streak' | 'last_streak_date'>,
  ) => void
  // Giriş modalı
  authModal: { open: boolean; mode: AuthMode }
  openAuth: (mode?: AuthMode) => void
  closeAuth: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

const DEMO_KEY = 'biders:demo-session'

/** Supabase Auth hata mesajlarını Türkçeye çevirir */
export function translateAuthError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('invalid login credentials')) return 'E-posta adresi veya şifre hatalı.'
  if (m.includes('email not confirmed')) return 'E-posta adresiniz henüz doğrulanmamış. Gelen kutunuzu kontrol edin.'
  if (m.includes('user already registered')) return 'Bu e-posta adresiyle zaten bir hesap var. Giriş yapmayı deneyin.'
  if (m.includes('password should be at least')) return 'Şifre en az 8 karakter olmalıdır.'
  if (m.includes('password cannot be longer') || m.includes('72 characters')) return 'Şifre en fazla 72 karakter olabilir.'
  if (m.includes('rate limit') || m.includes('too many')) return 'Çok fazla deneme yapıldı. Lütfen birkaç dakika sonra tekrar deneyin.'
  if (m.includes('provider is not enabled')) return 'Google ile giriş bu proje için henüz etkinleştirilmemiş.'
  if (m.includes('otp_expired') || m.includes('token has expired') || m.includes('invalid or has expired')) {
    return 'Doğrulama bağlantısının süresi dolmuş veya daha önce kullanılmış. Hesabınız doğrulandıysa doğrudan e-posta ve şifrenizle giriş yapabilirsiniz.'
  }
  if (m.includes('code verifier') || m.includes('code_verifier') || m.includes('pkce')) {
    return 'Hesabınız doğrulandıysa doğrudan e-posta ve şifrenizle giriş yapabilirsiniz.'
  }
  if (m.includes('network') || m.includes('failed to fetch')) return 'Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edin.'
  return message
}

function loadDemoProfile(role: 'student' | 'admin'): Profile {
  const base = getDemoProfile(role)
  const streak = getDemoStreakState(base.id, base)
  return {
    ...base,
    ...getDemoProfilePatch(base.id),
    study_seconds: getDemoStudySeconds(base.id, base.study_seconds ?? 0),
    current_streak: streak.current_streak,
    longest_streak: streak.longest_streak,
    last_streak_date: streak.last_streak_date,
    daily_study_seconds: streak.daily_study_seconds,
    daily_study_date: streak.daily_study_date,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [demoRole, setDemoRole] = useState<'student' | 'admin' | null>(() => {
    if (!isDemoMode) return null
    const saved = localStorage.getItem(DEMO_KEY)
    return saved === 'student' || saved === 'admin' ? saved : null
  })
  const [profile, setProfile] = useState<Profile | null>(() => (demoRole ? loadDemoProfile(demoRole) : null))
  const [loading, setLoading] = useState(!isDemoMode)
  const [authModal, setAuthModal] = useState<{ open: boolean; mode: AuthMode }>({ open: false, mode: 'login' })

  // --- Supabase oturum takibi -------------------------------------------
  useEffect(() => {
    if (!supabase) return
    let active = true
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) setSession(data.session)
      })
      .catch(() => undefined)
      .finally(() => active && setLoading(false))

    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      // Not: Bu geri çağırmada doğrudan async Supabase çağrısı yapılmaz (kilitlenme riski).
      setSession(next)
      setLoading(false)
    })
    return () => {
      active = false
      data.subscription.unsubscribe()
    }
  }, [])

  const userId = session?.user.id ?? null

  // --- Profil yükleme ----------------------------------------------------
  useEffect(() => {
    if (!supabase) return
    if (!userId || !session) {
      setProfile(null)
      return
    }
    let active = true
    const meta = (session.user.user_metadata ?? {}) as Record<string, unknown>
    const oauth = extractOAuthUserMeta(meta)
    const rawMetaUsername = typeof meta.username === 'string' ? meta.username.trim().toLowerCase() : ''
    const metaUsername = /^[a-z0-9_.]{3,30}$/.test(rawMetaUsername) ? rawMetaUsername : null
    const metaSchool = typeof meta.school === 'string' && meta.school.trim() ? meta.school.trim().slice(0, 160) : null
    const metaGrade = typeof meta.grade === 'string' && meta.grade.trim() ? meta.grade.trim().slice(0, 40) : null
    const metaRequestedTeacher = meta.requested_teacher === true
    const fallbackName = oauth.fullName ?? session.user.email?.split('@')[0]?.slice(0, 120) ?? null
    const fallback: Profile = {
      id: userId,
      full_name: fallbackName,
      username: metaUsername,
      avatar_url: oauth.avatarUrl,
      bio: null,
      school: metaSchool,
      grade: metaGrade,
      role: 'student',
      requested_teacher: metaRequestedTeacher,
      study_seconds: 0,
      created_at: session.user.created_at,
    }
    fetchProfile(userId)
      .then(async (p) => {
        if (!active) return
        if (!p) {
          setProfile({ ...fallback, email: session.user.email ?? null })
          const initialPatch: ProfilePatch = {}
          if (fallback.full_name) initialPatch.full_name = fallback.full_name
          if (fallback.avatar_url) initialPatch.avatar_url = fallback.avatar_url
          if (metaUsername) initialPatch.username = metaUsername
          if (metaSchool) initialPatch.school = metaSchool
          if (metaGrade) initialPatch.grade = metaGrade
          if (metaRequestedTeacher) initialPatch.requested_teacher = true
          if (Object.keys(initialPatch).length > 0) {
            try {
              const created = await apiUpdateProfile(userId, initialPatch)
              if (active && created) setProfile({ ...created, email: session.user.email ?? null })
            } catch {
              const { username: _omit, ...restInitial } = initialPatch
              if (Object.keys(restInitial).length > 0) {
                void apiUpdateProfile(userId, restInitial).catch(() => undefined)
              }
            }
          }
          return
        }

        // Yalnızca henüz tamamlanmamış profillerde eksik ad/fotoğrafı OAuth'tan doldur;
        // e-posta kaydından gelen zorunlu alanları ve öğretmen başvurusunu da senkronize et.
        const syncPatch: ProfilePatch = {}
        if (isProfileIncomplete(p)) {
          if (!p.full_name?.trim() && oauth.fullName) syncPatch.full_name = oauth.fullName
          if (!p.avatar_url?.trim() && oauth.avatarUrl) syncPatch.avatar_url = oauth.avatarUrl
        }
        if (!p.username && metaUsername) syncPatch.username = metaUsername
        if (!p.school && metaSchool) syncPatch.school = metaSchool
        if (!p.grade && metaGrade) syncPatch.grade = metaGrade
        if (!p.requested_teacher && p.role === 'student' && metaRequestedTeacher) {
          syncPatch.requested_teacher = true
        }

        if (Object.keys(syncPatch).length > 0) {
          try {
            const synced = await apiUpdateProfile(userId, syncPatch)
            if (active) setProfile({ ...(synced ?? { ...p, ...syncPatch }), email: session.user.email ?? null })
            return
          } catch {
            // Kullanıcı adı çakışması gibi durumlarda kalan alanları yine de senkronize et
            const { username: _omit, ...restPatch } = syncPatch
            if (Object.keys(restPatch).length > 0) {
              try {
                const syncedRest = await apiUpdateProfile(userId, restPatch)
                if (active) setProfile({ ...(syncedRest ?? { ...p, ...restPatch }), email: session.user.email ?? null })
                return
              } catch {
                // Sessizce mevcut profili kullan
              }
            }
          }
        }

        if (active) setProfile({ ...p, email: session.user.email ?? null })
      })
      .catch((err) => {
        console.warn('[Bi Ders!] Profil okunamadı (schema.sql çalıştırıldı mı?):', err)
        if (active) setProfile({ ...fallback, email: session.user.email ?? null })
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId])

  // --- Eylemler ----------------------------------------------------------
  const requireClient = () => {
    if (!supabase) throw new Error('Demo Modu: Gerçek giriş için Supabase yapılandırılmalı. Aşağıdaki demo hesaplarını kullanabilirsiniz.')
    return supabase
  }

  const signInWithGoogle = useCallback(async (next?: string) => {
    const client = requireClient()
    const redirectTo = `${getSiteUrl()}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ''}`
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, queryParams: { prompt: 'select_account' } },
    })
    if (error) throw new Error(translateAuthError(error.message))
  }, [])

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    if (password.length < 8 || password.length > 72) {
      throw new Error('Şifre 8 ile 72 karakter arasında olmalıdır.')
    }
    const client = requireClient()
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password })
    if (error) throw new Error(translateAuthError(error.message))
  }, [])

  const signUpWithEmail = useCallback(async (payload: SignUpPayload) => {
    if (payload.password.length < 8 || payload.password.length > 72) {
      throw new Error('Şifre 8 ile 72 karakter arasında olmalıdır.')
    }
    const client = requireClient()
    const cleanFullName = payload.fullName.trim()
    const cleanUsername = payload.username.trim().toLowerCase()
    const cleanSchool = payload.school.trim()
    const cleanGrade = payload.grade.trim()

    const metadata: Record<string, unknown> = {
      full_name: cleanFullName,
      username: cleanUsername,
      school: cleanSchool,
      grade: cleanGrade,
      ...(payload.requestedTeacher ? { requested_teacher: true } : {}),
    }

    const { data, error } = await client.auth.signUp({
      email: payload.email.trim(),
      password: payload.password,
      options: {
        data: metadata,
        emailRedirectTo: `${getSiteUrl()}/auth/callback`,
      },
    })
    if (error) throw new Error(translateAuthError(error.message))

    if (data.session && data.user) {
      try {
        await apiUpdateProfile(data.user.id, {
          full_name: cleanFullName,
          username: cleanUsername,
          school: cleanSchool,
          grade: cleanGrade,
          ...(payload.requestedTeacher ? { requested_teacher: true } : {}),
        })
      } catch {
        // Profil tetikleyicisi henüz tamamlanmadıysa oturum açılışında senkronize edilir
      }
    }

    return { needsConfirmation: !data.session }
  }, [])

  const sendPasswordReset = useCallback(async (email: string) => {
    const client = requireClient()
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${getSiteUrl()}/auth/callback?next=/sifre-yenile`,
    })
    if (error) throw new Error(translateAuthError(error.message))
  }, [])

  const updatePassword = useCallback(async (password: string) => {
    if (password.length < 8 || password.length > 72) {
      throw new Error('Şifre 8 ile 72 karakter arasında olmalıdır.')
    }
    const client = requireClient()
    const { error } = await client.auth.updateUser({ password })
    if (error) throw new Error(translateAuthError(error.message))
  }, [])

  const signInAsDemo = useCallback((role: 'student' | 'admin') => {
    if (!isDemoMode) return
    localStorage.setItem(DEMO_KEY, role)
    setDemoRole(role)
    setProfile(loadDemoProfile(role))
  }, [])

  const signOut = useCallback(async () => {
    if (isDemoMode) {
      localStorage.removeItem(DEMO_KEY)
      setDemoRole(null)
      setProfile(null)
      return
    }
    await supabase?.auth.signOut()
    setProfile(null)
  }, [])

  const updateProfile = useCallback(
    async (patch: ProfilePatch) => {
      const targetId = profile?.id ?? session?.user.id ?? null
      if (!targetId) throw new Error('Oturum bulunamadı. Lütfen yeniden giriş yapın.')
      const updated = await apiUpdateProfile(targetId, patch)
      setProfile((prev) => {
        if (prev) {
          return { ...prev, ...(updated ?? patch), email: prev.email }
        }
        if (updated) {
          return { ...updated, email: session?.user.email ?? null }
        }
        return prev
      })
    },
    [profile, session],
  )

  const syncStreakProgress = useCallback(
    (patch: Pick<StudyProgressUpdate, 'current_streak' | 'longest_streak' | 'last_streak_date'>) => {
      setProfile((prev) => {
        if (!prev) return prev
        return {
          ...prev,
          ...(patch.current_streak !== undefined ? { current_streak: patch.current_streak } : {}),
          ...(patch.longest_streak !== undefined ? { longest_streak: patch.longest_streak } : {}),
          ...(patch.last_streak_date !== undefined ? { last_streak_date: patch.last_streak_date } : {}),
        }
      })
    },
    [],
  )

  const openAuth = useCallback((mode: AuthMode = 'login') => setAuthModal({ open: true, mode }), [])
  const closeAuth = useCallback(() => setAuthModal((s) => ({ ...s, open: false })), [])

  // --- Türetilmiş değerler ----------------------------------------------
  const user: AuthUser | null = isDemoMode
    ? demoRole && profile
      ? { id: profile.id, email: profile.email ?? null }
      : null
    : session
      ? { id: session.user.id, email: session.user.email ?? null }
      : null

  const activeUserId = user?.id ?? null

  // --- Aktif sekme çalışma süresi takibi (her 60 sn'de sessiz RPC) ------
  useEffect(() => {
    if (!activeUserId || typeof document === 'undefined') return

    let timerId: number | undefined
    let inFlight = false
    let disposed = false

    const tick = () => {
      if (disposed || inFlight || document.visibilityState !== 'visible') return
      inFlight = true
      void incrementStudySeconds(60, activeUserId)
        .then((progress) => {
          if (disposed || !progress) return
          setProfile((prev) =>
            prev && prev.id === activeUserId
              ? {
                  ...prev,
                  study_seconds: progress.study_seconds,
                  ...(progress.daily_study_seconds !== undefined
                    ? { daily_study_seconds: progress.daily_study_seconds }
                    : {}),
                  ...(progress.daily_study_date !== undefined
                    ? { daily_study_date: progress.daily_study_date }
                    : {}),
                  ...(progress.current_streak !== undefined ? { current_streak: progress.current_streak } : {}),
                  ...(progress.longest_streak !== undefined ? { longest_streak: progress.longest_streak } : {}),
                  ...(progress.last_streak_date !== undefined ? { last_streak_date: progress.last_streak_date } : {}),
                }
              : prev,
          )
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false
        })
    }

    const startTimer = () => {
      if (timerId !== undefined || document.visibilityState !== 'visible') return
      timerId = window.setInterval(tick, 60_000)
    }

    const stopTimer = () => {
      if (timerId !== undefined) {
        window.clearInterval(timerId)
        timerId = undefined
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        startTimer()
      } else {
        stopTimer()
      }
    }

    startTimer()
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      disposed = true
      stopTimer()
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [activeUserId])

  const profileLoading = Boolean(!isDemoMode && userId && profile?.id !== userId)
  const activeProfile = user && (!userId || profile?.id === userId) ? profile : null
  const isBanned = Boolean(
    user && activeProfile && activeProfile.role !== 'admin' && isBanActive(activeProfile),
  )
  const needsOnboarding = Boolean(
    user && !loading && !profileLoading && !isBanned && isProfileIncomplete(activeProfile),
  )
  const role = user ? (activeProfile?.role ?? 'student') : null

  // Sekme odaklandığında ban / rol güncellemelerini sessizce tazele
  useEffect(() => {
    if (!supabase || !userId || !session) return
    let active = true
    const onFocus = () => {
      fetchProfile(userId)
        .then((p) => {
          if (active && p) {
            setProfile((prev) => ({ ...(prev ?? p), ...p, email: session.user.email ?? prev?.email ?? null }))
          }
        })
        .catch(() => undefined)
    }
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.removeEventListener('focus', onFocus)
    }
  }, [userId, session])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile: activeProfile,
      loading,
      profileLoading,
      needsOnboarding,
      isBanned,
      isDemo: isDemoMode,
      role,
      isStaff: role === 'teacher' || role === 'admin',
      isAdmin: role === 'admin',
      signInWithGoogle,
      signInWithEmail,
      signUpWithEmail,
      sendPasswordReset,
      updatePassword,
      signInAsDemo,
      signOut,
      updateProfile,
      syncStreakProgress,
      authModal,
      openAuth,
      closeAuth,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.id, activeProfile, loading, profileLoading, needsOnboarding, isBanned, role, authModal, updateProfile],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth, AuthProvider içinde kullanılmalıdır.')
  return ctx
}
