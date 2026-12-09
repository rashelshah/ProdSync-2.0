import { useCallback, useEffect, useMemo, useState } from 'react'
import { resolveErrorMessage } from '@/lib/toast'
import { projectsService } from '@/services/projects.service'
import type { ProjectTeamMember } from '@/types'
import {
  buildTeamCacheKey,
  filterTeamMembers,
  isAbortError,
  normalizeTeamQuery,
  TEAM_SEARCH_DEBOUNCE_MS,
  TeamSearchCache,
} from './teamSearchUtils'

const sharedTeamSearchCache = new TeamSearchCache()

interface UseTeamSearchOptions {
  projectId: string
  enabled?: boolean
}

export function useTeamSearch({ projectId, enabled = true }: UseTeamSearchOptions) {
  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')
  const [cacheVersion, setCacheVersion] = useState(0)
  const [requestRevision, setRequestRevision] = useState(0)
  const [resolvedState, setResolvedState] = useState<{
    key: string
    members: ProjectTeamMember[]
    canAssignProducerRoles: boolean
  } | null>(null)
  const [lastValidByProject, setLastValidByProject] = useState<
    Record<string, { members: ProjectTeamMember[]; canAssignProducerRoles: boolean }>
  >({})
  const [totalCountByProject, setTotalCountByProject] = useState<Record<string, number>>({})
  const [errorState, setErrorState] = useState<{ key: string; message: string } | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery)
    }, TEAM_SEARCH_DEBOUNCE_MS)

    return () => {
      window.clearTimeout(timer)
    }
  }, [searchQuery])

  const normalizedQuery = normalizeTeamQuery(debouncedQuery)
  const activeCacheKey = buildTeamCacheKey(projectId, normalizedQuery)

  const cachedEntry = useMemo(() => {
    if (!enabled || !projectId) return null
    void cacheVersion
    return sharedTeamSearchCache.get(activeCacheKey)
  }, [activeCacheKey, cacheVersion, enabled, projectId])

  useEffect(() => {
    if (!enabled || !projectId || cachedEntry) return

    const controller = new AbortController()
    const requestKey = activeCacheKey
    const queryToSend = debouncedQuery.trim()

    projectsService
      .getMembers(projectId, {
        query: queryToSend || undefined,
        signal: controller.signal,
      })
      .then(payload => {
        if (controller.signal.aborted) return

        const filtered = filterTeamMembers(payload.members, normalizedQuery)
        sharedTeamSearchCache.set(requestKey, {
          members: filtered,
          canAssignProducerRoles: payload.canAssignProducerRoles,
          timestamp: Date.now(),
        })

        // Backend returns full list when ?q= is not filtered server-side, or when query is empty.
        if (normalizedQuery === '') {
          setTotalCountByProject(prev => ({
            ...prev,
            [projectId]: payload.members.length,
          }))
        }

        setLastValidByProject(prev => ({
          ...prev,
          [projectId]: {
            members: filtered,
            canAssignProducerRoles: payload.canAssignProducerRoles,
          },
        }))
        setErrorState(prev => (prev?.key === requestKey ? null : prev))
        setResolvedState({
          key: requestKey,
          members: filtered,
          canAssignProducerRoles: payload.canAssignProducerRoles,
        })
        setCacheVersion(version => version + 1)
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return

        setErrorState({
          key: requestKey,
          message: resolveErrorMessage(
            error,
            "Couldn't load team results. Check your connection and try again.",
          ),
        })
      })

    return () => {
      controller.abort()
    }
  }, [
    activeCacheKey,
    cachedEntry,
    debouncedQuery,
    enabled,
    normalizedQuery,
    projectId,
    requestRevision,
  ])

  const activeEntry =
    cachedEntry ?? (resolvedState?.key === activeCacheKey ? resolvedState : null)
  const hasErrorForActiveKey = errorState?.key === activeCacheKey
  const previousProjectSnapshot = lastValidByProject[projectId]

  const isError = Boolean(enabled && projectId && hasErrorForActiveKey && !activeEntry)
  const isFetching = Boolean(enabled && projectId && !activeEntry && !isError)
  const isInitialLoading = isFetching && !previousProjectSnapshot
  const isSearching = isFetching && Boolean(previousProjectSnapshot)

  const members = useMemo(
    () => activeEntry?.members ?? previousProjectSnapshot?.members ?? [],
    [activeEntry, previousProjectSnapshot],
  )

  const canAssignProducerRoles =
    activeEntry?.canAssignProducerRoles ?? previousProjectSnapshot?.canAssignProducerRoles ?? false

  const totalCount =
    totalCountByProject[projectId] ?? (normalizedQuery === '' ? members.length : null)

  const clearSearch = useCallback(() => {
    setSearchQuery('')
    setDebouncedQuery('')
    setErrorState(null)
  }, [])

  const retry = useCallback(() => {
    sharedTeamSearchCache.delete(activeCacheKey)
    setErrorState(null)
    setCacheVersion(version => version + 1)
    setRequestRevision(revision => revision + 1)
  }, [activeCacheKey])

  const invalidateCache = useCallback((options?: { removedMember?: boolean }) => {
    sharedTeamSearchCache.invalidateProject(projectId)
    if (options?.removedMember) {
      setTotalCountByProject(prev => {
        const current = prev[projectId]
        if (typeof current !== 'number') return prev
        return { ...prev, [projectId]: Math.max(0, current - 1) }
      })
    }
    setErrorState(null)
    setCacheVersion(version => version + 1)
    setRequestRevision(revision => revision + 1)
  }, [projectId])

  return {
    searchQuery,
    setSearchQuery,
    debouncedQuery,
    normalizedQuery,
    members,
    totalCount,
    canAssignProducerRoles,
    isLoading: isInitialLoading,
    isSearching,
    isError,
    errorMessage: isError ? errorState?.message ?? null : null,
    clearSearch,
    retry,
    invalidateCache,
  }
}

