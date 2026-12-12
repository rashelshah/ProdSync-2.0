import { memo, useCallback, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Loader2, Search, X } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
import {
  getEnabledModuleCount,
  loadMemberPermissions,
  saveMemberPermissions,
  type MemberPermissionProfile,
} from '@/features/auth/permissionsAdapter'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { projectsService } from '@/services/projects.service'
import { cn } from '@/utils'
import type { ProjectRequestedRole, ProjectTeamMember } from '@/types'
import { MemberAccessMatrixPanel } from '../components/MemberAccessMatrixPanel'
import { BoundedScrollArea, SETTINGS_SHELL_BASE } from '../components/SettingsControls'
import { useTeamSearch } from '../hooks/useTeamSearch'

const ROLES: ProjectRequestedRole[] = [
  'Executive Producer', 'Line Producer', 'Production Manager', 'Production Coordinator', '1st AD', 'DOP', '1st AC',
  'Camera Operator', 'Data Wrangler', 'Art Director', 'Art Assistant', 'Transport Captain', 'Driver', 'Editor', 'Colorist',
  'Costume Supervisor', 'Wardrobe Stylist', 'Actor Coordinator', 'Junior Artist Coordinator', 'Crew Member',
]
const PRODUCER_ROLES: ProjectRequestedRole[] = ['Executive Producer', 'Line Producer']

const TeamRosterRow = memo(function TeamRosterRow({
  member,
  isSelected,
  moduleCount,
  onSelect,
}: {
  member: ProjectTeamMember
  isSelected: boolean
  moduleCount: number
  onSelect: (member: ProjectTeamMember) => void
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(member)}
        aria-current={isSelected ? 'true' : undefined}
        className={cn(
          'flex w-full items-center justify-between gap-3 border-l-2 px-3.5 py-3 text-left transition-colors',
          isSelected
            ? 'border-l-orange-500 bg-orange-500/[0.06]'
            : 'border-l-transparent hover:bg-zinc-100/70 dark:hover:bg-white/[0.03]',
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[13.5px] font-medium text-zinc-900 dark:text-white">
              {member.name}
            </span>
            {member.isOwner && (
              <span className="inline-flex items-center rounded border border-orange-500/25 bg-orange-500/12 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-orange-600 dark:text-orange-400">
                Owner
              </span>
            )}
            {member.isYou && (
              <span className="inline-flex items-center rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-300">
                You
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
            {member.role}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[11px] font-medium text-zinc-600 tabular-nums dark:bg-white/[0.06] dark:text-zinc-300">
            {moduleCount} {moduleCount === 1 ? 'module' : 'modules'}
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-400 lg:hidden" aria-hidden="true" />
        </div>
      </button>
    </li>
  )
})

function TeamSkeletonRows() {
  return (
    <div className="divide-y divide-zinc-200/80 px-3.5 dark:divide-zinc-800/80" aria-hidden="true">
      {[0, 1, 2, 3, 4].map(item => (
        <div key={item} className="flex min-h-[58px] items-center justify-between gap-3 py-3">
          <div className="flex-1 space-y-2">
            <div className="h-3.5 w-32 animate-pulse rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-3 w-24 animate-pulse rounded bg-zinc-100 dark:bg-zinc-900" />
          </div>
          <div className="h-5 w-16 animate-pulse rounded bg-zinc-100 dark:bg-zinc-900" />
        </div>
      ))}
    </div>
  )
}

/** Who is on the project, granular module access matrix, and live read-only preview. */
export function TeamMembers({ projectId }: { projectId: string; mobile?: boolean }) {
  const queryClient = useQueryClient()
  const previewMember = usePreviewModeStore(state => state.previewMember)
  const permissionsRevision = usePreviewModeStore(state => state.permissionsRevision)
  const bumpPermissionsRevision = usePreviewModeStore(state => state.bumpPermissionsRevision)

  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [panelError, setPanelError] = useState<string | null>(null)
  const [lastAttemptedAction, setLastAttemptedAction] = useState<
    | { type: 'permissions'; userId: string; role: ProjectRequestedRole; profile: MemberPermissionProfile }
    | { type: 'remove'; userId: string }
    | null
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

  const savePermissionsMutation = useMutation({
    mutationFn: async ({
      userId,
      role,
      previousRole,
      profile,
    }: {
      userId: string
      role: ProjectRequestedRole
      previousRole: ProjectRequestedRole
      profile: MemberPermissionProfile
    }) => {
      if (role !== previousRole) {
        await projectsService.changeMemberRole(projectId, userId, role)
      }
      saveMemberPermissions(projectId, userId, role, profile)
      return { userId, role }
    },
    onSuccess: async ({ role }) => {
      setPanelError(null)
      setLastAttemptedAction(null)
      bumpPermissionsRevision()
      invalidateCache()
      await refreshQueries()
      showSuccess(`Access updated for ${role}.`)
    },
    onError: error => {
      const message = resolveErrorMessage(error, 'Could not update member permissions.')
      setPanelError(message)
      showError(message)
    },
  })

  const remove = useMutation({
    mutationFn: (userId: string) => projectsService.removeMember(projectId, userId),
    onSuccess: async () => {
      setSelectedUserId(null)
      setMobileDrawerOpen(false)
      setPanelError(null)
      setLastAttemptedAction(null)
      bumpPermissionsRevision()
      invalidateCache({ removedMember: true })
      await refreshQueries()
      showSuccess('Removed from the project.')
    },
    onError: error => {
      const message = resolveErrorMessage(error, 'Could not remove this person.')
      setPanelError(message)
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

  const activeMember = useMemo(() => {
    if (sortedMembers.length === 0) return null
    return sortedMembers.find(member => member.userId === selectedUserId) ?? sortedMembers[0]
  }, [selectedUserId, sortedMembers])

  const moduleCountMap = useMemo(() => {
    void permissionsRevision
    const map = new Map<string, number>()
    for (const member of sortedMembers) {
      const profile = loadMemberPermissions(projectId, member.userId, member.role)
      map.set(member.userId, getEnabledModuleCount(profile))
    }
    return map
  }, [permissionsRevision, projectId, sortedMembers])

  const handleSelectMember = useCallback((member: ProjectTeamMember) => {
    setSelectedUserId(member.userId)
    setPanelError(null)
    setLastAttemptedAction(null)
    setMobileDrawerOpen(true)
  }, [])

  const handleSavePermissions = useCallback(
    ({ userId, role, profile }: { userId: string; role: ProjectRequestedRole; profile: MemberPermissionProfile }) => {
      const target = sortedMembers.find(item => item.userId === userId)
      if (!target) return
      setPanelError(null)
      setLastAttemptedAction({ type: 'permissions', userId, role, profile })
      savePermissionsMutation.mutate({
        userId,
        role,
        previousRole: target.role,
        profile,
      })
    },
    [savePermissionsMutation, sortedMembers],
  )

  const handleRemoveMember = useCallback(
    (userId: string) => {
      setPanelError(null)
      setLastAttemptedAction({ type: 'remove', userId })
      remove.mutate(userId)
    },
    [remove],
  )

  const handleRetryAction = useCallback(() => {
    if (!lastAttemptedAction) return
    setPanelError(null)
    if (lastAttemptedAction.type === 'permissions') {
      const target = sortedMembers.find(item => item.userId === lastAttemptedAction.userId)
      if (!target) return
      savePermissionsMutation.mutate({
        userId: lastAttemptedAction.userId,
        role: lastAttemptedAction.role,
        previousRole: target.role,
        profile: lastAttemptedAction.profile,
      })
    } else {
      remove.mutate(lastAttemptedAction.userId)
    }
  }, [lastAttemptedAction, remove, savePermissionsMutation, sortedMembers])

  const isFiltering = normalizedQuery.length > 0
  const hasEmptyTeam = !isLoading && !isError && !isFiltering && totalCount === 0
  const badgeText =
    isFiltering && typeof totalCount === 'number'
      ? `${sortedMembers.length} of ${totalCount}`
      : String(totalCount ?? sortedMembers.length)
  const isReadOnlyPreview = Boolean(previewMember && previewMember.projectId === projectId)

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="section-title">Team & Access Matrix</h2>
            {!isLoading && !isError && (
              <span className="inline-flex items-center rounded-md border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-[11px] font-medium tabular-nums text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                {badgeText}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400">
            Manage crew roles and access. Changes take effect immediately.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Panel: Searchable Unit Roster */}
        <Surface variant="table" padding="none" className="lg:col-span-4 overflow-hidden flex flex-col">
          <div className="border-b border-zinc-200/80 p-3.5 dark:border-zinc-800">
            {!hasEmptyTeam ? (
              <div className={cn(SETTINGS_SHELL_BASE, 'h-9 w-full')}>
                <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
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
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-inherit placeholder:text-zinc-400 focus:outline-none dark:placeholder:text-zinc-500"
                />
                {isSearching ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-zinc-400" aria-label="Searching team" />
                ) : (
                  searchQuery && (
                    <button
                      type="button"
                      onClick={clearSearch}
                      aria-label="Clear search"
                      className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )
                )}
              </div>
            ) : (
              <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Unit Roster</p>
            )}
          </div>

          <BoundedScrollArea viewportClassName="max-h-[540px]">
            {isLoading && <TeamSkeletonRows />}

            {!isLoading && isError && (
              <div className="m-3 flex flex-col items-center justify-center gap-2.5 rounded-lg border border-red-200 bg-red-50/80 px-3 py-6 text-center dark:border-red-500/20 dark:bg-red-500/10">
                <p className="text-xs text-red-700 dark:text-red-300">
                  {errorMessage || "Couldn't load team results. Check your connection and try again."}
                </p>
                <button
                  type="button"
                  onClick={retry}
                  className="rounded-md border border-red-300 bg-white px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-500/30 dark:bg-zinc-900 dark:text-red-300 dark:hover:bg-red-500/20"
                >
                  Retry
                </button>
              </div>
            )}

            {!isLoading && !isError && isSearching && sortedMembers.length === 0 && <TeamSkeletonRows />}

            {!isLoading && !isError && !isSearching && sortedMembers.length === 0 && isFiltering && (
              <div className="flex flex-col items-center justify-center gap-2.5 px-4 py-10 text-center">
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  No crew members match &lsquo;{debouncedQuery.trim()}&rsquo;
                </p>
                <button type="button" onClick={clearSearch} className="btn-soft h-8 px-3 text-xs">
                  Clear search
                </button>
              </div>
            )}

            {!isLoading && !isError && !isSearching && sortedMembers.length === 0 && !isFiltering && (
              <div className="px-4 py-10 text-center text-xs text-zinc-500 dark:text-zinc-400">
                No active crew members yet.
              </div>
            )}

            {!isLoading && !isError && sortedMembers.length > 0 && (
              <ul
                className={cn(
                  'divide-y divide-zinc-200/70 transition-opacity duration-150 dark:divide-zinc-800/80',
                  isSearching && 'opacity-60',
                )}
              >
                {sortedMembers.map(member => (
                  <TeamRosterRow
                    key={member.userId}
                    member={member}
                    isSelected={activeMember?.userId === member.userId}
                    moduleCount={moduleCountMap.get(member.userId) ?? 0}
                    onSelect={handleSelectMember}
                  />
                ))}
              </ul>
            )}
          </BoundedScrollArea>
        </Surface>

        {/* Right Panel (Desktop): Role & Granular Module Access Matrix */}
        <Surface variant="table" padding="md" className="hidden lg:block lg:col-span-8">
          {activeMember ? (
            <MemberAccessMatrixPanel
              key={`${projectId}:${activeMember.userId}:${activeMember.role}`}
              projectId={projectId}
              member={activeMember}
              roles={roles}
              isSaving={savePermissionsMutation.isPending}
              isRemoving={remove.isPending}
              errorMessage={panelError}
              onRetry={handleRetryAction}
              onSavePermissions={handleSavePermissions}
              onRemoveMember={handleRemoveMember}
              isReadOnlyPreview={isReadOnlyPreview}
            />
          ) : (
            <div className="flex h-full min-h-[260px] items-center justify-center text-[13px] text-zinc-500 dark:text-zinc-400">
              Select a team member from the roster to inspect or configure access permissions.
            </div>
          )}
        </Surface>
      </div>

      {/* Mobile Drawer for Selected Member Access Matrix */}
      {mobileDrawerOpen && activeMember && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="max-h-[88vh] w-full overflow-y-auto rounded-t-2xl border-t border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
            onClick={e => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-zinc-200/80 pb-2.5 dark:border-zinc-800">
              <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
                Access Controls
              </span>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close access panel"
                className="flex h-7 w-7 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <MemberAccessMatrixPanel
              key={`mobile:${projectId}:${activeMember.userId}:${activeMember.role}`}
              projectId={projectId}
              member={activeMember}
              roles={roles}
              isSaving={savePermissionsMutation.isPending}
              isRemoving={remove.isPending}
              errorMessage={panelError}
              onRetry={handleRetryAction}
              onSavePermissions={handleSavePermissions}
              onRemoveMember={handleRemoveMember}
              isReadOnlyPreview={isReadOnlyPreview}
            />
          </div>
        </div>
      )}
    </div>
  )
}
