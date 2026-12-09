import type { ProjectTeamMember } from '@/types'

export const TEAM_SEARCH_DEBOUNCE_MS = 300
export const TEAM_SEARCH_CACHE_TTL_MS = 60_000
export const TEAM_SEARCH_CACHE_MAX_ENTRIES = 50

export interface TeamSearchCacheEntry {
  members: ProjectTeamMember[]
  canAssignProducerRoles: boolean
  timestamp: number
}

export function normalizeTeamQuery(query: string): string {
  return query.trim().toLowerCase()
}

export function buildTeamCacheKey(projectId: string, normalizedQuery: string): string {
  return `${projectId}::${normalizedQuery}`
}

export function filterTeamMembers(
  members: ProjectTeamMember[],
  normalizedQuery: string,
): ProjectTeamMember[] {
  if (!normalizedQuery) return members
  return members.filter(member => {
    const nameMatch = member.name.toLowerCase().includes(normalizedQuery)
    const roleMatch = member.role.toLowerCase().includes(normalizedQuery)
    const emailMatch = member.email ? member.email.toLowerCase().includes(normalizedQuery) : false
    return nameMatch || roleMatch || emailMatch
  })
}

export function isAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (error instanceof Error && error.name === 'AbortError') return true
  return false
}

export class TeamSearchCache {
  private readonly entries = new Map<string, TeamSearchCacheEntry>()
  private readonly ttlMs: number
  private readonly maxEntries: number

  constructor(
    ttlMs = TEAM_SEARCH_CACHE_TTL_MS,
    maxEntries = TEAM_SEARCH_CACHE_MAX_ENTRIES,
  ) {
    this.ttlMs = ttlMs
    this.maxEntries = maxEntries
  }

  get(key: string, now = Date.now()): TeamSearchCacheEntry | null {
    const entry = this.entries.get(key)
    if (!entry) return null

    if (now - entry.timestamp >= this.ttlMs) {
      this.entries.delete(key)
      return null
    }

    // Refresh insertion order for LRU eviction.
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry
  }

  set(key: string, entry: TeamSearchCacheEntry): void {
    if (this.entries.has(key)) {
      this.entries.delete(key)
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey)
      }
    }

    this.entries.set(key, entry)
  }

  delete(key: string): void {
    this.entries.delete(key)
  }

  invalidateProject(projectId: string): void {
    const prefix = `${projectId}::`
    for (const key of Array.from(this.entries.keys())) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key)
      }
    }
  }

  clear(): void {
    this.entries.clear()
  }

  get size(): number {
    return this.entries.size
  }
}

