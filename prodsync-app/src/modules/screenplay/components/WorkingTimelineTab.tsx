import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import toast from 'react-hot-toast'
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clapperboard,
  Clock,
  Layers,
  Loader2,
  NotebookPen,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Upload,
} from 'lucide-react'
import { AppSelect } from '@/components/shared/AppSelect'
import { OpenKpiStrip, type OpenKpiItem } from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Surface } from '@/components/shared/Surface'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  SCENE_STATUS_META,
  type SceneStatus,
  type ScreenplayPermissions,
  type ScriptSceneRecord,
  formatPageEighths,
  formatSceneShortCode,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn } from '@/utils'

type GroupingMode = 'order' | 'status' | 'act'

interface WorkingTimelineTabProps {
  projectId: string | null
  scenes: ScriptSceneRecord[]
  permissions: ScreenplayPermissions
  onUpdateSceneStatus: (
    scene: ScriptSceneRecord,
    nextStatus: SceneStatus,
    options?: { silent?: boolean; demoteCurrentTo?: 'wrapped' | 'scheduled' },
  ) => Promise<boolean>
  onOpenSceneReader: (sceneId: string) => void
  onOpenNotesTab: (sceneId: string) => void
  onNavigateDepartment: (path: string, sceneId: string) => void
  onGoToUpload: () => void
  onOpenAddScene: () => void
}

const STATUS_SELECT_OPTIONS = (Object.keys(SCENE_STATUS_META) as SceneStatus[]).map(status => ({
  value: status,
  label: SCENE_STATUS_META[status].label,
}))

function formatWrappedTime(iso: string | null): string {
  if (!iso) return 'Wrapped earlier'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Wrapped earlier'
  return `Wrapped ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

export function WorkingTimelineTab({
  projectId,
  scenes,
  permissions,
  onUpdateSceneStatus,
  onOpenSceneReader,
  onOpenNotesTab,
  onNavigateDepartment,
  onGoToUpload,
  onOpenAddScene,
}: WorkingTimelineTabProps) {
  const { reducedMotion } = useTheme()
  const queryClient = useQueryClient()
  const [groupBy, setGroupBy] = useState<GroupingMode>('order')

  const orderedScenes = useMemo(
    () => [...scenes].sort((a, b) => a.sortOrder - b.sortOrder),
    [scenes],
  )

  const currentWorkingScene = useMemo(
    () => orderedScenes.find(scene => scene.status === 'in_progress') ?? null,
    [orderedScenes],
  )

  const previousWrappedScene = useMemo(() => {
    const wrapped = orderedScenes.filter(scene => scene.status === 'wrapped')
    if (wrapped.length === 0) return null
    return [...wrapped].sort((a, b) => {
      const timeA = a.wrappedAt ? Date.parse(a.wrappedAt) : 0
      const timeB = b.wrappedAt ? Date.parse(b.wrappedAt) : 0
      if (timeB !== timeA) return timeB - timeA
      return b.sortOrder - a.sortOrder
    })[0]
  }, [orderedScenes])

  const upNextScene = useMemo(() => {
    const candidates = orderedScenes.filter(
      scene =>
        scene.id !== currentWorkingScene?.id
        && scene.status !== 'wrapped'
        && scene.status !== 'omitted',
    )
    if (candidates.length === 0) return null
    if (!currentWorkingScene) return candidates[0]
    return candidates.find(scene => scene.sortOrder > currentWorkingScene.sortOrder) ?? candidates[0]
  }, [currentWorkingScene, orderedScenes])

  const metrics = useMemo(() => {
    const active = orderedScenes.filter(scene => scene.status !== 'omitted')
    const wrapped = active.filter(scene => scene.status === 'wrapped')
    const remaining = active.filter(scene => scene.status !== 'wrapped')
    const reshoots = active.filter(scene => scene.status === 'reshoot')
    const totalEighths = active.reduce((sum, s) => sum + Math.max(1, s.pageEighths), 0)
    const wrappedEighths = wrapped.reduce((sum, s) => sum + Math.max(1, s.pageEighths), 0)
    const percent = active.length > 0 ? Math.round((wrapped.length / active.length) * 100) : 0
    return {
      totalCount: active.length,
      wrappedCount: wrapped.length,
      remainingCount: remaining.length,
      reshootCount: reshoots.length,
      totalEighths,
      wrappedEighths,
      percent,
    }
  }, [orderedScenes])

  const advanceMutation = useMutation({
    mutationFn: async () => {
      if (!projectId) throw new Error('Select a project first.')
      const prevWrapped = currentWorkingScene
      const targetNext = upNextScene
      const prevNextStatus = targetNext?.status ?? 'scheduled'
      const result = await screenplayService.advanceWorkingScene(projectId, targetNext?.id)
      return { result, prevWrapped, targetNext, prevNextStatus }
    },
    onSuccess: async ({ result, prevWrapped, targetNext, prevNextStatus }) => {
      if (projectId) {
        await queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] })
      }
      const wrappedCode = result.wrappedScene
        ? formatSceneShortCode(result.wrappedScene.sceneNumber)
        : prevWrapped
          ? formatSceneShortCode(prevWrapped.sceneNumber)
          : 'Current scene'
      const nextScene = result.nextScene ?? targetNext
      const message = nextScene
        ? `${wrappedCode} wrapped. Now shooting ${formatSceneShortCode(nextScene.sceneNumber)} (${nextScene.slugline}).`
        : `${wrappedCode} wrapped. All remaining scenes are completed.`

      toast.custom(
        t => (
          <div
            className={cn(
              'pointer-events-auto flex max-w-md items-center gap-3 rounded-xl border border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-strong)] px-3.5 py-2.5 text-[13px] text-[color:var(--app-text)] shadow-xl',
              t.visible ? 'opacity-100' : 'opacity-0',
            )}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" aria-hidden="true" />
            <span className="min-w-0 flex-1 leading-snug">{message}</span>
            {prevWrapped && projectId ? (
              <button
                type="button"
                onClick={async () => {
                  toast.dismiss(t.id)
                  try {
                    if (nextScene) {
                      await screenplayService.updateSceneStatus(projectId, nextScene.id, {
                        status: prevNextStatus,
                      })
                    }
                    await screenplayService.updateSceneStatus(projectId, prevWrapped.id, {
                      status: 'in_progress',
                      demoteCurrentTo: 'scheduled',
                    })
                    await queryClient.invalidateQueries({ queryKey: ['screenplay-scenes', projectId] })
                    showSuccess(`Reverted back to ${formatSceneShortCode(prevWrapped.sceneNumber)}.`)
                  } catch (error) {
                    showError(resolveErrorMessage(error, 'Could not undo scene transition.'))
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 py-1 text-[11.5px] font-semibold text-[color:var(--app-accent)] hover:bg-[color:var(--app-surface-muted)]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Undo</span>
              </button>
            ) : null}
          </div>
        ),
        { duration: 5000 },
      )
    },
    onError: error => {
      showError(resolveErrorMessage(error, 'Could not advance the working scene.'))
    },
  })

  const groupedSections = useMemo(() => {
    if (groupBy === 'status') {
      const order: SceneStatus[] = [
        'in_progress',
        'scheduled',
        'breakdown_ready',
        'drafted',
        'reshoot',
        'wrapped',
        'omitted',
      ]
      return order
        .map(status => ({
          id: status,
          label: SCENE_STATUS_META[status].label,
          scenes: orderedScenes.filter(scene => scene.status === status),
        }))
        .filter(group => group.scenes.length > 0)
    }

    if (groupBy === 'act') {
      const buckets = new Map<string, ScriptSceneRecord[]>()
      for (const scene of orderedScenes) {
        const label = scene.shootDay?.trim() || scene.actLabel?.trim() || 'Unassigned Block'
        const list = buckets.get(label) ?? []
        list.push(scene)
        buckets.set(label, list)
      }
      return Array.from(buckets.entries()).map(([label, items]) => ({
        id: label,
        label,
        scenes: items,
      }))
    }

    return [{ id: 'all', label: 'Script Sequence', scenes: orderedScenes }]
  }, [groupBy, orderedScenes])

  const kpiItems: OpenKpiItem[] = [
    {
      id: 'wrapped',
      label: 'Scenes Wrapped',
      value: `${metrics.wrappedCount} / ${metrics.totalCount}`,
      subtext: `${metrics.percent}% of active scenes complete`,
      tone: metrics.percent === 100 && metrics.totalCount > 0 ? 'success' : 'default',
      progress: { percent: metrics.percent },
    },
    {
      id: 'eighths',
      label: 'Page Eighths Shot',
      value: formatPageEighths(metrics.wrappedEighths),
      subtext: `of ${formatPageEighths(metrics.totalEighths)} total pages`,
    },
    {
      id: 'remaining',
      label: 'Remaining Scenes',
      value: String(metrics.remainingCount),
      subtext: metrics.remainingCount === 0 && metrics.totalCount > 0 ? 'Schedule complete' : 'Scheduled or pending shoot',
    },
    {
      id: 'reshoots',
      label: 'Reshoots Flagged',
      value: String(metrics.reshootCount),
      subtext: metrics.reshootCount > 0 ? 'Marked for pickup or reshoot' : 'No reshoots flagged',
      tone: metrics.reshootCount > 0 ? 'warning' : 'default',
    },
  ]

  if (scenes.length === 0) {
    return (
      <Surface variant="raised" padding="lg" className="text-center">
        <div className="mx-auto flex max-w-lg flex-col items-center gap-4 py-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]">
            <Clapperboard className="h-6 w-6" aria-hidden="true" />
          </div>
          {permissions.canManageScripts ? (
            <>
              <div className="space-y-1.5">
                <h2 className="text-[16px] font-semibold text-[color:var(--app-text)]">
                  Working Timeline Ready
                </h2>
                <p className="text-[13px] leading-relaxed text-[color:var(--app-muted)]">
                  No script uploaded yet. Upload a .pdf, .fdx, .fountain, or .docx screenplay to extract scenes and sync them across every department.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button type="button" onClick={onGoToUpload} className={FORM_BTN_PRIMARY}>
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Upload First Script</span>
                </button>
                <button type="button" onClick={onOpenAddScene} className={FORM_BTN_SECONDARY}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add Scene Manually</span>
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-1.5">
              <h2 className="text-[16px] font-semibold text-[color:var(--app-text)]">
                Waiting for Script Upload
              </h2>
              <p className="text-[13px] leading-relaxed text-[color:var(--app-muted)]">
                No script has been uploaded for this production yet. Once Direction uploads a draft, live scenes and call-sheet breakdowns will appear here.
              </p>
            </div>
          )}
        </div>
      </Surface>
    )
  }

  return (
    <div className="space-y-6">
      {metrics.remainingCount === 0 && metrics.totalCount > 0 ? (
        <Surface variant="muted" padding="sm" className="border-emerald-500/30 bg-emerald-500/10">
          <div className="flex items-center gap-2.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Every scheduled scene is wrapped. Great work on set.</span>
          </div>
        </Surface>
      ) : null}

      {/* Live Production Control Strip */}
      <Surface variant="raised" padding="md" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Live Set Progression
            </p>
            <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">
              Production Control Strip
            </h2>
          </div>
          {!permissions.canUpdateWorkingScene ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-3 py-1 text-[11.5px] font-medium text-[color:var(--app-text-secondary)]">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>Live status updated by Direction &amp; Production.</span>
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {/* Stage 1: Previous Scene */}
          <div className="flex flex-col justify-between rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] p-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Previous Scene
                </span>
                {previousWrappedScene ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[color:var(--app-muted)]">
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>{formatWrappedTime(previousWrappedScene.wrappedAt)}</span>
                  </span>
                ) : null}
              </div>
              {previousWrappedScene ? (
                <>
                  <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                    {formatSceneShortCode(previousWrappedScene.sceneNumber)} · {previousWrappedScene.slugline}
                  </p>
                  <p className="line-clamp-2 text-[12px] text-[color:var(--app-muted)]">
                    {previousWrappedScene.synopsis || formatPageEighths(previousWrappedScene.pageEighths)}
                  </p>
                </>
              ) : (
                <p className="pt-2 text-[12.5px] text-[color:var(--app-muted)]">
                  No scenes have wrapped yet on this draft.
                </p>
              )}
            </div>
            {previousWrappedScene ? (
              <div className="mt-3 flex items-center gap-2 pt-2 border-t border-[color:var(--app-hairline)]">
                <button
                  type="button"
                  onClick={() => onOpenSceneReader(previousWrappedScene.id)}
                  className="text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                >
                  Read Scene
                </button>
                {permissions.canUpdateWorkingScene ? (
                  <button
                    type="button"
                    onClick={() => void onUpdateSceneStatus(previousWrappedScene, 'in_progress', { demoteCurrentTo: 'scheduled' })}
                    className="ml-auto text-[11.5px] font-medium text-[color:var(--app-text-secondary)] hover:text-[color:var(--app-text)]"
                  >
                    Re-open on set
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Stage 2: Current Working Scene */}
          <div
            className={cn(
              'flex flex-col justify-between rounded-xl border p-4',
              !reducedMotion && 'transition-colors duration-300 ease-out',
              currentWorkingScene
                ? 'border-emerald-500/45 bg-emerald-500/[0.06] ring-1 ring-emerald-500/20'
                : 'border-dashed border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-muted)]',
            )}
          >
            {currentWorkingScene ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-emerald-600 dark:text-emerald-400">
                      <span className="relative flex h-2 w-2">
                        {!reducedMotion ? (
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                        ) : null}
                        <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
                      </span>
                      <span>Current Working Scene</span>
                    </span>
                    <span className="text-[11.5px] font-medium text-[color:var(--app-text-secondary)]">
                      {formatPageEighths(currentWorkingScene.pageEighths)}
                    </span>
                  </div>

                  <p className="text-[14px] font-semibold leading-snug text-[color:var(--app-text)]">
                    {formatSceneShortCode(currentWorkingScene.sceneNumber)} · {currentWorkingScene.slugline}
                  </p>

                  {(currentWorkingScene.locationName || currentWorkingScene.timeOfDay) ? (
                    <p className="text-[12px] text-[color:var(--app-text-secondary)]">
                      {[currentWorkingScene.locationName, currentWorkingScene.timeOfDay].filter(Boolean).join(' · ')}
                    </p>
                  ) : null}

                  {currentWorkingScene.characters.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {currentWorkingScene.characters.slice(0, 4).map(char => (
                        <span
                          key={char}
                          className="rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] px-1.5 py-0.5 text-[10.5px] font-medium text-[color:var(--app-text)]"
                        >
                          {char}
                        </span>
                      ))}
                      {currentWorkingScene.characters.length > 4 ? (
                        <span className="px-1 text-[10.5px] text-[color:var(--app-muted)]">
                          +{currentWorkingScene.characters.length - 4}
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-[color:var(--app-hairline)] pt-3">
                  {permissions.canUpdateWorkingScene ? (
                    <>
                      <button
                        type="button"
                        onClick={() => advanceMutation.mutate()}
                        disabled={advanceMutation.isPending}
                        className={cn(FORM_BTN_PRIMARY, 'h-8 px-3 text-[12px]')}
                      >
                        {advanceMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>
                          {advanceMutation.isPending ? 'Advancing...' : 'Wrap & Move to Next Scene'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onUpdateSceneStatus(currentWorkingScene, 'reshoot')}
                        className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-[11.5px]')}
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                        <span>Flag for Reshoot</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenSceneReader(currentWorkingScene.id)}
                        className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-[12px]')}
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Read Scene</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenNotesTab(currentWorkingScene.id)}
                        className={cn(FORM_BTN_SECONDARY, 'h-8 px-2.5 text-[12px]')}
                      >
                        <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Shot List</span>
                      </button>
                    </>
                  )}
                </div>
              </>
            ) : (
              <div className="flex h-full flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                    Current Working Scene
                  </span>
                  <p className="text-[13px] leading-relaxed text-[color:var(--app-text-secondary)]">
                    No scene is currently active on set. Select any scheduled scene below to start tracking live progress.
                  </p>
                </div>
                {permissions.canUpdateWorkingScene && upNextScene ? (
                  <button
                    type="button"
                    onClick={() => void onUpdateSceneStatus(upNextScene, 'in_progress')}
                    className={cn(FORM_BTN_PRIMARY, 'h-8 self-start px-3 text-[12px]')}
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Start {formatSceneShortCode(upNextScene.sceneNumber)}</span>
                  </button>
                ) : null}
              </div>
            )}
          </div>

          {/* Stage 3: Up Next Scene */}
          <div className="flex flex-col justify-between rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] p-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Up Next Scene
                </span>
                {upNextScene ? (
                  <span className="text-[11px] font-medium text-[color:var(--app-muted)]">
                    {formatPageEighths(upNextScene.pageEighths)}
                  </span>
                ) : null}
              </div>
              {upNextScene ? (
                <>
                  <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                    {formatSceneShortCode(upNextScene.sceneNumber)} · {upNextScene.slugline}
                  </p>
                  <p className="line-clamp-2 text-[12px] text-[color:var(--app-muted)]">
                    {upNextScene.synopsis || (upNextScene.characters.slice(0, 3).join(', ') || 'Queued next in script order.')}
                  </p>
                </>
              ) : (
                <p className="pt-2 text-[12.5px] text-[color:var(--app-muted)]">
                  No additional scenes queued.
                </p>
              )}
            </div>
            {upNextScene ? (
              <div className="mt-3 flex items-center gap-2 border-t border-[color:var(--app-hairline)] pt-2">
                <button
                  type="button"
                  onClick={() => onOpenSceneReader(upNextScene.id)}
                  className="text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                >
                  Read Scene
                </button>
                {permissions.canUpdateWorkingScene ? (
                  <button
                    type="button"
                    onClick={() => void onUpdateSceneStatus(upNextScene, 'in_progress')}
                    className="ml-auto text-[11.5px] font-semibold text-[color:var(--app-text)] hover:text-[color:var(--app-accent)]"
                  >
                    Set as Working
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Animated Overall Progress Bar */}
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-[11.5px] text-[color:var(--app-muted)]">
            <span>Production Scene Completion</span>
            <span className="font-semibold text-[color:var(--app-text)]">
              {metrics.wrappedCount} of {metrics.totalCount} scenes ({metrics.percent}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-[color:var(--app-surface-muted)]">
            <div
              className={cn(
                'h-full rounded-full bg-[color:var(--app-accent)]',
                !reducedMotion && 'transition-[width] duration-300 ease-out',
              )}
              style={{ width: `${metrics.percent}%` }}
            />
          </div>
        </div>
      </Surface>

      {/* Productivity KPIs */}
      <OpenKpiStrip items={kpiItems} />

      {/* Interactive Working Scene Tree */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[color:var(--app-muted)]" aria-hidden="true" />
            <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
              Working Scene Timeline
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-1">
            {(
              [
                { id: 'order', label: 'Script Order' },
                { id: 'status', label: 'Status' },
                { id: 'act', label: 'Act / Shoot Day' },
              ] as const
            ).map(option => (
              <button
                key={option.id}
                type="button"
                onClick={() => setGroupBy(option.id)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[12px] font-medium transition-colors',
                  groupBy === option.id
                    ? 'bg-[color:var(--app-accent)] text-[color:var(--app-accent-fg)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          {groupedSections.map(group => (
            <div key={group.id} className="space-y-2">
              {groupedSections.length > 1 ? (
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  {group.label} ({group.scenes.length})
                </p>
              ) : null}

              <div className="divide-y divide-[color:var(--app-hairline)] overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]">
                {group.scenes.map(scene => {
                  const statusMeta = SCENE_STATUS_META[scene.status]
                  const isWorking = scene.status === 'in_progress'
                  const deptChips = [
                    scene.linkedCounts.wardrobe > 0
                      ? { label: `${scene.linkedCounts.wardrobe} Wardrobe`, path: '/wardrobe' }
                      : null,
                    scene.linkedCounts.locations > 0
                      ? { label: `${scene.linkedCounts.locations} Location`, path: '/locations' }
                      : null,
                    scene.linkedCounts.transport > 0
                      ? { label: `${scene.linkedCounts.transport} Vehicle`, path: '/transport' }
                      : null,
                    scene.linkedCounts.actors > 0
                      ? { label: `${scene.linkedCounts.actors} Cast`, path: '/actors' }
                      : null,
                    scene.linkedCounts.art > 0
                      ? { label: `${scene.linkedCounts.art} Art`, path: '/expenses' }
                      : null,
                    scene.linkedCounts.camera > 0
                      ? { label: `${scene.linkedCounts.camera} Camera`, path: '/camera' }
                      : null,
                  ].filter((item): item is { label: string; path: string } => Boolean(item))

                  return (
                    <div
                      key={scene.id}
                      className={cn(
                        'flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
                        !reducedMotion && 'transition-colors duration-200',
                        isWorking
                          ? 'bg-emerald-500/[0.06]'
                          : 'hover:bg-[color:var(--app-surface-hover)]',
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', statusMeta.dotClass)} aria-hidden="true" />
                          <span className="text-[12.5px] font-semibold text-[color:var(--app-text)]">
                            {formatSceneShortCode(scene.sceneNumber)}
                          </span>
                          <span className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                            {scene.slugline}
                          </span>
                          <span className="text-[11.5px] text-[color:var(--app-muted)]">
                            · {formatPageEighths(scene.pageEighths)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[color:var(--app-muted)]">
                          {scene.characters.length > 0 ? (
                            <span className="truncate">
                              Cast: {scene.characters.slice(0, 4).join(', ')}
                              {scene.characters.length > 4 ? ` +${scene.characters.length - 4}` : ''}
                            </span>
                          ) : null}
                          {deptChips.map(chip => (
                            <button
                              key={chip.path}
                              type="button"
                              onClick={() => onNavigateDepartment(chip.path, scene.id)}
                              className="rounded-md bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)] hover:text-[color:var(--app-accent)]"
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenSceneReader(scene.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[color:var(--app-border)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                        >
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Read</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenNotesTab(scene.id)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[color:var(--app-border)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                        >
                          <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Shots ({scene.linkedCounts.notes})</span>
                        </button>

                        {permissions.canUpdateWorkingScene ? (
                          <div className="w-36">
                            <AppSelect
                              value={scene.status}
                              onChange={val => void onUpdateSceneStatus(scene, val as SceneStatus)}
                              options={STATUS_SELECT_OPTIONS}
                              searchable={false}
                              size="sm"
                              ariaLabel={`Status for ${scene.sceneNumber}`}
                            />
                          </div>
                        ) : (
                          <StatusBadge variant={statusMeta.badgeVariant} label={statusMeta.label} />
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
