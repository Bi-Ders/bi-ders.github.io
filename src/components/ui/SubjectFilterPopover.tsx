import { useCallback, useId, useState } from 'react'
import { BookOpen, Check, ChevronDown, Layers } from 'lucide-react'
import { useDismiss } from '../../hooks'
import { cn } from '../../lib/utils'
import type { Category } from '../../types'

type SubjectFilterPopoverProps = {
  categories: Category[]
  value: string
  onChange: (slug: string) => void
  loading?: boolean
  placeholder?: string
  allLabel?: string
  align?: 'left' | 'right'
  className?: string
}

/**
 * Kompakt, butona bağlı (anchored popover) ders filtresi seçicisi.
 * Hem aydınlık (kâğıt/mürekkep) hem karanlık (#12204a/#192b5e/#f5b82e) temada yüksek kontrast sunar.
 */
export function SubjectFilterPopover({
  categories,
  value,
  onChange,
  loading = false,
  placeholder = 'Ders Seçin',
  allLabel = 'Tüm Dersler',
  align = 'left',
  className,
}: SubjectFilterPopoverProps) {
  const [open, setOpen] = useState(false)
  const listboxId = useId()
  const close = useCallback(() => setOpen(false), [])
  const containerRef = useDismiss<HTMLDivElement>(open, close)

  const selected = value ? categories.find((c) => c.slug === value) ?? null : null

  const handleSelect = (slug: string) => {
    onChange(slug)
    setOpen(false)
  }

  return (
    <div ref={containerRef} className={cn('relative inline-block max-w-full', className)}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        className={cn(
          'inline-flex h-[42px] max-w-full items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition select-none active:translate-y-px',
          selected
            ? 'border-ink bg-ink text-paper shadow-[0_2px_0_0_rgb(0_0_0/0.22)] hover:bg-ink-soft dark:border-sun dark:bg-sun dark:text-[#12204a] dark:shadow-[0_2px_0_0_#091129] dark:hover:brightness-95'
            : 'border-line-strong bg-card text-ink hover:border-ink hover:bg-paper-deep/65 dark:bg-[#0d1838] dark:text-ink dark:hover:border-sun/65 dark:hover:bg-[#192b5e]',
          open &&
            !selected &&
            'border-brand shadow-[0_0_0_4px_rgb(47_85_212/0.15)] dark:border-sun dark:shadow-[0_0_0_4px_rgb(245_184_46/0.2)]',
        )}
      >
        {selected ? (
          <span
            className="size-2.5 shrink-0 rounded-full ring-2 ring-white/85 dark:ring-[#12204a]/45"
            style={{ backgroundColor: selected.color ?? 'var(--color-brand)' }}
            aria-hidden
          />
        ) : (
          <BookOpen className="size-4 shrink-0 text-brand dark:text-sun" aria-hidden />
        )}
        <span className="max-w-[13rem] truncate sm:max-w-[16rem]">
          {selected ? selected.name : placeholder}
        </span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 transition-transform duration-200',
            selected ? 'text-paper/80 dark:text-[#12204a]/75' : 'text-muted',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Ders filtresi"
          className={cn(
            'absolute top-full z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] animate-pop-in overflow-hidden rounded-2xl border border-line-strong bg-card p-1.5 shadow-[var(--shadow-pop)] dark:border-line-strong dark:bg-[#192b5e] dark:ring-1 dark:ring-white/10',
            align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
          )}
        >
          <div className="max-h-72 overflow-y-auto overscroll-contain py-0.5">
            <button
              type="button"
              role="option"
              aria-selected={!value}
              onClick={() => handleSelect('')}
              className={cn(
                'flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition',
                !value
                  ? 'bg-brand-soft font-bold text-brand-dark dark:bg-sun/18 dark:text-sun'
                  : 'font-medium text-ink hover:bg-paper-deep dark:text-ink dark:hover:bg-[#0d1838]',
              )}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Layers
                  className={cn('size-4 shrink-0', !value ? 'text-brand-dark dark:text-sun' : 'text-muted')}
                  aria-hidden
                />
                <span className="truncate">{allLabel}</span>
              </span>
              {!value && <Check className="size-4 shrink-0 text-brand-dark dark:text-sun" aria-hidden />}
            </button>

            <div className="my-1 border-t border-line" role="separator" />

            {loading && categories.length === 0 ? (
              <div className="space-y-1.5 px-2 py-1.5" aria-hidden>
                {Array.from({ length: 4 }, (_, i) => (
                  <div key={i} className="skeleton h-9 w-full rounded-xl" />
                ))}
              </div>
            ) : (
              categories.map((c) => {
                const isSelected = value === c.slug
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(c.slug)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition',
                      isSelected
                        ? 'bg-brand-soft font-bold text-brand-dark dark:bg-sun/18 dark:text-sun'
                        : 'font-medium text-ink hover:bg-paper-deep dark:text-ink dark:hover:bg-[#0d1838]',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span
                        className="size-2.5 shrink-0 rounded-full ring-1 ring-black/10 dark:ring-white/25"
                        style={{ backgroundColor: c.color ?? 'var(--color-brand)' }}
                        aria-hidden
                      />
                      <span className="truncate">{c.name}</span>
                    </span>
                    {isSelected && <Check className="size-4 shrink-0 text-brand-dark dark:text-sun" aria-hidden />}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
