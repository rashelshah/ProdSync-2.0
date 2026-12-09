import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
import { formatProjectPhase, PROJECT_PHASE_OPTIONS } from '@/features/workflow/projectWorkflow'
import { projectsService } from '@/services/projects.service'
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

  return (
    <div className="max-w-4xl space-y-6">
      <Surface variant="table" padding="lg">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <SettingsField label="Current Phase" htmlFor="settings-current-phase" className="w-full sm:max-w-sm">
            <SettingsSelect
              id="settings-current-phase"
              value={projectPhase}
              disabled={!canEditProject}
              onChange={event => onPhaseChange(event.target.value as ProjectPhase)}
            >
              {PROJECT_PHASE_OPTIONS.map(option => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </SettingsSelect>
          </SettingsField>

          {!canEditProject && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              <Lock className="h-3 w-3 text-zinc-400" aria-hidden="true" />
              EP Access Only
            </span>
          )}
        </div>
      </Surface>

      <Surface variant="table" padding="lg">
        <div className="flex items-center gap-2.5">
          <h2 className="section-title">Phase History</h2>
          {!historyQ.isLoading && !historyQ.isError && (
            <span className="inline-flex items-center rounded-full border border-zinc-200 bg-zinc-100 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              {history.length}
            </span>
          )}
        </div>

        {historyQ.isLoading && (
          <p className="mt-4 text-sm text-zinc-500 dark:text-zinc-400">
            Loading phase history...
          </p>
        )}

        {historyQ.isError && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
            <span>Could not load phase history.</span>
            <button
              type="button"
              onClick={() => void historyQ.refetch()}
              className="rounded-md border border-red-300 px-3 py-1 text-xs font-semibold hover:bg-red-100 dark:border-red-500/30 dark:hover:bg-red-500/20"
            >
              Retry
            </button>
          </div>
        )}

        {!historyQ.isLoading && !historyQ.isError && history.length === 0 && (
          <p className="mt-4 text-sm text-zinc-500 dark:text-zinc-400">
            No phase changes recorded yet.
          </p>
        )}

        {!historyQ.isLoading && !historyQ.isError && history.length > 0 && (
          <BoundedScrollArea className="mt-5" viewportClassName="max-h-[560px]">
            <ol className="relative ml-2 space-y-6 border-l border-zinc-200 py-1 pl-6 dark:border-zinc-800">
              {history.map((item, index) => (
                <li key={item.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute -left-[29px] top-1.5 h-2.5 w-2.5 rounded-full border-2',
                      index === 0
                        ? 'border-orange-500 bg-orange-500'
                        : 'border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-950',
                    )}
                  />
                  <p className="text-sm font-semibold text-zinc-900 dark:text-white">
                    {item.previousPhase ? `${formatProjectPhase(item.previousPhase)} → ` : ''}
                    {formatProjectPhase(item.newPhase)}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    {formatDate(item.changedAt)} · by {item.changedByName}
                  </p>
                  {item.notes && (
                    <p className="mt-1.5 text-sm leading-6 text-zinc-600 dark:text-zinc-300">
                      {item.notes}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </BoundedScrollArea>
        )}
      </Surface>
    </div>
  )
}
