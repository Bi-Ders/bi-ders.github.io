import { useMemo, useState } from 'react'
import { Calendar, ChevronDown } from 'lucide-react'
import { siteConfig } from '../config/site'
import {
  CHANGELOG,
  CURRENT_VERSION,
  MAJOR_SERIES_TITLES,
  type ChangelogEntry,
  type ChangelogItemType,
} from '../data/changelog'
import { usePageMeta } from '../hooks'
import { cn } from '../lib/utils'
import { Badge, PageHeader } from '../components/ui/Display'

const ITEM_BADGE: Record<
  ChangelogItemType,
  { label: string; tone: 'success' | 'brand' | 'sun' }
> = {
  new: { label: 'Yeni', tone: 'success' },
  improved: { label: 'İyileştirme', tone: 'brand' },
  fixed: { label: 'Düzeltme', tone: 'sun' },
}

type MajorGroup = {
  major: number
  title: string
  latestVersion: string
  entries: ChangelogEntry[]
  totalItems: number
}

function buildMajorGroups(entries: ChangelogEntry[]): MajorGroup[] {
  const byMajor = new Map<number, ChangelogEntry[]>()

  for (const entry of entries) {
    const bucket = byMajor.get(entry.major)
    if (bucket) bucket.push(entry)
    else byMajor.set(entry.major, [entry])
  }

  return Array.from(byMajor.entries())
    .sort(([a], [b]) => b - a)
    .map(([major, majorEntries]) => ({
      major,
      title: MAJOR_SERIES_TITLES[major] ?? `V${major}.x Sürüm Serisi`,
      latestVersion: majorEntries[0]?.version ?? `V${major}.0.0`,
      entries: majorEntries,
      totalItems: majorEntries.reduce((sum, e) => sum + e.items.length, 0),
    }))
}

export function ChangelogPage() {
  usePageMeta(
    'Sürüm Notları ve Yenilikler',
    `${siteConfig.name} platformunda yapılan yeni özellikler, iyileştirmeler ve hata düzeltmeleri.`,
  )

  const majorGroups = useMemo(() => buildMajorGroups(CHANGELOG), [])
  const latestMajor = majorGroups[0]?.major

  const [openMajors, setOpenMajors] = useState<Record<number, boolean>>(() =>
    latestMajor !== undefined ? { [latestMajor]: true } : {},
  )

  const toggleMajor = (major: number) => {
    setOpenMajors((prev) => ({ ...prev, [major]: !prev[major] }))
  }

  return (
    <div>
      <PageHeader
        eyebrow={`Sürüm Notları · Güncel Sürüm ${CURRENT_VERSION}`}
        title={
          <>
            Platformdaki son <span className="marker">yenilikler</span>
          </>
        }
        description={`${siteConfig.name} üzerinde yapılan yeni özellikler, arayüz iyileştirmeleri ve hata düzeltmeleri sürüm geçmişiyle birlikte burada listelenir.`}
      />

      <section className="container-page py-6 sm:py-10">
        <div className="mx-auto max-w-3xl space-y-4">
          {majorGroups.map((majorGroup) => {
            const isOpen = Boolean(openMajors[majorGroup.major])
            const isLatestMajor = majorGroup.major === latestMajor
            const panelId = `major-V${majorGroup.major}`

            return (
              <div key={majorGroup.major} className="card overflow-hidden">
                {/* Üst Katman: Ana Sürüm (V1.x, V2.x...) */}
                <button
                  type="button"
                  onClick={() => toggleMajor(majorGroup.major)}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  className="flex w-full items-center justify-between gap-3 p-3.5 text-left transition hover:bg-paper/60 sm:p-4 dark:hover:bg-[#0d1838]/55"
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold tracking-tight',
                          isLatestMajor
                            ? 'border-amber-400/40 bg-amber-400/15 text-amber-700 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300'
                            : 'border-line bg-paper-deep text-ink-soft dark:border-white/10 dark:bg-slate-800/80 dark:text-slate-300',
                        )}
                      >
                        V{majorGroup.major}.x
                      </span>
                      <span className="text-base font-semibold text-ink">{majorGroup.title}</span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted">
                      {majorGroup.entries.length} sürüm · {majorGroup.totalItems} değişiklik
                    </span>
                  </span>

                  <span className="flex shrink-0 items-center gap-2">
                    <Badge tone={isLatestMajor ? 'ink' : 'brand'}>{majorGroup.latestVersion}</Badge>
                    <ChevronDown
                      className={cn(
                        'size-4.5 text-muted transition-transform duration-200',
                        isOpen && 'rotate-180',
                      )}
                      aria-hidden
                    />
                  </span>
                </button>

                {/* Sürüm Kartları (Zaman Çizgisi + Ayrı Kartlar) */}
                {isOpen && (
                  <div
                    id={panelId}
                    className="border-t border-line bg-paper/45 p-3.5 sm:p-4 dark:border-white/10 dark:bg-[#0a132c]/60"
                  >
                    <div className="relative space-y-3 pl-5 before:absolute before:top-3 before:bottom-3 before:left-[7px] before:w-px before:bg-line dark:before:bg-white/10 sm:pl-6">
                      {majorGroup.entries.map((entry) => {
                        const isLatest = entry.version === CURRENT_VERSION
                        return (
                          <div key={entry.version} className="relative">
                            {/* Zaman çizgisi noktası */}
                            <span
                              className={cn(
                                'absolute top-4 -left-5 size-3.5 rounded-full border-2 border-paper sm:-left-6 dark:border-[#0a132c]',
                                isLatest
                                  ? 'bg-amber-400 ring-4 ring-amber-400/20'
                                  : 'bg-slate-400 ring-4 ring-slate-400/15 dark:bg-sky-400/75 dark:ring-sky-400/15',
                              )}
                              aria-hidden
                            />

                            <article
                              className={cn(
                                'rounded-xl border border-line bg-paper/95 p-3.5 shadow-xs sm:p-4 dark:border-white/10 dark:bg-slate-900/60',
                                'border-l-2',
                                isLatest
                                  ? 'border-l-amber-400 dark:border-l-amber-400'
                                  : 'border-l-slate-400/70 dark:border-l-sky-400/50',
                              )}
                            >
                              <ReleaseHeader entry={entry} isLatest={isLatest} />
                              <ReleaseItemList items={entry.items} />
                            </article>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

function ReleaseHeader({ entry, isLatest }: { entry: ChangelogEntry; isLatest: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/70 pb-2.5 dark:border-white/5">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold',
            isLatest
              ? 'bg-amber-400/20 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300'
              : 'bg-slate-200/80 text-slate-700 dark:bg-slate-800 dark:text-sky-300',
          )}
        >
          {entry.version}
        </span>
        <h3 className="text-sm font-semibold text-ink sm:text-base">{entry.title}</h3>
      </div>
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
        <Calendar className="size-3.5" aria-hidden />
        {entry.date}
      </span>
    </div>
  )
}

function ReleaseItemList({ items }: { items: ChangelogEntry['items'] }) {
  return (
    <ul className="mt-3 space-y-2">
      {items.map((item, idx) => {
        const meta = ITEM_BADGE[item.type]
        return (
          <li
            key={`${item.type}-${idx}`}
            className="flex items-start gap-2 text-sm leading-relaxed text-ink-soft"
          >
            <Badge tone={meta.tone} className="mt-0.5 shrink-0">
              {meta.label}
            </Badge>
            <span>{item.text}</span>
          </li>
        )
      })}
    </ul>
  )
}
