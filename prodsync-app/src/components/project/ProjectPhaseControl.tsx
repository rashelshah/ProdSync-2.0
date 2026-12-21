import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AssetWrapModal } from '@/components/project/AssetWrapModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { invalidateProjectData, setCachedProjectPhase } from '@/context/project-sync'
import { toProjectUser } from '@/features/auth/access-rules'
import { useAuthStore } from '@/features/auth/auth.store'
import { usePreviewModeStore } from '@/features/auth/previewMode.store'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { canManageProjectWorkflowClient, formatProjectPhase, PROJECT_PHASE_OPTIONS } from '@/features/workflow/projectWorkflow'
import { resolveErrorMessage, showError, showLoading, showSuccess } from '@/lib/toast'
import { projectsService, type AssetWrapCheckResult } from '@/services/projects.service'
import { cn, formatDate } from '@/utils'
import type { ProjectPhase, ProjectRecord } from '@/types'

interface ProjectPhaseControlProps {
  project: ProjectRecord
  showHistory?: boolean
  compact?: boolean
  /** Only the selector, without a label or card around it (used in the header). */
  bare?: boolean
}

export function ProjectPhaseControl({ project, showHistory = false, compact = false, bare = false }: ProjectPhaseControlProps) {
  const queryClient = useQueryClient()
  const user = useAuthStore(state => state.user)
  const { projectMembers } = useResolvedProjectContext()
  // This card can belong to any project, not just the active one, so use that project's membership.
  const projectUser = toProjectUser(user, projectMembers.find(member => member.projectId === project.id))
  const isPreviewing = usePreviewModeStore(state => Boolean(state.previewMember))
  // Mirrors the server's check on PATCH /projects/:id/phase, which has the final say.
  const canManagePhase = !isPreviewing && (canManageProjectWorkflowClient(projectUser) || project.ownerId === user?.id)

  const historyQ = useQuery({
    queryKey: ['project-phase-history', project.id],
    queryFn: () => projectsService.getProjectPhaseHistory(project.id),
    enabled: showHistory,
    staleTime: 30_000,
  })

  const [wrapModalState, setWrapModalState] = useState<{
    targetPhase: ProjectPhase
    wrapCheck: AssetWrapCheckResult | null
  } | null>(null)
  const [isCheckingWrap, setIsCheckingWrap] = useState(false)

  const updatePhaseMutation = useMutation({
    mutationFn: (projectPhase: ProjectPhase) => projectsService.updateProjectPhase(project.id, projectPhase),
    onSuccess: (updatedProject, requestedPhase) => {
      const savedPhase = updatedProject?.projectPhase ?? requestedPhase
      setCachedProjectPhase(queryClient, project.id, savedPhase)
      setWrapModalState(null)
      showSuccess(`Project phase updated to ${formatProjectPhase(savedPhase)}.`, { id: `project-phase-${project.id}` })
    },
    onError: error => {
      showError(resolveErrorMessage(error, 'Project phase could not be updated.'), { id: `project-phase-${project.id}` })
    },
    onSettled: () => {
      // Not awaited: this refetches every open project query, and the selector would stay locked until the slowest one ends.
      void invalidateProjectData(queryClient, { projectId: project.id, userId: user?.id })
    },
  })
  const shownPhase = updatePhaseMutation.isPending ? updatePhaseMutation.variables : project.projectPhase

  async function handlePhaseChange(nextPhase: ProjectPhase) {
    if (nextPhase === project.projectPhase || !canManagePhase || isCheckingWrap) return
    if (nextPhase === 'post_production' || nextPhase === 'completed') {
      setIsCheckingWrap(true)
      try {
        const wrapCheck = await projectsService.getAssetWrapCheck(project.id)
        if (!wrapCheck.canWrapCleanly && wrapCheck.totalUnresolved > 0) {
          setWrapModalState({ targetPhase: nextPhase, wrapCheck })
          return
        }
      } catch {
        // Fall through to standard update if check endpoint is unavailable.
      } finally {
        setIsCheckingWrap(false)
      }
    }
    showLoading('Updating project phase...', { id: `project-phase-${project.id}` })
    updatePhaseMutation.mutate(nextPhase)
  }

  if (bare) {
    return (
      <>
        {/* No room next to the project name on phones; the project cards there carry the same control. */}
        <div className="pointer-events-auto w-40 shrink-0 max-sm:hidden" title={canManagePhase ? undefined : 'Only producers can change the project phase.'}>
          <AppSelect
            value={shownPhase}
            onChange={value => { void handlePhaseChange(value as ProjectPhase) }}
            disabled={!canManagePhase || updatePhaseMutation.isPending || isCheckingWrap}
            ariaLabel="Project phase"
            options={PROJECT_PHASE_OPTIONS}
          />
        </div>
        <AssetWrapModal
          open={Boolean(wrapModalState)}
          targetPhase={wrapModalState?.targetPhase ?? null}
          wrapCheck={wrapModalState?.wrapCheck ?? null}
          isConfirming={updatePhaseMutation.isPending}
          canOverride={canManagePhase}
          onClose={() => setWrapModalState(null)}
          onConfirmWrap={() => {
            if (!wrapModalState) return
            showLoading('Updating project phase...', { id: `project-phase-${project.id}` })
            updatePhaseMutation.mutate(wrapModalState.targetPhase)
          }}
        />
      </>
    )
  }

  return (
    <div className={cn('space-y-3', compact && 'space-y-0')}>
      {compact ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
            Phase
          </span>
          <AppSelect
            value={shownPhase}
            onChange={(value) => { void handlePhaseChange(value as ProjectPhase) }}
            disabled={!canManagePhase || updatePhaseMutation.isPending || isCheckingWrap}
            size="sm"
            className="min-w-[148px]"
            ariaLabel="Project phase"
            options={PROJECT_PHASE_OPTIONS}
          />
        </div>
      ) : (
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/70">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] font-medium text-zinc-700 dark:text-zinc-300">Current Phase</p>
            <AppSelect
              value={shownPhase}
              onChange={(value) => { void handlePhaseChange(value as ProjectPhase) }}
              disabled={!canManagePhase || updatePhaseMutation.isPending || isCheckingWrap}
              className="min-w-[190px]"
              ariaLabel="Project phase"
              options={PROJECT_PHASE_OPTIONS}
            />
          </div>
          {!canManagePhase && (
            <p className="mt-2.5 text-xs text-zinc-500 dark:text-zinc-400">Phase changes are limited to Executive Producers.</p>
          )}
        </div>
      )}
      <AssetWrapModal
        open={Boolean(wrapModalState)}
        targetPhase={wrapModalState?.targetPhase ?? null}
        wrapCheck={wrapModalState?.wrapCheck ?? null}
        isConfirming={updatePhaseMutation.isPending}
        canOverride={canManagePhase}
        onClose={() => setWrapModalState(null)}
        onConfirmWrap={() => {
          if (!wrapModalState) return
          showLoading('Updating project phase...', { id: `project-phase-${project.id}` })
          updatePhaseMutation.mutate(wrapModalState.targetPhase)
        }}
      />

      {showHistory && (
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-zinc-500 dark:text-zinc-400">Phase History</p>
          <div className="mt-3 max-h-[420px] divide-y divide-zinc-200/70 overflow-y-auto settings-scrollbar dark:divide-zinc-800/80">
            {(historyQ.data ?? []).length === 0 ? (
              <p className="py-4 text-[13px] text-zinc-500 dark:text-zinc-400">No phase changes recorded yet.</p>
            ) : (
              historyQ.data?.map(item => (
                <div key={item.id} className="py-3 first:pt-1 last:pb-1">
                  <p className="text-[13.5px] font-medium text-zinc-900 dark:text-white">
                    {item.previousPhase ? `${formatProjectPhase(item.previousPhase)} → ` : ''}{formatProjectPhase(item.newPhase)}
                  </p>
                  <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                    {formatDate(item.changedAt)} · by {item.changedByName}
                  </p>
                  {item.notes && <p className="mt-1.5 text-xs leading-5 text-zinc-600 dark:text-zinc-300">{item.notes}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
