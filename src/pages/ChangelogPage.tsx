import { useMemo, useState } from 'react'
import { Archive, Calendar, ChevronDown, Layers } from 'lucide-react'
import { siteConfig } from '../config/site'
import {
  CHANGELOG,
  CURRENT_VERSION,
  MAJOR_SERIES_TITLES,
  MINOR_SERIES_TITLES,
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

type MinorGroup = {
  key: string
  major: number
  minor: number
  title: string
  latestVersion: string
  latestDate: string
  entries: ChangelogEntry[]
  totalItems: number
}

type MajorGroup = {
  major: number
  title: string
  latestVersion: string
  minorGroups: MinorGroup[]
  totalReleases: number
  totalItems: number
}

function buildMajorGroups(entries: ChangelogEntry[]): MajorGroup[] {
  const byMajor = new Map<number, Map<number, ChangelogEntry[]>>()

  for (const entry of entries) {
    let minorMap = byMajor.get(entry.major)
    if (!minorMap) {
      minorMap = new Map<number, ChangelogEntry[]>()
      byMajor.set(entry.major, minorMap)
    }
    const bucket = minorMap.get(entry.minor)
    if (bucket) bucket.push(entry)
    else minorMap.set(entry.minor, [entry])
  }

  return Array.from(byMajor.entries())
    .sort(([a], [b]) => b - a)
    .map(([major, minorMap]) => {
      const minorGroups: MinorGroup[] = Array.from(minorMap.entries())
        .sort(([a], [b]) => b - a)
        .map(([minor, minorEntries]) => {
          const key = `${major}.${minor}`
          return {
            key,
            major,
            minor,
            title: MINOR_SERIES_TITLES[key] ?? `v${major}.${minor}.x Güncellemeleri`,
            latestVersion: minorEntries[0]?.version ?? `v${major}.${minor}.0`,
            latestDate: minorEntries[0]?.date ?? '',
            entries: minorEntries,
            totalItems: minorEntries.reduce((sum, e) => sum + e.items.length, 0),
          }
        })

      const totalReleases = minorGroups.reduce((sum, g) => sum + g.entries.length, 0)
      const totalItems = minorGroups.reduce((sum, g) => sum + g.totalItems, 0)

      return {
        major,
        title: MAJOR_SERIES_TITLES[major] ?? `v${major}.x Sürüm Serisi`,
        latestVersion: minorGroups[0]?.latestVersion ?? `v${major}.0.0`,
        minorGroups,
        totalReleases,
        totalItems,
      }
    })
}

export function ChangelogPage() {
  usePageMeta(
    'Sürüm Notları ve Yenilikler',
    `${siteConfig.name} platformunda yapılan yeni özellikler, iyileştirmeler ve hata düzeltmeleri.`,
  )

  const majorGroups = useMemo(() => buildMajorGroups(CHANGELOG), [])
  const latestMajor = majorGroups[0]?.major
  const latestMinorKey = majorGroups[0]?.minorGroups[0]?.key

  const [openMajors, setOpenMajors] = useState<Record<number, boolean>>(() =>
    latestMajor !== undefined ? { [latestMajor]: true } : {},
  )
  const [openMinors, setOpenMinors] = useState<Record<string, boolean>>(() =>
    latestMinorKey ? { [latestMinorKey]: true } : {},
  )

  const toggleMajor = (major: number) => {
    setOpenMajors((prev) => ({ ...prev, [major]: !prev[major] }))
  }

  const toggleMinor = (minorKey: string) => {
    setOpenMinors((prev) => ({ ...prev, [minorKey]: !prev[minorKey] }))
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

      <section className="container-page py-8 sm:py-12">
        <div className="mx-auto max-w-3xl space-y-5">
          {majorGroups.map((majorGroup) => {
            const isMajorOpen = Boolean(openMajors[majorGroup.major])
            const isLatestMajor = majorGroup.major === latestMajor
            const majorPanelId = `major-v${majorGroup.major}`

            return (
              <div key={majorGroup.major} className="card overflow-hidden">
                {/* Üst Katman: Ana Sürüm (v1.x, v2.x...) */}
                <button
                  type="button"
                  onClick={() => toggleMajor(majorGroup.major)}
                  aria-expanded={isMajorOpen}
                  aria-controls={majorPanelId}
                  className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-paper/60 sm:p-5 dark:hover:bg-[#0d1838]/55"
                >
                  <span className="flex min-w-0 items-center gap-3.5">
                    <span
                      className={cn(
                        'grid size-10 shrink-0 place-items-center rounded-xl border border-line',
                        isLatestMajor
                          ? 'bg-paper-deep text-ink dark:bg-[#13224d]'
                          : 'bg-paper-deep/70 text-ink-soft dark:bg-[#0d1838]',
                      )}
                      aria-hidden
                    >
                      {isLatestMajor ? <Layers className="size-4.5" /> : <Archive className="size-4.5" />}
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="font-display text-base font-extrabold text-ink sm:text-lg">
                          v{majorGroup.major}.x
                        </span>
                        <span className="text-sm font-bold text-ink-soft sm:text-base">
                          — {majorGroup.title}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-xs text-muted">
                        {majorGroup.minorGroups.length} ara seri · {majorGroup.totalReleases} sürüm ·{' '}
                        {majorGroup.totalItems} değişiklik
                      </span>
                    </span>
                  </span>

                  <span className="flex shrink-0 items-center gap-2.5">
                    <Badge tone={isLatestMajor ? 'ink' : 'brand'}>{majorGroup.latestVersion}</Badge>
                    <ChevronDown
                      className={cn(
                        'size-5 text-muted transition-transform duration-200',
                        isMajorOpen && 'rotate-180',
                      )}
                      aria-hidden
                    />
                  </span>
                </button>

                {/* Alt Katman: Ara Sürüm Serileri (v1.1.x, v1.0.x...) */}
                {isMajorOpen && (
                  <div
                    id={majorPanelId}
                    className="space-y-3 border-t border-line bg-paper/45 p-3 sm:p-4 dark:bg-[#0d1838]/40"
                  >
                    {majorGroup.minorGroups.map((minorGroup) => {
                      const isMinorOpen = Boolean(openMinors[minorGroup.key])
                      const isLatestMinor = minorGroup.key === latestMinorKey
                      const minorPanelId = `minor-v${minorGroup.major}-${minorGroup.minor}`

                      return (
                        <div
                          key={minorGroup.key}
                          className="overflow-hidden rounded-xl border border-line bg-paper shadow-xs dark:bg-[#0b1533]"
                        >
                          <button
                            type="button"
                            onClick={() => toggleMinor(minorGroup.key)}
                            aria-expanded={isMinorOpen}
                            aria-controls={minorPanelId}
                            className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-paper-deep/55 dark:hover:bg-[#101e47]/70"
                          >
                            <span className="min-w-0">
                              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <span className="font-display text-sm font-extrabold text-ink sm:text-base">
                                  v{minorGroup.major}.{minorGroup.minor}.x
                                </span>
                                <span className="text-sm font-semibold text-ink-soft">
                                  — {minorGroup.title}
                                </span>
                                {isLatestMinor && <Badge tone="sun">Güncel</Badge>}
                              </span>
                              <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
                                <span>{minorGroup.entries.length} güncelleme</span>
                                <span aria-hidden>·</span>
                                <span>{minorGroup.totalItems} değişiklik</span>
                                {minorGroup.latestDate && (
                                  <>
                                    <span aria-hidden>·</span>
                                    <span>{minorGroup.latestDate}</span>
                                  </>
                                )}
                              </span>
                            </span>

                            <ChevronDown
                              className={cn(
                                'size-4.5 shrink-0 text-muted transition-transform duration-200',
                                isMinorOpen && 'rotate-180',
                              )}
                              aria-hidden
                            />
                          </button>

                          {/* Küçük Güncellemeler (v1.1.0, v1.1.1...) */}
                          {isMinorOpen && (
                            <div
                              id={minorPanelId}
                              className="divide-y divide-line border-t border-line bg-paper/70 dark:bg-[#09122b]/75"
                            >
                              {minorGroup.entries.map((entry) => (
                                <article key={entry.version} className="p-4 sm:p-5">
                                  <ReleaseHeader
                                    entry={entry}
                                    isLatest={entry.version === CURRENT_VERSION}
                                  />
                                  <ReleaseItemList items={entry.items} />
                                </article>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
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
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-base font-extrabold text-ink sm:text-lg">{entry.version}</h3>
        {isLatest && <Badge tone="sun">Son Sürüm</Badge>}
      </div>
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
        <Calendar className="size-3.5" aria-hidden />
        {entry.date}
      </span>
    </div>
  )
}

function ReleaseItemList({ items }: { items: ChangelogEntry['items'] }) {
  return (
    <ul className="mt-3.5 space-y-2.5">
      {items.map((item, idx) => {
        const meta = ITEM_BADGE[item.type]
        return (
          <li
            key={`${item.type}-${idx}`}
            className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-soft"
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
