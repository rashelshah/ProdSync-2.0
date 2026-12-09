import { memo, useCallback, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Loader2, Search, X } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { projectsService } from '@/services/projects.service'
import { cn } from '@/utils'
import type { ProjectRequestedRole, ProjectTeamMember } from '@/types'
import { MemberManageModal } from '../components/MemberManageModal'
import { BoundedScrollArea, SETTINGS_SHELL_BASE } from '../components/SettingsControls'
import { useTeamSearch } from '../hooks/useTeamSearch'

const ROLES: ProjectRequestedRole[] = [
  'Executive Producer', 'Line Producer', 'Production Manager', 'Production Coordinator', '1st AD', 'DOP', '1st AC',
  'Camera Operator', 'Data Wrangler', 'Art Director', 'Art Assistant', 'Transport Captain', 'Driver', 'Editor', 'Colorist',
  'Costume Supervisor', 'Wardrobe Stylist', 'Actor Coordinator', 'Junior Artist Coordinator', 'Crew Member',
]
const PRODUCER_ROLES: ProjectRequestedRole[] = ['Executive Producer', 'Line Producer']

const TeamMemberRow = memo(function TeamMemberRow({
  member,
  onManage,
}: {
  member: ProjectTeamMember
  onManage: (member: ProjectTeamMember) => void
}) {
  return (
    <li className="flex min-h-[60px] items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold text-zinc-900 dark:text-white">
            {member.name}
          </span>
          {member.isOwner && (
            <span className="inline-flex items-center rounded-md border border-orange-500/25 bg-orange-500/12 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-orange-600 dark:text-orange-400">
              Owner
            </span>
          )}
          {member.isYou && (
            <span className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
              You
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
          {member.role}
          {member.email ? ` · ${member.email}` : ''}
        </p>
      </div>

      {member.canManage && (
        <button
          type="button"
          onClick={() => onManage(member)}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
        >
          <span>Manage</span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
        </button>
      )}
    </li>
  )
})

function TeamSkeletonRows() {
  return (
    <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80" aria-hidden="true">
      {[0, 1, 2, 3, 4].map(item => (
        <div key={item} className="flex min-h-[60px] items-center justify-between gap-3 py-3">
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-36 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-3 w-52 animate-pulse rounded bg-zinc-100 dark:bg-zinc-900" />
          </div>
          <div className="h-7 w-20 animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-900" />
        </div>
      ))}
    </div>
  )
}

/** Who is on the project, what they do, and the way to change or end it. Producers only. */
export function TeamMembers({ projectId }: { projectId: string; mobile?: boolean }) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<ProjectTeamMember | null>(null)
  const [modalError, setModalError] = useState<string | null>(null)
  const [lastAttemptedAction, setLastAttemptedAction] = useState<
    { type: 'role'; userId: string; role: ProjectRequestedRole } | { type: 'remove'; userId: string } | null
  >(null)

  const {
    searchQuery,
    setSearchQuery,
    debouncedQuery,
    normalizedQuery,
    members,
    totalCount,
    canAssignProducerRoles,
    isLoading,
    isSearching,
    isError,
    errorMessage,
    clearSearch,
    retry,
    invalidateCache,
  } = useTeamSearch({ projectId })

  const refreshQueries = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['project-members', projectId] }),
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
      ]),
    [projectId, queryClient],
  )

  const changeRole = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: ProjectRequestedRole }) =>
      projectsService.changeMemberRole(projectId, userId, role),
    onSuccess: async (_result, { role }) => {
      setSelected(null)
      setModalError(null)
      setLastAttemptedAction(null)
      invalidateCache()
      await refreshQueries()
      showSuccess(`Role changed to ${role}.`)
    },
    onError: error => {
      const message = resolveErrorMessage(error, 'Could not change the role.')
      setModalError(message)
      showError(message)
    },
  })

  const remove = useMutation({
    mutationFn: (userId: string) => projectsService.removeMember(projectId, userId),
    onSuccess: async () => {
      setSelected(null)
      setModalError(null)
      setLastAttemptedAction(null)
      invalidateCache({ removedMember: true })
      await refreshQueries()
      showSuccess('Removed from the project.')
    },
    onError: error => {
      const message = resolveErrorMessage(error, 'Could not remove this person.')
      setModalError(message)
      showError(message)
    },
  })

  const roles = useMemo(
    () => (canAssignProducerRoles ? ROLES : ROLES.filter(role => !PRODUCER_ROLES.includes(role))),
    [canAssignProducerRoles],
  )

  const sortedMembers = useMemo(() => {
    return [...members].sort((left, right) => {
      if (left.isOwner !== right.isOwner) return left.isOwner ? -1 : 1
      if (left.isYou !== right.isYou) return left.isYou ? -1 : 1
      return left.name.localeCompare(right.name)
    })
  }, [members])

  const handleManage = useCallback((member: ProjectTeamMember) => {
    setModalError(null)
    setLastAttemptedAction(null)
    setSelected(member)
  }, [])

  const handleCloseModal = useCallback(() => {
    setSelected(null)
    setModalError(null)
    setLastAttemptedAction(null)
  }, [])

  const handleSaveRole = useCallback(
    (role: ProjectRequestedRole) => {
      if (!selected) return
      setModalError(null)
      setLastAttemptedAction({ type: 'role', userId: selected.userId, role })
      changeRole.mutate({ userId: selected.userId, role })
    },
    [changeRole, selected],
  )

  const handleRemoveMember = useCallback(() => {
    if (!selected) return
    setModalError(null)
    setLastAttemptedAction({ type: 'remove', userId: selected.userId })
    remove.mutate(selected.userId)
  }, [remove, selected])

  const handleRetryModalAction = useCallback(() => {
    if (!lastAttemptedAction) return
    setModalError(null)
    if (lastAttemptedAction.type === 'role') {
      changeRole.mutate({
        userId: lastAttemptedAction.userId,
        role: lastAttemptedAction.role,
      })
    } else {
      remove.mutate(lastAttemptedAction.userId)
    }
  }, [changeRole, lastAttemptedAction, remove])

  const isFiltering = normalizedQuery.length > 0
  const hasEmptyTeam = !isLoading && !isError && !isFiltering && totalCount === 0
  const badgeText =
    isFiltering && typeof totalCount === 'number'
      ? `${sortedMembers.length} of ${totalCount}`
      : String(totalCount ?? sortedMembers.length)

  return (
    <Surface variant="table" padding="lg">
      {/* Fixed Card Header */}
      <div className="mb-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="section-title">Team</h2>
            {!isLoading && !isError && (
              <span className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                {badgeText}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Manage crew roles and access. Changes take effect immediately.
          </p>
        </div>

        {!hasEmptyTeam && (
          <div className={cn(SETTINGS_SHELL_BASE, 'w-full sm:w-72')}>
            <Search className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
            <input
              type="text"
              value={searchQuery}
              onChange={event => setSearchQuery(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Escape' && searchQuery) {
                  event.preventDefault()
                  clearSearch()
                }
              }}
              placeholder="Search name, role, or email..."
              aria-label="Search team members"
              className="min-w-0 flex-1 bg-transparent text-sm text-inherit placeholder:text-zinc-400 focus:outline-none dark:placeholder:text-zinc-500"
            />
            {isSearching ? (
              <Loader2
                className="h-4 w-4 shrink-0 animate-spin text-zinc-400"
                aria-label="Searching team"
              />
            ) : (
              searchQuery && (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label="Clear search"
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-200/70 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )
            )}
          </div>
        )}
      </div>

      {/* Bounded Scrollable List Container */}
      <BoundedScrollArea viewportClassName="max-h-[540px]">
        {isLoading && <TeamSkeletonRows />}

        {!isLoading && isError && (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-red-200 bg-red-50/80 px-4 py-8 text-center dark:border-red-500/20 dark:bg-red-500/10">
            <p className="text-sm text-red-700 dark:text-red-300">
              {errorMessage || "Couldn't load team results. Check your connection and try again."}
            </p>
            <button
              type="button"
              onClick={retry}
              className="rounded-lg border border-red-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-500/30 dark:bg-zinc-900 dark:text-red-300 dark:hover:bg-red-500/20"
            >
              Retry
            </button>
          </div>
        )}

        {!isLoading && !isError && isSearching && sortedMembers.length === 0 && (
          <TeamSkeletonRows />
        )}

        {!isLoading && !isError && !isSearching && sortedMembers.length === 0 && isFiltering && (
          <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              No crew members match &lsquo;{debouncedQuery.trim()}&rsquo;
            </p>
            <button
              type="button"
              onClick={clearSearch}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-1.5 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 dark:hover:text-white"
            >
              Clear search
            </button>
          </div>
        )}

        {!isLoading && !isError && !isSearching && sortedMembers.length === 0 && !isFiltering && (
          <div className="py-8 text-center">
            <p className="text-sm text-zinc-500 dark:text-zinc-400">
              No active crew members yet.
            </p>
          </div>
        )}

        {!isLoading && !isError && sortedMembers.length > 0 && (
          <ul
            className={cn(
              'divide-y divide-zinc-200/80 transition-opacity duration-150 dark:divide-zinc-800/80',
              isSearching && 'opacity-60',
            )}
          >
            {sortedMembers.map(member => (
              <TeamMemberRow
                key={member.userId}
                member={member}
                onManage={handleManage}
              />
            ))}
          </ul>
        )}
      </BoundedScrollArea>

      {selected && (
        <MemberManageModal
          key={selected.userId}
          member={selected}
          roles={roles}
          busy={changeRole.isPending || remove.isPending}
          pendingAction={changeRole.isPending ? 'role' : remove.isPending ? 'remove' : null}
          errorMessage={modalError}
          onRetry={handleRetryModalAction}
          onClose={handleCloseModal}
          onSave={handleSaveRole}
          onRemove={handleRemoveMember}
        />
      )}
    </Surface>
  )
}
