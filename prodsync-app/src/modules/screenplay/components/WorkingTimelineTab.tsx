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
import { AppTooltip } from '@/components/shared/AppTooltip'
import { OpenKpiStrip, type OpenKpiItem } from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { usePersistedPageSize } from '@/hooks/usePersistedPageSize'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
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
  onDismissSceneRevision?: (sceneId: string) => Promise<void> | void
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
  onDismissSceneRevision,
  onOpenSceneReader,
  onOpenNotesTab,
  onNavigateDepartment,
  onGoToUpload,
  onOpenAddScene,
}: WorkingTimelineTabProps) {
  const { reducedMotion } = useTheme()
  const queryClient = useQueryClient()
  const [groupBy, setGroupBy] = useState<GroupingMode>('order')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = usePersistedPageSize('screenplay-timeline-page-size', 10)

  const orderedScenes = useMemo(
    () => [...scenes].sort((a, b) => a.sortOrder - b.sortOrder),
    [scenes],
  )

  const timelineScenes = useMemo(
    () => orderedScenes.filter(scene => scene.status !== 'omitted'),
    [orderedScenes],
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
      ]
      return order
        .map(status => ({
          id: status,
          label: SCENE_STATUS_META[status].label,
          scenes: timelineScenes.filter(scene => scene.status === status),
        }))
        .filter(group => group.scenes.length > 0)
    }

    if (groupBy === 'act') {
      const buckets = new Map<string, ScriptSceneRecord[]>()
      for (const scene of timelineScenes) {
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

    return [{ id: 'all', label: 'Script Sequence', scenes: timelineScenes }]
  }, [groupBy, timelineScenes])

  const totalPages = Math.max(1, Math.ceil(timelineScenes.length / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const pagedGroupedSections = useMemo(() => {
    const startIdx = (safePage - 1) * pageSize
    const endIdx = startIdx + pageSize
    let cursor = 0
    const out: Array<{ id: string; label: string; scenes: ScriptSceneRecord[] }> = []

    for (const group of groupedSections) {
      const groupStart = cursor
      const groupEnd = cursor + group.scenes.length
      cursor = groupEnd
      if (groupEnd <= startIdx || groupStart >= endIdx) continue
      const sliceFrom = Math.max(0, startIdx - groupStart)
      const sliceTo = Math.min(group.scenes.length, endIdx - groupStart)
      const sliced = group.scenes.slice(sliceFrom, sliceTo)
      if (sliced.length > 0) {
        out.push({ ...group, scenes: sliced })
      }
    }
    return out
  }, [groupedSections, pageSize, safePage])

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
      tooltip: 'Standard film length unit. 8/8 equals one full script page.',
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
      <div className="py-12 text-center">
        <div className="mx-auto flex max-w-lg flex-col items-center gap-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent)]">
            <Clapperboard className="h-5 w-5" aria-hidden="true" />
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
      </div>
    )
  }

  return (
    <div className="space-y-8">
      {metrics.remainingCount === 0 && metrics.totalCount > 0 ? (
        <div className="flex items-center gap-2.5 border-l-2 border-l-emerald-500 bg-emerald-500/[0.06] px-4 py-2.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Every scheduled scene is wrapped. Great work on set.</span>
        </div>
      ) : null}

      {/* Boxless Live Production Control Strip */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Live Set Progression
            </p>
            <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">
              Production Control Strip
            </h2>
          </div>
          {!permissions.canUpdateWorkingScene ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[color:var(--app-muted)]">
              <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
              <span>Live status updated by Direction &amp; Production.</span>
            </span>
          ) : null}
        </div>

        <TaperedDivider />

        <div className="grid grid-cols-1 lg:grid-cols-3">
          {/* Stage 1: Previous Scene */}
          <div className="relative flex flex-col justify-between py-4 lg:pr-6">
            <TaperedDivider
              orientation="vertical"
              className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block"
            />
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
                  <p className="text-[13.5px] font-semibold text-[color:var(--app-text)]">
                    {formatSceneShortCode(previousWrappedScene.sceneNumber)} · {previousWrappedScene.slugline}
                  </p>
                  <p className="line-clamp-2 text-[12px] text-[color:var(--app-muted)]">
                    {previousWrappedScene.synopsis || formatPageEighths(previousWrappedScene.pageEighths)}
                  </p>
                </>
              ) : (
                <p className="pt-1.5 text-[12.5px] text-[color:var(--app-muted)]">
                  No scenes have wrapped yet on this draft.
                </p>
              )}
            </div>
            {previousWrappedScene ? (
              <div className="mt-3 flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenSceneReader(previousWrappedScene.id)}
                  className={cn(
                    'cursor-pointer rounded px-1.5 py-0.5 text-[12px] font-medium text-[color:var(--app-accent)] transition-all duration-150 ease-out hover:bg-[color:var(--app-accent-soft)] hover:underline',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  Read Scene
                </button>
                {permissions.canUpdateWorkingScene ? (
                  <AppTooltip content="Move this scene back to Current Working Scene on set.">
                    <button
                      type="button"
                      onClick={() => void onUpdateSceneStatus(previousWrappedScene, 'in_progress', { demoteCurrentTo: 'scheduled' })}
                      className={cn(
                        'ml-auto cursor-pointer rounded px-2 py-0.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-all duration-150 ease-out hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
                        !reducedMotion && 'active:scale-[0.98]',
                      )}
                    >
                      Re-open on set
                    </button>
                  </AppTooltip>
                ) : null}
              </div>
            ) : null}
          </div>

          <TaperedDivider className="lg:hidden" />

          {/* Stage 2: Current Working Scene */}
          <div
            className={cn(
              'relative flex flex-col justify-between py-4 lg:px-6',
              !reducedMotion && 'transition-colors duration-300 ease-out',
              currentWorkingScene
                ? 'border-l-2 border-l-emerald-500 bg-emerald-500/[0.045] pl-4 lg:pl-6'
                : 'border-l-2 border-l-[color:var(--app-border-strong)] pl-4 lg:pl-6',
            )}
          >
            <TaperedDivider
              orientation="vertical"
              className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block"
            />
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
                    <AppTooltip content="Standard film length unit. 8/8 equals one full script page.">
                      <span className="cursor-help text-[11.5px] font-medium tabular-nums text-[color:var(--app-text-secondary)]">
                        {formatPageEighths(currentWorkingScene.pageEighths)}
                      </span>
                    </AppTooltip>
                  </div>

                  <p className="text-[15px] font-semibold leading-snug text-[color:var(--app-text)]">
                    {formatSceneShortCode(currentWorkingScene.sceneNumber)} · {currentWorkingScene.slugline}
                  </p>

                  {(currentWorkingScene.locationName || currentWorkingScene.timeOfDay) ? (
                    <p className="text-[12px] text-[color:var(--app-text-secondary)]">
                      {[currentWorkingScene.locationName, currentWorkingScene.timeOfDay].filter(Boolean).join(' · ')}
                    </p>
                  ) : null}

                  {currentWorkingScene.characters.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {currentWorkingScene.characters.slice(0, 4).map(char => (
                        <span
                          key={char}
                          className="rounded-md bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[color:var(--app-text)]"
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

                <div className="mt-4 flex flex-wrap items-center gap-2 pt-2">
                  {permissions.canUpdateWorkingScene ? (
                    <>
                      <AppTooltip content="Mark Current Working Scene wrapped and promote Up Next on set (5s Undo available).">
                        <button
                          type="button"
                          onClick={() => advanceMutation.mutate()}
                          disabled={advanceMutation.isPending}
                          className={cn(
                            FORM_BTN_PRIMARY,
                            'h-8 cursor-pointer px-3 text-[12px] transition-all duration-150 ease-out disabled:cursor-not-allowed',
                            !reducedMotion && 'active:scale-[0.98]',
                          )}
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
                      </AppTooltip>
                      <AppTooltip content="Flag this scene for reshoot or pickup coverage.">
                        <button
                          type="button"
                          onClick={() => void onUpdateSceneStatus(currentWorkingScene, 'reshoot')}
                          className={cn(
                            FORM_BTN_SECONDARY,
                            'h-8 cursor-pointer px-2.5 text-[11.5px] transition-all duration-150 ease-out',
                            !reducedMotion && 'active:scale-[0.98]',
                          )}
                        >
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
                          <span>Flag for Reshoot</span>
                        </button>
                      </AppTooltip>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenSceneReader(currentWorkingScene.id)}
                        className={cn(
                          FORM_BTN_SECONDARY,
                          'h-8 cursor-pointer px-2.5 text-[12px] transition-all duration-150 ease-out',
                          !reducedMotion && 'active:scale-[0.98]',
                        )}
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Read Scene</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenNotesTab(currentWorkingScene.id)}
                        className={cn(
                          FORM_BTN_SECONDARY,
                          'h-8 cursor-pointer px-2.5 text-[12px] transition-all duration-150 ease-out',
                          !reducedMotion && 'active:scale-[0.98]',
                        )}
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
                    className={cn(
                      FORM_BTN_PRIMARY,
                      'h-8 cursor-pointer self-start px-3 text-[12px] transition-all duration-150 ease-out',
                      !reducedMotion && 'active:scale-[0.98]',
                    )}
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Start {formatSceneShortCode(upNextScene.sceneNumber)}</span>
                  </button>
                ) : null}
              </div>
            )}
          </div>

          <TaperedDivider className="lg:hidden" />

          {/* Stage 3: Up Next Scene */}
          <div className="flex flex-col justify-between py-4 lg:pl-6">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  Up Next Scene
                </span>
                {upNextScene ? (
                  <span className="text-[11px] font-medium tabular-nums text-[color:var(--app-muted)]">
                    {formatPageEighths(upNextScene.pageEighths)}
                  </span>
                ) : null}
              </div>
              {upNextScene ? (
                <>
                  <p className="text-[13.5px] font-semibold text-[color:var(--app-text)]">
                    {formatSceneShortCode(upNextScene.sceneNumber)} · {upNextScene.slugline}
                  </p>
                  <p className="line-clamp-2 text-[12px] text-[color:var(--app-muted)]">
                    {upNextScene.synopsis || (upNextScene.characters.slice(0, 3).join(', ') || 'Queued next in script order.')}
                  </p>
                </>
              ) : (
                <p className="pt-1.5 text-[12.5px] text-[color:var(--app-muted)]">
                  No additional scenes queued.
                </p>
              )}
            </div>
            {upNextScene ? (
              <div className="mt-3 flex items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onOpenSceneReader(upNextScene.id)}
                  className={cn(
                    'cursor-pointer rounded px-1.5 py-0.5 text-[12px] font-medium text-[color:var(--app-accent)] transition-all duration-150 ease-out hover:bg-[color:var(--app-accent-soft)] hover:underline',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  Read Scene
                </button>
                {permissions.canUpdateWorkingScene ? (
                  <AppTooltip content="Promote this scene to Current Working Scene on set immediately.">
                    <button
                      type="button"
                      onClick={() => void onUpdateSceneStatus(upNextScene, 'in_progress')}
                      className={cn(
                        'ml-auto cursor-pointer rounded-md border border-[color:var(--app-border)] px-2.5 py-1 text-[12px] font-semibold text-[color:var(--app-text)] transition-all duration-150 ease-out hover:border-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent-soft-text)]',
                        !reducedMotion && 'active:scale-[0.98]',
                      )}
                    >
                      Set as Working
                    </button>
                  </AppTooltip>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Sleek Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11.5px] text-[color:var(--app-muted)]">
            <span>Production Scene Completion</span>
            <span className="font-semibold tabular-nums text-[color:var(--app-text)]">
              {metrics.wrappedCount} of {metrics.totalCount} scenes ({metrics.percent}%)
            </span>
          </div>
          <div className="h-[3px] w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]">
            <div
              className={cn(
                'h-full rounded-full bg-[color:var(--app-accent)]',
                !reducedMotion && 'transition-[width] duration-300 ease-out',
              )}
              style={{ width: `${metrics.percent}%` }}
            />
          </div>
        </div>
      </section>

      {/* Productivity KPIs */}
      <OpenKpiStrip items={kpiItems} />

      {/* Interactive Working Scene Tree */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[color:var(--app-muted)]" aria-hidden="true" />
            <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
              Working Scene Timeline
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-1">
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
                onClick={() => {
                  setGroupBy(option.id)
                  setPage(1)
                }}
                className={cn(
                  'cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium transition-all duration-150 ease-out',
                  !reducedMotion && 'active:scale-[0.98]',
                  groupBy === option.id
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-6">
          {pagedGroupedSections.map(group => (
            <div key={group.id} className="space-y-2">
              {groupedSections.length > 1 ? (
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                  {group.label} ({group.scenes.length})
                </p>
              ) : null}

              <TaperedDivider />
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {group.scenes.map(scene => {
                  const statusMeta = SCENE_STATUS_META[scene.status]
                  const isWorking = scene.status === 'in_progress'
                  const missingLocation =
                    (scene.status === 'scheduled' || scene.status === 'in_progress') &&
                    scene.linkedCounts.locations === 0
                  const deptChips = [
                    scene.linkedCounts.wardrobe > 0
                      ? { label: `${scene.linkedCounts.wardrobe} Wardrobe`, path: '/wardrobe', dept: 'Wardrobe' }
                      : null,
                    scene.linkedCounts.locations > 0
                      ? { label: `${scene.linkedCounts.locations} Location`, path: '/locations', dept: 'Locations' }
                      : null,
                    scene.linkedCounts.transport > 0
                      ? { label: `${scene.linkedCounts.transport} Vehicle`, path: '/transport', dept: 'Transport' }
                      : null,
                    scene.linkedCounts.actors > 0
                      ? { label: `${scene.linkedCounts.actors} Cast`, path: '/actors', dept: 'Cast' }
                      : null,
                    scene.linkedCounts.art > 0
                      ? { label: `${scene.linkedCounts.art} Art`, path: '/expenses', dept: 'Art' }
                      : null,
                    scene.linkedCounts.camera > 0
                      ? { label: `${scene.linkedCounts.camera} Camera`, path: '/camera', dept: 'Camera' }
                      : null,
                    scene.linkedCounts.budget > 0
                      ? { label: `${scene.linkedCounts.budget} Budget`, path: '/budget', dept: 'Budget' }
                      : null,
                  ].filter((item): item is { label: string; path: string; dept: string } => Boolean(item))

                  return (
                    <div
                      key={scene.id}
                      className={cn(
                        'flex flex-col gap-3 px-2 py-3.5 sm:flex-row sm:items-center sm:justify-between',
                        !reducedMotion && 'transition-colors duration-200',
                        isWorking
                          ? 'border-l-2 border-l-emerald-500 bg-emerald-500/[0.045] pl-3.5'
                          : 'hover:bg-[color:var(--app-surface-hover)]',
                      )}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', statusMeta.dotClass)} aria-hidden="true" />
                          <span className="text-[12.5px] font-semibold tabular-nums text-[color:var(--app-text)]">
                            {formatSceneShortCode(scene.sceneNumber)}
                          </span>
                          <span className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                            {scene.slugline}
                          </span>
                          <span className="text-[11.5px] tabular-nums text-[color:var(--app-muted)]">
                            · {formatPageEighths(scene.pageEighths)}
                          </span>
                          {missingLocation ? (
                            <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
                              Location unassigned
                            </span>
                          ) : null}
                          {scene.revisedAfterWrap ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5 rounded bg-amber-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
                              <span>Script changed after wrap</span>
                              {permissions.canUpdateWorkingScene || permissions.canManageScripts ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void onUpdateSceneStatus(scene, 'reshoot')}
                                    className="cursor-pointer underline decoration-dotted underline-offset-2 hover:text-amber-900 dark:hover:text-amber-100"
                                  >
                                    Flag for Reshoot
                                  </button>
                                  {onDismissSceneRevision ? (
                                    <button
                                      type="button"
                                      onClick={() => void onDismissSceneRevision(scene.id)}
                                      className="cursor-pointer opacity-80 hover:opacity-100 hover:underline"
                                    >
                                      Dismiss
                                    </button>
                                  ) : null}
                                </>
                              ) : null}
                            </span>
                          ) : scene.revisionState === 'new' ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
                              <span>New</span>
                              {onDismissSceneRevision && (permissions.canUpdateWorkingScene || permissions.canManageScripts) ? (
                                <button
                                  type="button"
                                  onClick={() => void onDismissSceneRevision(scene.id)}
                                  className="cursor-pointer opacity-75 hover:opacity-100 hover:underline"
                                  aria-label={`Dismiss New tag on ${formatSceneShortCode(scene.sceneNumber)}`}
                                >
                                  Dismiss
                                </button>
                              ) : null}
                            </span>
                          ) : scene.revisionState === 'revised' ? (
                            <span className="inline-flex items-center gap-1 rounded bg-sky-500/12 px-1.5 py-0.5 text-[10.5px] font-medium text-sky-700 dark:text-sky-300">
                              <span>Revised</span>
                              {onDismissSceneRevision && (permissions.canUpdateWorkingScene || permissions.canManageScripts) ? (
                                <button
                                  type="button"
                                  onClick={() => void onDismissSceneRevision(scene.id)}
                                  className="cursor-pointer opacity-75 hover:opacity-100 hover:underline"
                                  aria-label={`Dismiss Revised tag on ${formatSceneShortCode(scene.sceneNumber)}`}
                                >
                                  Dismiss
                                </button>
                              ) : null}
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[color:var(--app-muted)]">
                          {scene.characters.length > 0 ? (
                            <span className="truncate">
                              Cast: {scene.characters.slice(0, 4).join(', ')}
                              {scene.characters.length > 4 ? ` +${scene.characters.length - 4}` : ''}
                            </span>
                          ) : null}
                          {deptChips.map(chip => (
                            <AppTooltip
                              key={chip.path}
                              content={`Open ${chip.dept} filtered to ${formatSceneShortCode(scene.sceneNumber)}.`}
                            >
                              <button
                                type="button"
                                onClick={() => onNavigateDepartment(chip.path, scene.id)}
                                className="cursor-pointer rounded bg-[color:var(--app-surface-muted)]/70 px-1.5 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)] transition-colors duration-150 ease-out hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent-soft-text)]"
                              >
                                {chip.label}
                              </button>
                            </AppTooltip>
                          ))}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenSceneReader(scene.id)}
                          className={cn(
                            'inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-all duration-150 ease-out hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
                            !reducedMotion && 'active:scale-[0.98]',
                          )}
                        >
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Read</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenNotesTab(scene.id)}
                          className={cn(
                            'inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-all duration-150 ease-out hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
                            !reducedMotion && 'active:scale-[0.98]',
                          )}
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
              <TaperedDivider />
            </div>
          ))}

          <TablePagination
            page={safePage}
            pageSize={pageSize}
            totalItems={timelineScenes.length}
            pageSizeOptions={[5, 10, 15]}
            itemLabel="scenes"
            onPageChange={setPage}
            onPageSizeChange={size => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </div>
      </section>
    </div>
  )
}
