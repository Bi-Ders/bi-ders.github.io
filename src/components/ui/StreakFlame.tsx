import { useId } from 'react'
import { cn, getStreakStage } from '../../lib/utils'

type StreakFlameProps = {
  days: number
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  className?: string
  label?: string
}

const SIZE_CLASSES: Record<NonNullable<StreakFlameProps['size']>, string> = {
  xs: 'size-4',
  sm: 'size-5',
  md: 'size-6',
  lg: 'size-8',
  xl: 'size-10',
}

/**
 * Aşamalı özel tasarım SVG alev bileşeni (emoji kullanılmaz):
 * - 0 gün: Sönük / gri minik kor
 * - 1. gün: Minik kıvılcım / küçük alev
 * - 2., 3. ve 4. gün: Kademeli olarak büyüyen ve parlayan sıcak turuncu / altın alev
 * - 5+ gün: Canlı, güçlü ve hafif parıltılı mavi alev
 */
export function StreakFlame({ days, size = 'md', className, label }: StreakFlameProps) {
  const uid = useId().replace(/:/g, '')
  const safeDays = Number.isFinite(days) ? Math.max(0, Math.floor(days)) : 0
  const stage = getStreakStage(safeDays)

  const outerGradId = `sf-outer-${uid}`
  const midGradId = `sf-mid-${uid}`
  const auraGradId = `sf-aura-${uid}`

  const ariaProps = label
    ? ({ role: 'img', 'aria-label': label } as const)
    : ({ 'aria-hidden': true } as const)

  // 0 gün: Sönük / gri minik kor
  if (stage === 0) {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        className={cn('shrink-0 select-none', SIZE_CLASSES[size], className)}
        {...ariaProps}
      >
        <defs>
          <linearGradient id={outerGradId} x1="16" y1="11" x2="16" y2="27" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#94A3B8" />
            <stop offset="100%" stopColor="#64748B" />
          </linearGradient>
        </defs>
        <ellipse cx="16" cy="26.2" rx="6.2" ry="1.8" fill="#64748B" fillOpacity="0.28" />
        <path
          d="M16 12.2C14.3 14.9 11.4 17.2 11.4 20.7C11.4 23.5 13.5 25.6 16 25.6C18.5 25.6 20.6 23.5 20.6 20.7C20.6 17.2 17.7 14.9 16 12.2Z"
          fill={`url(#${outerGradId})`}
          opacity="0.72"
        />
        <path
          d="M16 17.4C15.1 18.8 13.9 19.9 13.9 21.6C13.9 22.9 14.8 23.9 16 23.9C17.2 23.9 18.1 22.9 18.1 21.6C18.1 19.9 16.9 18.8 16 17.4Z"
          fill="#CBD5E1"
          opacity="0.65"
        />
      </svg>
    )
  }

  // 1. gün: Minik kıvılcım / küçük alev
  if (stage === 1) {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        className={cn('shrink-0 select-none', SIZE_CLASSES[size], className)}
        {...ariaProps}
      >
        <defs>
          <radialGradient id={auraGradId} cx="50%" cy="62%" r="44%">
            <stop offset="0%" stopColor="#FB923C" stopOpacity="0.34" />
            <stop offset="100%" stopColor="#FB923C" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={outerGradId} x1="16" y1="9.5" x2="16" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FBBF24" />
            <stop offset="55%" stopColor="#F97316" />
            <stop offset="100%" stopColor="#EA580C" />
          </linearGradient>
        </defs>
        <circle cx="16" cy="19.5" r="9.5" fill={`url(#${auraGradId})`} className="streak-flame-aura" />
        <g className="streak-flame-body">
          <path
            d="M16 10C14 13.4 10.6 16.1 10.6 20.2C10.6 23.5 13 26 16 26C19 26 21.4 23.5 21.4 20.2C21.4 16.1 18 13.4 16 10Z"
            fill={`url(#${outerGradId})`}
          />
          <path
            d="M16 15.8C14.9 17.6 13.4 19.1 13.4 21.2C13.4 22.8 14.6 24.1 16 24.1C17.4 24.1 18.6 22.8 18.6 21.2C18.6 19.1 17.1 17.6 16 15.8Z"
            fill="#FEF08A"
          />
        </g>
        <circle cx="19.8" cy="9.2" r="1.15" fill="#FDE047" className="streak-flame-spark" />
      </svg>
    )
  }

  // 2., 3. ve 4. gün: Kademeli büyüyen ve parlayan sıcak turuncu / altın alev
  if (stage === 2 || stage === 3 || stage === 4) {
    const scaleFactor = stage === 2 ? 0.88 : stage === 3 ? 0.96 : 1.05
    const auraRadius = stage === 2 ? 11.5 : stage === 3 ? 13 : 14.5
    const auraStopOpacity = stage === 2 ? 0.36 : stage === 3 ? 0.48 : 0.62

    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        className={cn('shrink-0 select-none overflow-visible', SIZE_CLASSES[size], className)}
        {...ariaProps}
      >
        <defs>
          <radialGradient id={auraGradId} cx="50%" cy="58%" r="50%">
            <stop offset="0%" stopColor="#F59E0B" stopOpacity={auraStopOpacity} />
            <stop offset="65%" stopColor="#F97316" stopOpacity={auraStopOpacity * 0.38} />
            <stop offset="100%" stopColor="#EA580C" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={outerGradId} x1="16" y1="4" x2="16" y2="27.5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="42%" stopColor="#F97316" />
            <stop offset="100%" stopColor="#DC2626" />
          </linearGradient>
          <linearGradient id={midGradId} x1="16" y1="10" x2="16" y2="26.5" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FEF9C3" />
            <stop offset="55%" stopColor="#FACC15" />
            <stop offset="100%" stopColor="#FB923C" />
          </linearGradient>
        </defs>

        <circle cx="16" cy="18" r={auraRadius} fill={`url(#${auraGradId})`} className="streak-flame-aura" />

        <g className="streak-flame-body">
          <g transform={`translate(16 26.8) scale(${scaleFactor}) translate(-16 -26.8)`}>
            <path
              d="M16.4 4.4C16.9 7.8 15.1 9.9 13.7 11.7C12.8 10.7 12.4 9.5 12.5 8.3C9.4 11.1 7.6 15.1 7.6 19.1C7.6 23.9 11.4 27.4 16.1 27.4C20.9 27.4 24.4 23.8 24.4 18.9C24.4 13.7 21.1 8.8 16.4 4.4Z"
              fill={`url(#${outerGradId})`}
            />
            <path
              d="M16.1 10.8C17.2 13.3 19.9 15.6 19.9 19.4C19.9 22.4 18.2 24.8 16 24.8C13.8 24.8 12.1 22.5 12.1 19.6C12.1 17.2 13.5 15.4 14.6 13.8C14.8 14.7 15.4 15.3 16 15.6C15.6 14.1 15.5 12.4 16.1 10.8Z"
              fill={`url(#${midGradId})`}
            />
            {stage >= 3 && (
              <path
                d="M16 16.8C15 18.3 14.1 19.6 14.1 21.3C14.1 22.7 14.9 23.8 16 23.8C17.1 23.8 17.9 22.7 17.9 21.3C17.9 19.6 17 18.3 16 16.8Z"
                fill="#FFFBEB"
              />
            )}
          </g>
        </g>

        {stage >= 3 && <circle cx="22.2" cy="8.4" r="1.2" fill="#FDE047" className="streak-flame-spark" />}
        {stage >= 4 && (
          <circle cx="9.8" cy="9.8" r="1.05" fill="#FDBA74" className="streak-flame-spark-delayed" />
        )}
      </svg>
    )
  }

  // 5+ gün: Canlı, güçlü ve hafif parıltılı MAVİ ALEV
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={cn(
        'shrink-0 select-none overflow-visible drop-shadow-[0_0_6px_rgba(56,189,248,0.52)]',
        SIZE_CLASSES[size],
        className,
      )}
      {...ariaProps}
    >
      <defs>
        <radialGradient id={auraGradId} cx="50%" cy="56%" r="50%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.65" />
          <stop offset="60%" stopColor="#2563EB" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={outerGradId} x1="16" y1="3" x2="16" y2="27.8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#67E8F9" />
          <stop offset="38%" stopColor="#0EA5E9" />
          <stop offset="76%" stopColor="#2563EB" />
          <stop offset="100%" stopColor="#1E3A8A" />
        </linearGradient>
        <linearGradient id={midGradId} x1="16" y1="8.8" x2="16" y2="26.2" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ECFEFF" />
          <stop offset="52%" stopColor="#38BDF8" />
          <stop offset="100%" stopColor="#3B82F6" />
        </linearGradient>
      </defs>

      <circle cx="16" cy="17.5" r="15" fill={`url(#${auraGradId})`} className="streak-flame-aura" />

      <g className="streak-flame-body-fast">
        <path
          d="M16.7 3.2C17.5 6.9 15.8 9.4 14.1 11.4C13.1 10.2 12.6 8.8 12.8 7.3C9.1 10.4 6.9 14.8 6.9 19.1C6.9 24.3 11 27.8 16.1 27.8C21.3 27.8 25.1 24.1 25.1 18.8C25.1 15.1 23.6 11.8 21.3 9C21.4 10.5 20.9 11.7 20 12.5C20.5 9.1 19.2 5.9 16.7 3.2Z"
          fill={`url(#${outerGradId})`}
        />
        <path
          d="M16.2 9.4C17.6 12.4 20.7 15 20.7 19.2C20.7 22.6 18.7 25.2 16.1 25.2C13.5 25.2 11.5 22.7 11.5 19.5C11.5 16.8 13.1 14.8 14.4 13C14.6 14.1 15.2 14.8 16 15.2C15.4 13.4 15.4 11.3 16.2 9.4Z"
          fill={`url(#${midGradId})`}
        />
        <path
          d="M16.1 15.8C14.9 17.5 13.9 19.1 13.9 21.1C13.9 22.8 14.9 24.1 16.1 24.1C17.3 24.1 18.3 22.8 18.3 21.1C18.3 19.1 17.3 17.5 16.1 15.8Z"
          fill="#F0F9FF"
        />
      </g>

      <circle cx="22.8" cy="7.2" r="1.25" fill="#A5F3FC" className="streak-flame-spark" />
      <circle cx="9.2" cy="8.8" r="1.1" fill="#BAE6FD" className="streak-flame-spark-delayed" />
    </svg>
  )
}
