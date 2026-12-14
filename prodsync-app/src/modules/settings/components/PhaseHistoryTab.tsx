import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { AssetWrapModal } from '@/components/project/AssetWrapModal'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { formatProjectPhase, PROJECT_PHASE_OPTIONS } from '@/features/workflow/projectWorkflow'
import { projectsService, type AssetWrapCheckResult } from '@/services/projects.service'
import { cn, formatDate } from '@/utils'
import type { ProjectPhase } from '@/types'
import { BoundedScrollArea, SettingsField, SettingsSelect } from './SettingsControls'

interface PhaseHistoryTabProps {
  projectId: string
  projectPhase: ProjectPhase
  canEditProject: boolean
  onPhaseChange: (phase: ProjectPhase) => void
}

export function PhaseHistoryTab({
  projectId,
  projectPhase,
  canEditProject,
  onPhaseChange,
}: PhaseHistoryTabProps) {
  const historyQ = useQuery({
    queryKey: ['project-phase-history', projectId],
    queryFn: () => projectsService.getProjectPhaseHistory(projectId),
    enabled: Boolean(projectId),
    staleTime: 30_000,
  })

  const history = useMemo(() => {
    const items = historyQ.data ?? []
    return [...items].sort(
      (left, right) => new Date(right.changedAt).getTime() - new Date(left.changedAt).getTime(),
    )
  }, [historyQ.data])

  const [wrapModalState, setWrapModalState] = useState<{
    targetPhase: ProjectPhase
    wrapCheck: AssetWrapCheckResult | null
  } | null>(null)
  const [isCheckingWrap, setIsCheckingWrap] = useState(false)

  async function handleSelectPhase(nextPhase: ProjectPhase) {
    if (nextPhase === projectPhase || !canEditProject || isCheckingWrap) return
    if (nextPhase === 'post_production' || nextPhase === 'completed') {
      setIsCheckingWrap(true)
      try {
        const wrapCheck = await projectsService.getAssetWrapCheck(projectId)
        if (!wrapCheck.canWrapCleanly && wrapCheck.totalUnresolved > 0) {
          setWrapModalState({ targetPhase: nextPhase, wrapCheck })
          return
        }
      } catch {
        // Allow transition if wrap check endpoint cannot be reached.
      } finally {
        setIsCheckingWrap(false)
      }
    }
    onPhaseChange(nextPhase)
  }

  return (
    <div className="max-w-4xl space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <SettingsField label="Current Phase" htmlFor="settings-current-phase" className="w-full sm:max-w-sm">
          <SettingsSelect
            id="settings-current-phase"
            value={projectPhase}
            disabled={!canEditProject || isCheckingWrap}
            onChange={event => { void handleSelectPhase(event.target.value as ProjectPhase) }}
          >
            {PROJECT_PHASE_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SettingsSelect>
        </SettingsField>

        <AssetWrapModal
          open={Boolean(wrapModalState)}
          targetPhase={wrapModalState?.targetPhase ?? null}
          wrapCheck={wrapModalState?.wrapCheck ?? null}
          canOverride={canEditProject}
          onClose={() => setWrapModalState(null)}
          onConfirmWrap={() => {
            if (!wrapModalState) return
            const chosen = wrapModalState.targetPhase
            setWrapModalState(null)
            onPhaseChange(chosen)
          }}
        />

        {!canEditProject && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
            <Lock className="h-3 w-3" aria-hidden="true" />
            EP Access Only
          </span>
        )}
      </div>

      <TaperedDivider />

      <div>
        <div className="flex items-center gap-2">
          <h2 className="section-title">Phase History</h2>
          {!historyQ.isLoading && !historyQ.isError && (
            <span className="inline-flex items-center rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2 py-0.5 text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
              {history.length}
            </span>
          )}
        </div>

        {historyQ.isLoading && (
          <p className="mt-4 text-[13px] text-[color:var(--app-muted)]">
            Loading phase history...
          </p>
        )}

        {historyQ.isError && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-l-2 border-red-500 bg-red-500/[0.08] px-4 py-3 text-[13px] text-red-600 dark:text-red-300">
            <span>Could not load phase history.</span>
            <button
              type="button"
              onClick={() => void historyQ.refetch()}
              className="rounded-md border border-red-500/40 px-3 py-1 text-xs font-semibold hover:bg-red-500/15"
            >
              Retry
            </button>
          </div>
        )}

        {!historyQ.isLoading && !historyQ.isError && history.length === 0 && (
          <p className="mt-4 text-[13px] text-[color:var(--app-muted)]">
            No phase changes recorded yet.
          </p>
        )}

        {!historyQ.isLoading && !historyQ.isError && history.length > 0 && (
          <BoundedScrollArea className="mt-4" viewportClassName="max-h-[540px]">
            <ol className="relative ml-2 space-y-5 border-l border-[color:var(--app-border)] py-1 pl-6">
              {history.map((item, index) => (
                <li key={item.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full border-2',
                      index === 0
                        ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent)]'
                        : 'border-[color:var(--app-border-strong)] bg-[color:var(--app-bg)]',
                    )}
                  />
                  <p className="text-[13.5px] font-semibold text-[color:var(--app-text)]">
                    {item.previousPhase ? `${formatProjectPhase(item.previousPhase)} → ` : ''}
                    {formatProjectPhase(item.newPhase)}
                  </p>
                  <p className="mt-0.5 text-xs text-[color:var(--app-muted)]">
                    {formatDate(item.changedAt)} · by {item.changedByName}
                  </p>
                  {item.notes && (
                    <p className="mt-1 text-[13px] leading-relaxed text-[color:var(--app-text-secondary)]">
                      {item.notes}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </BoundedScrollArea>
        )}
      </div>
    </div>
  )
}
