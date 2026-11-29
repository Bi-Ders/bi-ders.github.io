import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  ClipboardCheck,
  MessageSquare,
  Search,
} from 'lucide-react'
import { useDismiss } from '../../hooks'
import { searchAll } from '../../services/api'
import { cn, contentTypeLabels, difficultyLabels, formatPrice } from '../../lib/utils'
import { Spinner } from '../ui/Feedback'
import type { SearchResults } from '../../types'

type SearchBarProps = {
  id: string
  className?: string
  size?: 'md' | 'lg'
  autoFocus?: boolean
  onSubmitted?: () => void
  placeholder?: string
}

type SuggestionKind = 'content' | 'book' | 'quiz' | 'topic'

type SuggestionItem = {
  key: string
  kind: SuggestionKind
  kindLabel: string
  title: string
  subtitle: string
  href: string
}

type SuggestionGroup = {
  kind: SuggestionKind
  heading: string
  items: SuggestionItem[]
}

const DEBOUNCE_MS = 280
const MIN_QUERY_LEN = 2

function KindIcon({ kind }: { kind: SuggestionKind }) {
  switch (kind) {
    case 'content':
      return (
        <span
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-dark dark:bg-brand-soft dark:text-brand"
          aria-hidden
        >
          <BookOpen className="size-4" />
        </span>
      )
    case 'book':
      return (
        <span
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-sun-soft text-sun-dark dark:bg-sun-soft dark:text-sun"
          aria-hidden
        >
          <BookMarked className="size-4" />
        </span>
      )
    case 'quiz':
      return (
        <span
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-success-soft text-success"
          aria-hidden
        >
          <ClipboardCheck className="size-4" />
        </span>
      )
    case 'topic':
      return (
        <span
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-paper-deep text-ink-soft dark:bg-[#0d1838] dark:text-ink-soft"
          aria-hidden
        >
          <MessageSquare className="size-4" />
        </span>
      )
  }
}

/** Hızlı arama ve anlık canlı öneriler (ders, kitap, test, forum konusu) */
export function SearchBar({
  id,
  className,
  size = 'md',
  autoFocus,
  onSubmitted,
  placeholder = 'Konu, test, kitap ara…',
}: SearchBarProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const listboxId = useId()

  const urlQuery = params.get('q') ?? ''
  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery)
  const [value, setValue] = useState(urlQuery)
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [results, setResults] = useState<SearchResults | null>(null)
  const [activeIndex, setActiveIndex] = useState(-1)

  const routeKey = `${location.pathname}${location.search}`
  const [prevRouteKey, setPrevRouteKey] = useState(routeKey)

  const reqIdRef = useRef(0)
  const lastFetchedQueryRef = useRef('')

  // URL arama parametresi değiştiğinde kutuyu senkronla
  if (prevUrlQuery !== urlQuery) {
    setPrevUrlQuery(urlQuery)
    setValue(urlQuery)
  }

  // Sayfa geçişlerinde öneri menüsünü kapat
  if (prevRouteKey !== routeKey) {
    setPrevRouteKey(routeKey)
    setOpen(false)
    setLoading(false)
    setActiveIndex(-1)
  }

  const close = useCallback(() => {
    reqIdRef.current += 1
    setOpen(false)
    setLoading(false)
    setActiveIndex(-1)
  }, [])

  const formRef = useDismiss<HTMLFormElement>(open, close)

  const trimmed = value.trim()

  // 2+ karakter için 280ms debounce ile canlı sonuçları çek
  useEffect(() => {
    if (!open || trimmed.length < MIN_QUERY_LEN || lastFetchedQueryRef.current === trimmed) {
      return
    }

    const currentId = ++reqIdRef.current

    const timer = window.setTimeout(() => {
      searchAll(trimmed, 3)
        .then((res) => {
          if (reqIdRef.current !== currentId) return
          lastFetchedQueryRef.current = trimmed
          setResults(res)
          setActiveIndex(-1)
        })
        .catch(() => {
          if (reqIdRef.current !== currentId) return
          lastFetchedQueryRef.current = trimmed
          setResults({ contents: [], topics: [], quizzes: [], books: [] })
          setActiveIndex(-1)
        })
        .finally(() => {
          if (reqIdRef.current === currentId) setLoading(false)
        })
    }, DEBOUNCE_MS)

    return () => window.clearTimeout(timer)
  }, [trimmed, open])

  const groups = useMemo<SuggestionGroup[]>(() => {
    if (!results) return []
    const built: SuggestionGroup[] = [
      {
        kind: 'content',
        heading: 'Dersler',
        items: results.contents.map((c) => ({
          key: `content-${c.id}`,
          kind: 'content',
          kindLabel: 'Ders',
          title: c.title,
          subtitle: [c.category?.name, contentTypeLabels[c.type], c.grade].filter(Boolean).join(' · '),
          href: `/dersler/${c.slug}`,
        })),
      },
      {
        kind: 'book',
        heading: 'Kitaplar',
        items: results.books.map((b) => ({
          key: `book-${b.id}`,
          kind: 'book',
          kindLabel: 'Kitap',
          title: b.title,
          subtitle: [b.author, b.category?.name, formatPrice(b.price)].filter(Boolean).join(' · '),
          href: `/kitaplar/${b.slug}`,
        })),
      },
      {
        kind: 'quiz',
        heading: 'Testler',
        items: results.quizzes.map((qz) => ({
          key: `quiz-${qz.id}`,
          kind: 'quiz',
          kindLabel: 'Test',
          title: qz.title,
          subtitle: [
            qz.category?.name,
            difficultyLabels[qz.difficulty],
            qz.question_count ? `${qz.question_count} soru` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          href: `/testler/${qz.id}`,
        })),
      },
      {
        kind: 'topic',
        heading: 'Forum Konuları',
        items: results.topics.map((t) => ({
          key: `topic-${t.id}`,
          kind: 'topic',
          kindLabel: 'Forum',
          title: t.title,
          subtitle: [t.category?.name, `${t.reply_count} cevap`].filter(Boolean).join(' · '),
          href: `/forum/${t.id}`,
        })),
      },
    ]
    return built.filter((g) => g.items.length > 0)
  }, [results])

  const flatItems = useMemo(() => groups.flatMap((g) => g.items), [groups])

  const showDropdown = open && trimmed.length >= MIN_QUERY_LEN
  const activeItem = activeIndex >= 0 ? flatItems[activeIndex] ?? null : null

  const handleSuggestionSelect = () => {
    setOpen(false)
    setActiveIndex(-1)
    onSubmitted?.()
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (showDropdown && activeItem) {
      navigate(activeItem.href)
      handleSuggestionSelect()
      return
    }
    if (!trimmed) return
    setOpen(false)
    setActiveIndex(-1)
    navigate(`/ara?q=${encodeURIComponent(trimmed)}`)
    onSubmitted?.()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      if (trimmed.length < MIN_QUERY_LEN) return
      if (!open) {
        setOpen(true)
        setLoading(lastFetchedQueryRef.current !== trimmed)
        return
      }
      if (flatItems.length > 0) {
        e.preventDefault()
        setActiveIndex((prev) => (prev + 1) % flatItems.length)
      }
    } else if (e.key === 'ArrowUp') {
      if (showDropdown && flatItems.length > 0) {
        e.preventDefault()
        setActiveIndex((prev) => (prev <= 0 ? flatItems.length - 1 : prev - 1))
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault()
      close()
    }
  }

  // Grup içindeki her öğenin düz listedeki indeksini hesaplamak için başlangıç ofsetleri
  let runningIndex = 0

  return (
    <form ref={formRef} role="search" onSubmit={onSubmit} className={cn('relative', className)}>
      <label htmlFor={id} className="sr-only">
        Sitede ara
      </label>

      {loading && showDropdown ? (
        <span
          className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-brand dark:text-sun"
          aria-hidden
        >
          <Spinner size="sm" />
        </span>
      ) : (
        <Search
          className={cn(
            'pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted',
            size === 'lg' ? 'size-5' : 'size-4',
          )}
          aria-hidden
        />
      )}

      <input
        id={id}
        type="search"
        role="combobox"
        aria-expanded={showDropdown}
        aria-controls={showDropdown ? listboxId : undefined}
        aria-activedescendant={showDropdown && activeItem ? `${listboxId}-${activeItem.key}` : undefined}
        aria-autocomplete="list"
        value={value}
        onFocus={() => {
          const cur = value.trim()
          if (cur.length >= MIN_QUERY_LEN) {
            setOpen(true)
            setLoading(lastFetchedQueryRef.current !== cur)
          }
        }}
        onChange={(e) => {
          const next = e.target.value
          setValue(next)
          const nextTrimmed = next.trim()
          if (nextTrimmed.length < MIN_QUERY_LEN) {
            reqIdRef.current += 1
            lastFetchedQueryRef.current = ''
            setOpen(false)
            setResults(null)
            setLoading(false)
            setActiveIndex(-1)
          } else {
            setOpen(true)
            setLoading(lastFetchedQueryRef.current !== nextTrimmed)
          }
        }}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        autoFocus={autoFocus}
        enterKeyHint="search"
        autoComplete="off"
        className={cn(
          'w-full rounded-xl border border-line-strong bg-card text-ink placeholder:text-muted/90 transition outline-none focus:border-brand focus:shadow-[0_0_0_4px_rgb(47_85_212/0.15)] dark:bg-[#0d1838] dark:focus:border-sun dark:focus:shadow-[0_0_0_4px_rgb(245_184_46/0.2)]',
          size === 'lg' ? 'h-14 pr-24 pl-11 text-base sm:pr-28' : 'h-10 pr-3 pl-10 text-sm',
        )}
      />

      {size === 'lg' && (
        <button
          type="submit"
          className="absolute top-1/2 right-2 h-10 -translate-y-1/2 rounded-lg bg-ink px-4 text-sm font-semibold text-paper transition hover:bg-ink-soft dark:bg-sun dark:text-[#12204a] dark:hover:brightness-95"
        >
          Ara
        </button>
      )}

      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="Arama önerileri"
          className="absolute top-full right-0 left-0 z-50 mt-2 animate-pop-in overflow-hidden rounded-2xl border border-line-strong bg-card shadow-[var(--shadow-pop)] dark:border-line-strong dark:bg-[#192b5e] dark:ring-1 dark:ring-white/10"
        >
          {loading && !results ? (
            <div className="flex items-center gap-2.5 px-4 py-4 text-sm font-medium text-muted">
              <Spinner size="sm" className="text-brand dark:text-sun" />
              <span>Öneriler aranıyor…</span>
            </div>
          ) : flatItems.length === 0 ? (
            <div className="px-4 py-4 text-center text-sm text-muted">
              <span className="font-semibold text-ink">&ldquo;{trimmed}&rdquo;</span> için anlık sonuç bulunamadı.
            </div>
          ) : (
            <>
              <div className="max-h-[min(65dvh,22rem)] overflow-y-auto overscroll-contain p-1.5">
                {groups.map((group, groupIdx) => {
                  const startIdx = runningIndex
                  runningIndex += group.items.length
                  return (
                    <div key={group.kind} className={cn(groupIdx > 0 && 'mt-1 border-t border-line pt-1')}>
                      <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-extrabold tracking-[0.1em] text-muted uppercase">
                        {group.heading}
                      </p>
                      {group.items.map((item, idx) => {
                        const flatIdx = startIdx + idx
                        const isActive = flatIdx === activeIndex
                        return (
                          <Link
                            key={item.key}
                            id={`${listboxId}-${item.key}`}
                            role="option"
                            aria-selected={isActive}
                            to={item.href}
                            onMouseEnter={() => setActiveIndex(flatIdx)}
                            onClick={handleSuggestionSelect}
                            className={cn(
                              'flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition',
                              isActive
                                ? 'bg-brand-soft/85 text-ink dark:bg-[#0d1838] dark:ring-1 dark:ring-sun/40'
                                : 'text-ink hover:bg-paper-deep dark:text-ink dark:hover:bg-[#0d1838]',
                            )}
                          >
                            <KindIcon kind={item.kind} />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-sm font-bold text-ink">{item.title}</p>
                              {item.subtitle && (
                                <p className="truncate text-xs text-muted">{item.subtitle}</p>
                              )}
                            </div>
                            <span className="shrink-0 rounded-md bg-paper-deep px-2 py-0.5 text-[10px] font-bold text-ink-soft dark:bg-[#0d1838] dark:text-ink-soft">
                              {item.kindLabel}
                            </span>
                          </Link>
                        )
                      })}
                    </div>
                  )
                })}
              </div>

              <div className="border-t border-line bg-paper-deep/65 p-1.5 dark:bg-[#0d1838]/80">
                <Link
                  to={`/ara?q=${encodeURIComponent(trimmed)}`}
                  onClick={handleSuggestionSelect}
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-bold text-brand transition hover:bg-card dark:text-sun dark:hover:bg-[#192b5e]"
                >
                  <span className="truncate">&ldquo;{trimmed}&rdquo; için tüm sonuçları gör</span>
                  <ArrowRight className="size-3.5 shrink-0" aria-hidden />
                </Link>
              </div>
            </>
          )}
        </div>
      )}
    </form>
  )
}
