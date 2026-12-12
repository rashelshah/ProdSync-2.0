import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { formatProjectPhase } from '@/features/workflow/projectWorkflow'
import { projectsService } from '@/services/projects.service'
import type { ProjectSearchResult } from '@/types'

const MIN_QUERY_LENGTH = 2
const SEARCH_DEBOUNCE_MS = 350
const globalSearchCache = new Map<string, ProjectSearchResult[]>()

export function ProjectGlobalSearch() {
  const navigate = useNavigate()
  const { activeProjectId } = useResolvedProjectContext()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ProjectSearchResult[]>([])
  const [open, setOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)

  const trimmedQuery = query.trim()
  const canSearch = Boolean(activeProjectId && trimmedQuery.length >= MIN_QUERY_LENGTH)

  useEffect(() => {
    if (!canSearch || !activeProjectId) {
      controllerRef.current?.abort()
      return
    }

    const cacheKey = `${activeProjectId}:${trimmedQuery.toLowerCase()}`
    const cached = globalSearchCache.get(cacheKey)
    if (cached) {
      return
    }

    const timeoutId = window.setTimeout(() => {
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      setIsLoading(true)

      void projectsService.searchProject(activeProjectId, trimmedQuery, controller.signal)
        .then(nextResults => {
          globalSearchCache.set(cacheKey, nextResults)
          setResults(nextResults)
          setOpen(true)
        })
        .catch(error => {
          if (error instanceof Error && error.name === 'AbortError') return
          setResults([])
        })
        .finally(() => {
          if (!controller.signal.aborted) setIsLoading(false)
        })
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timeoutId)
      controllerRef.current?.abort()
    }
  }, [activeProjectId, canSearch, trimmedQuery])

  const cachedResults = canSearch && activeProjectId ? globalSearchCache.get(`${activeProjectId}:${trimmedQuery.toLowerCase()}`) : undefined
  const displayResults = canSearch ? (cachedResults ?? results) : []
  const isDropdownOpen = canSearch && (open || Boolean(cachedResults))

  function handleSelect(result: ProjectSearchResult) {
    setQuery('')
    setOpen(false)
    navigate(result.path, {
      state: result.phase
        ? { phaseNotice: `This item belongs to the ${formatProjectPhase(result.phase)} phase.` }
        : undefined,
    })
  }

  return (
    <div className="relative flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 focus-within:border-orange-500 dark:border-zinc-800 dark:bg-zinc-900 pointer-events-auto">
      <span className="material-symbols-outlined text-[17px] text-zinc-400 dark:text-zinc-500">search</span>
      <input
        type="text"
        value={query}
        onChange={event => setQuery(event.target.value)}
        onFocus={() => query.trim().length >= MIN_QUERY_LENGTH && setOpen(true)}
        placeholder="Search project..."
        className="w-full min-w-0 bg-transparent text-[13px] text-zinc-900 outline-none placeholder:text-zinc-400 dark:text-white dark:placeholder:text-zinc-500"
      />
      {isLoading && canSearch && <span className="h-2 w-2 shrink-0 rounded-full bg-orange-500" />}
      {isDropdownOpen && (
        <div className="absolute left-0 right-0 top-[calc(100%+0.5rem)] overflow-hidden rounded-xl border border-zinc-200 bg-white p-1.5 shadow-lg dark:border-zinc-800 dark:bg-zinc-950">
          {displayResults.length === 0 ? (
            <div className="px-3 py-3 text-[13px] text-zinc-500 dark:text-zinc-400">No matching project items yet.</div>
          ) : (
            <div className="max-h-80 divide-y divide-zinc-200/70 overflow-y-auto settings-scrollbar dark:divide-zinc-800/80">
              {displayResults.map(result => (
                <button
                  key={`${result.entityType}-${result.id}`}
                  type="button"
                  onClick={() => handleSelect(result)}
                  className="flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-white">{result.title}</p>
                    <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">{result.subtitle}</p>
                  </div>
                  <span className="shrink-0 text-[10.5px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">{result.module}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
