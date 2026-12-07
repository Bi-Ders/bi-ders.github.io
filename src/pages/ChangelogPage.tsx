import { useMemo, useState } from 'react'
import { Archive, Calendar, ChevronDown } from 'lucide-react'
import { siteConfig } from '../config/site'
import { CHANGELOG, CURRENT_VERSION, type ChangelogEntry, type ChangelogItemType } from '../data/changelog'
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

type ArchivedMajorGroup = {
  major: number
  entries: ChangelogEntry[]
  totalItems: number
}

export function ChangelogPage() {
  usePageMeta(
    'Sürüm Notları ve Yenilikler',
    `${siteConfig.name} platformunda yapılan yeni özellikler, iyileştirmeler ve hata düzeltmeleri.`,
  )

  const [openArchives, setOpenArchives] = useState<Record<number, boolean>>({})

  const { latestMajor, currentEntries, archivedGroups } = useMemo(() => {
    const topMajor = CHANGELOG.reduce((max, entry) => Math.max(max, entry.major), 1)
    const current: ChangelogEntry[] = []
    const byMajor = new Map<number, ChangelogEntry[]>()

    for (const entry of CHANGELOG) {
      if (entry.major === topMajor) {
        current.push(entry)
      } else {
        const bucket = byMajor.get(entry.major)
        if (bucket) bucket.push(entry)
        else byMajor.set(entry.major, [entry])
      }
    }

    const groups: ArchivedMajorGroup[] = Array.from(byMajor.entries())
      .sort(([a], [b]) => b - a)
      .map(([major, entries]) => ({
        major,
        entries,
        totalItems: entries.reduce((sum, e) => sum + e.items.length, 0),
      }))

    return {
      latestMajor: topMajor,
      currentEntries: current,
      archivedGroups: groups,
    }
  }, [])

  const toggleArchive = (major: number) => {
    setOpenArchives((prev) => ({ ...prev, [major]: !prev[major] }))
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
          {/* Güncel Ana Sürüm (ör. v1.x) Altındaki Tüm Ara Güncellemeler */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-extrabold tracking-wider text-muted uppercase">
              v{latestMajor}.x Güncel Sürüm Serisi
            </h2>
            <Badge tone="ink">{CURRENT_VERSION}</Badge>
          </div>

          {currentEntries.map((entry, idx) => (
            <ReleaseCard key={entry.version} entry={entry} isLatest={idx === 0} />
          ))}

          {/* Önceki Tam Sayı Sürümlerin Otomatik Birleştirilmiş Arşiv Kartları */}
          {archivedGroups.length > 0 && (
            <div className="space-y-3 pt-4">
              <h2 className="text-sm font-extrabold tracking-wider text-muted uppercase">
                Önceki Ana Sürümler
              </h2>

              {archivedGroups.map((group) => {
                const isOpen = Boolean(openArchives[group.major])
                const panelId = `archive-v${group.major}`
                return (
                  <div key={group.major} className="card overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleArchive(group.major)}
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      className="flex w-full items-center justify-between gap-3 p-4 text-left transition hover:bg-paper/60 sm:p-5 dark:hover:bg-[#0d1838]/55"
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span
                          className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-paper-deep text-ink-soft dark:bg-[#0d1838]"
                          aria-hidden
                        >
                          <Archive className="size-4.5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block font-display text-base font-extrabold text-ink sm:text-lg">
                            v{group.major}.x Sürüm Geçmişi
                          </span>
                          <span className="block text-xs text-muted">
                            {group.entries.length} sürüm · {group.totalItems} değişiklik kaydı
                          </span>
                        </span>
                      </span>

                      <ChevronDown
                        className={cn(
                          'size-5 shrink-0 text-muted transition-transform duration-200',
                          isOpen && 'rotate-180',
                        )}
                        aria-hidden
                      />
                    </button>

                    {isOpen && (
                      <div
                        id={panelId}
                        className="divide-y divide-line border-t border-line bg-paper/45 dark:bg-[#0d1838]/40"
                      >
                        {group.entries.map((entry) => (
                          <div key={entry.version} className="p-4 sm:p-5">
                            <ReleaseHeader entry={entry} isLatest={false} />
                            <ReleaseItemList items={entry.items} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}

function ReleaseCard({ entry, isLatest }: { entry: ChangelogEntry; isLatest: boolean }) {
  return (
    <article className="card p-4 sm:p-6">
      <ReleaseHeader entry={entry} isLatest={isLatest} />
      <ReleaseItemList items={entry.items} />
    </article>
  )
}

function ReleaseHeader({ entry, isLatest }: { entry: ChangelogEntry; isLatest: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-display text-lg font-extrabold text-ink sm:text-xl">{entry.version}</h3>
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
          <li key={`${item.type}-${idx}`} className="flex items-start gap-2.5 text-sm leading-relaxed text-ink-soft">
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
