import { useMemo, useState } from 'react'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import { siteConfig } from '../config/site'
import {
  CHANGELOG,
  CHANGELOG_REPO_URL,
  CURRENT_VERSION,
  MAJOR_SERIES_TITLES,
  type ChangelogEntry,
  type ChangelogItem,
  type ChangelogItemType,
} from '../data/changelog'
import { usePageMeta } from '../hooks'
import { cn } from '../lib/utils'
import { Badge, PageHeader } from '../components/ui/Display'

const CATEGORY_ORDER: ChangelogItemType[] = ['new', 'improved', 'fixed']

const CATEGORY_META: Record<ChangelogItemType, { label: string; colorClass: string }> = {
  new: { label: 'Yenilikler', colorClass: 'text-success' },
  improved: { label: 'İyileştirmeler', colorClass: 'text-brand-dark' },
  fixed: { label: 'Düzeltmeler', colorClass: 'text-sun-dark' },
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
      title: MAJOR_SERIES_TITLES[major] ?? `V${major} Sürüm Serisi`,
      latestVersion: majorEntries[0]?.version ?? `V${major}.0.0`,
      entries: majorEntries,
      totalItems: majorEntries.reduce((sum, e) => sum + e.items.length, 0),
    }))
}

function groupItemsByType(items: ChangelogItem[]) {
  const grouped = new Map<ChangelogItemType, string[]>()
  for (const item of items) {
    const list = grouped.get(item.type)
    if (list) list.push(item.text)
    else grouped.set(item.type, [item.text])
  }
  return CATEGORY_ORDER.filter((type) => grouped.has(type)).map((type) => ({
    type,
    items: grouped.get(type) ?? [],
  }))
}

function getReleaseCodeUrl(tag?: string, prevTag?: string): string | null {
  if (!tag) return null
  return prevTag
    ? `${CHANGELOG_REPO_URL}/compare/${prevTag}...${tag}`
    : `${CHANGELOG_REPO_URL}/tree/${tag}`
}

export function ChangelogPage() {
  usePageMeta(
    'Sürüm Notları ve Yenilikler',
    `${siteConfig.name} platformunda yapılan yeni özellikler, iyileştirmeler ve hata düzeltmeleri.`,
  )

  const majorGroups = useMemo(() => buildMajorGroups(CHANGELOG), [])
  const prevTagByVersion = useMemo(() => {
    const map = new Map<string, string | undefined>()
    for (let i = 0; i < CHANGELOG.length; i++) {
      map.set(CHANGELOG[i].version, CHANGELOG[i + 1]?.tag)
    }
    return map
  }, [])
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
              <div
                key={majorGroup.major}
                className="overflow-hidden rounded-3xl border border-line bg-card/85 shadow-card backdrop-blur-md dark:border-white/10 dark:bg-card/70"
              >
                {/* Ana Sürüm Başlığı (V1, V2...) */}
                <button
                  type="button"
                  onClick={() => toggleMajor(majorGroup.major)}
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-paper-deep/45 sm:px-5 sm:py-4"
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge
                        tone={isLatestMajor ? 'sun' : 'neutral'}
                        className="rounded-full px-2.5 py-0.5 text-sm font-semibold"
                      >
                        V{majorGroup.major}
                      </Badge>
                      <span className="text-base font-semibold text-ink">{majorGroup.title}</span>
                    </span>
                    <span className="mt-1 block truncate text-xs text-muted">
                      {majorGroup.entries.length} sürüm · {majorGroup.totalItems} değişiklik
                    </span>
                  </span>

                  <span className="flex shrink-0 items-center gap-2">
                    <Badge
                      tone={isLatestMajor ? 'ink' : 'neutral'}
                      className="rounded-full px-2.5 py-0.5 text-xs font-semibold"
                    >
                      {majorGroup.latestVersion}
                    </Badge>
                    <ChevronDown
                      className={cn(
                        'size-4.5 text-muted transition-transform duration-200',
                        isOpen && 'rotate-180',
                      )}
                      aria-hidden
                    />
                  </span>
                </button>

                {/* Sürümler — tek kart içinde ince ayırıcıyla tam genişlikte */}
                {isOpen && (
                  <div
                    id={panelId}
                    className="divide-y divide-line border-t border-line dark:divide-white/10 dark:border-white/10"
                  >
                    {majorGroup.entries.map((entry) => {
                      const isLatest = entry.version === CURRENT_VERSION
                      const groups = groupItemsByType(entry.items)
                      const prevTag = prevTagByVersion.get(entry.version)
                      const codeUrl = getReleaseCodeUrl(entry.tag, prevTag)

                      return (
                        <article key={entry.version} className="px-4 py-3.5 sm:px-5 sm:py-4">
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              <span
                                className={cn(
                                  'shrink-0 text-sm font-semibold',
                                  isLatest ? 'text-sun-dark' : 'text-muted',
                                )}
                              >
                                {entry.version}
                              </span>
                              <h3 className="text-sm font-semibold text-ink">{entry.title}</h3>
                            </div>
                            <div className="flex shrink-0 items-center gap-2 text-xs text-muted">
                              <time>{entry.date}</time>
                              {codeUrl && (
                                <a
                                  href={codeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={
                                    prevTag
                                      ? `${prevTag} ile ${entry.tag} arasındaki değişiklikleri GitHub'da gör`
                                      : `${entry.tag} kodlarını GitHub'da gör`
                                  }
                                  className="inline-flex items-center gap-0.5 font-medium text-muted transition hover:text-ink"
                                >
                                  <span>Kod</span>
                                  <ArrowUpRight className="size-3" aria-hidden />
                                </a>
                              )}
                            </div>
                          </div>

                          <div className="mt-3 space-y-3">
                            {groups.map(({ type, items }) => {
                              const meta = CATEGORY_META[type]
                              return (
                                <div key={type}>
                                  <h4
                                    className={cn(
                                      'text-[11px] font-semibold tracking-wide uppercase',
                                      meta.colorClass,
                                    )}
                                  >
                                    {meta.label}
                                  </h4>
                                  <ul className="mt-1 divide-y divide-line/45 dark:divide-white/[0.06]">
                                    {items.map((text, idx) => (
                                      <li
                                        key={idx}
                                        className="flex items-start gap-2 py-2 text-sm leading-snug text-ink-soft first:pt-1.5 last:pb-0"
                                      >
                                        <span className="mt-[2px] select-none text-muted" aria-hidden>
                                          •
                                        </span>
                                        <span>{text}</span>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )
                            })}
                          </div>
                        </article>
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
