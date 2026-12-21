import { useMemo, useState } from 'react'
import { BookOpen, Clapperboard, Loader2, NotebookPen, Plus, RotateCcw, Search, Sparkles, Upload } from 'lucide-react'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { CANVAS_ROW, CANVAS_TH, CANVAS_THEAD_ROW } from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TablePagination } from '@/components/shared/TablePagination'
import { usePersistedPageSize } from '@/hooks/usePersistedPageSize'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import {
  SCENE_STATUS_META,
  type SceneStatus,
  type ScreenplayPermissions,
  type ScriptSceneRecord,
  formatPageEighths,
  formatSceneShortCode,
} from '@/modules/screenplay/types'
import { cn } from '@/utils'

interface ScenesBreakdownTabProps {
  scenes: ScriptSceneRecord[]
  permissions: ScreenplayPermissions
  retryingSceneId?: string | null
  onRetrySceneAiBudget?: (sceneId: string) => void
  onOpenSceneReader: (sceneId: string) => void
  onOpenNotesTab: (sceneId: string) => void
  onNavigateDepartment: (path: string, sceneId: string) => void
  onUpdateSceneStatus: (scene: ScriptSceneRecord, nextStatus: SceneStatus) => Promise<boolean>
  onDismissSceneRevision?: (sceneId: string) => Promise<void> | void
  onGoToUpload: () => void
  onOpenAddScene: () => void
}

export function ScenesBreakdownTab({
  scenes,
  permissions,
  retryingSceneId,
  onRetrySceneAiBudget,
  onOpenSceneReader,
  onOpenNotesTab,
  onNavigateDepartment,
  onUpdateSceneStatus,
  onDismissSceneRevision,
  onGoToUpload,
  onOpenAddScene,
}: ScenesBreakdownTabProps) {
  const { reducedMotion } = useTheme()
  const [search, setSearch] = useState('')
  const [intExtFilter, setIntExtFilter] = useState('')
  const [timeFilter, setTimeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [characterFilter, setCharacterFilter] = useState('')
  const [showOmitted, setShowOmitted] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = usePersistedPageSize('screenplay-scenes-page-size', 10)

  const omittedCount = useMemo(
    () => scenes.filter(scene => scene.status === 'omitted').length,
    [scenes],
  )

  const timeOptions = useMemo(() => {
    const unique = Array.from(
      new Set(scenes.map(scene => scene.timeOfDay?.trim().toUpperCase()).filter((v): v is string => Boolean(v))),
    ).sort()
    return [{ value: '', label: 'All Times' }, ...unique.map(v => ({ value: v, label: v }))]
  }, [scenes])

  const characterOptions = useMemo(() => {
    const unique = Array.from(new Set(scenes.flatMap(scene => scene.characters))).sort()
    return [{ value: '', label: 'All Characters' }, ...unique.map(c => ({ value: c, label: c }))]
  }, [scenes])

  const statusOptions = useMemo(
    () => [
      { value: '', label: 'All Statuses' },
      ...(Object.keys(SCENE_STATUS_META) as SceneStatus[]).map(key => ({
        value: key,
        label: SCENE_STATUS_META[key].label,
      })),
    ],
    [],
  )

  const intExtOptions = [
    { value: '', label: 'INT / EXT' },
    { value: 'INT', label: 'INT' },
    { value: 'EXT', label: 'EXT' },
    { value: 'INT/EXT', label: 'INT/EXT' },
    { value: 'EST', label: 'EST' },
  ]

  const hasFilters = Boolean(
    search.trim() || intExtFilter || timeFilter || statusFilter || characterFilter,
  )

  const clearFilters = () => {
    setSearch('')
    setIntExtFilter('')
    setTimeFilter('')
    setStatusFilter('')
    setCharacterFilter('')
    setPage(1)
  }

  const filteredScenes = useMemo(() => {
    const q = search.trim().toLowerCase()
    return scenes.filter(scene => {
      if (!showOmitted && statusFilter !== 'omitted' && scene.status === 'omitted') return false
      if (intExtFilter && scene.intExt !== intExtFilter) return false
      if (timeFilter && (scene.timeOfDay ?? '').toUpperCase() !== timeFilter) return false
      if (statusFilter && scene.status !== statusFilter) return false
      if (characterFilter && !scene.characters.includes(characterFilter)) return false
      if (!q) return true
      return (
        scene.sceneNumber.toLowerCase().includes(q)
        || scene.slugline.toLowerCase().includes(q)
        || (scene.locationName ?? '').toLowerCase().includes(q)
        || (scene.synopsis ?? '').toLowerCase().includes(q)
        || scene.characters.some(c => c.toLowerCase().includes(q))
      )
    })
  }, [characterFilter, intExtFilter, scenes, search, showOmitted, statusFilter, timeFilter])

  const totalPages = Math.max(1, Math.ceil(filteredScenes.length / pageSize))
  const safePage = Math.min(Math.max(1, page), totalPages)
  const paginatedScenes = useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filteredScenes.slice(start, start + pageSize)
  }, [filteredScenes, pageSize, safePage])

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
                  No Scenes Extracted Yet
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
            <p className="text-[13px] leading-relaxed text-[color:var(--app-muted)]">
              No script has been uploaded for this production yet. Once Direction uploads a draft, live scenes and call-sheet breakdowns will appear here.
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]" />
            <input
              type="text"
              value={search}
              onChange={e => {
                setSearch(e.target.value)
                setPage(1)
              }}
              placeholder="Search scene, slugline, cast..."
              className={cn(FORM_INPUT_CLASS, 'pl-8')}
            />
          </div>
          <AppSelect
            value={intExtFilter}
            onChange={val => {
              setIntExtFilter(val)
              setPage(1)
            }}
            options={intExtOptions}
            searchable={false}
            ariaLabel="Filter by interior or exterior"
          />
          <AppSelect
            value={timeFilter}
            onChange={val => {
              setTimeFilter(val)
              setPage(1)
            }}
            options={timeOptions}
            searchable={false}
            ariaLabel="Filter by time of day"
          />
          <AppSelect
            value={statusFilter}
            onChange={val => {
              setStatusFilter(val)
              setPage(1)
            }}
            options={statusOptions}
            searchable={false}
            ariaLabel="Filter by status"
          />
          <AppSelect
            value={characterFilter}
            onChange={val => {
              setCharacterFilter(val)
              setPage(1)
            }}
            options={characterOptions}
            ariaLabel="Filter by character"
          />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {omittedCount > 0 ? (
            <button
              type="button"
              onClick={() => {
                setShowOmitted(prev => !prev)
                setPage(1)
              }}
              className={cn(
                FORM_BTN_SECONDARY,
                'cursor-pointer transition-all duration-150 ease-out',
                showOmitted && 'border-[color:var(--app-accent)] text-[color:var(--app-accent)]',
              )}
            >
              <span>{showOmitted ? `Hide omitted (${omittedCount})` : `Show omitted (${omittedCount})`}</span>
            </button>
          ) : null}
          {hasFilters ? (
            <button type="button" onClick={clearFilters} className={FORM_BTN_SECONDARY}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset filters</span>
            </button>
          ) : null}
          {permissions.canManageScripts ? (
            <button type="button" onClick={onOpenAddScene} className={FORM_BTN_PRIMARY}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add Scene</span>
            </button>
          ) : null}
        </div>
      </div>

      <TaperedDivider />

      {filteredScenes.length === 0 ? (
        <div className="py-12 text-center">
          <div className="space-y-3">
            <p className="text-[14px] font-medium text-[color:var(--app-text)]">
              No scenes match your current filters.
            </p>
            <button
              type="button"
              onClick={clearFilters}
              className="text-[13px] font-semibold text-[color:var(--app-accent)] hover:underline"
            >
              Clear filters
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Open Desktop Breakdown Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Scene</th>
                  <th className={CANVAS_TH}>Slugline &amp; Synopsis</th>
                  <th className={CANVAS_TH}>Cast</th>
                  <th className={CANVAS_TH}>
                    <AppTooltip content="Standard film length unit. 8/8 equals one full script page.">
                      <span className="cursor-help underline decoration-dotted underline-offset-4">Pages</span>
                    </AppTooltip>
                  </th>
                  <th className={CANVAS_TH}>Status</th>
                  <th className={CANVAS_TH}>Synced Departments</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedScenes.map(scene => {
                  const statusMeta = SCENE_STATUS_META[scene.status]
                  const chips = buildDeptChips(scene)
                  const missingLocation =
                    (scene.status === 'scheduled' || scene.status === 'in_progress') &&
                    scene.linkedCounts.locations === 0
                  return (
                    <tr key={scene.id} className={CANVAS_ROW}>
                      <td className="px-3 py-3.5 align-top font-semibold text-[13px] tabular-nums text-[color:var(--app-text)] whitespace-nowrap">
                        {formatSceneShortCode(scene.sceneNumber)}
                      </td>
                      <td className="px-3 py-3.5 align-top max-w-xs">
                        <button
                          type="button"
                          onClick={() => onOpenSceneReader(scene.id)}
                          className="cursor-pointer text-left text-[13px] font-semibold text-[color:var(--app-text)] transition-colors duration-150 hover:text-[color:var(--app-accent)]"
                        >
                          {scene.slugline}
                        </button>
                        {scene.synopsis ? (
                          <p className="mt-0.5 line-clamp-1 text-[12px] text-[color:var(--app-muted)]">
                            {scene.synopsis}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5 align-top text-[12px] text-[color:var(--app-text-secondary)]">
                        {scene.characters.length > 0 ? (
                          <span>
                            {scene.characters.slice(0, 3).join(', ')}
                            {scene.characters.length > 3 ? ` +${scene.characters.length - 3}` : ''}
                          </span>
                        ) : (
                          <span className="text-[color:var(--app-muted)]">None</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top text-[12.5px] font-medium tabular-nums text-[color:var(--app-text)] whitespace-nowrap">
                        {formatPageEighths(scene.pageEighths)}
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        <div className="space-y-1">
                          <StatusBadge variant={statusMeta.badgeVariant} label={statusMeta.label} />
                          {missingLocation ? (
                            <p className="text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
                              Location unassigned
                            </p>
                          ) : null}
                          {scene.revisedAfterWrap ? (
                            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-medium text-amber-700 dark:text-amber-300">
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
                            </div>
                          ) : scene.revisionState === 'new' ? (
                            <div className="inline-flex items-center gap-1 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300">
                              <span>New</span>
                              {onDismissSceneRevision && (permissions.canUpdateWorkingScene || permissions.canManageScripts) ? (
                                <button
                                  type="button"
                                  onClick={() => void onDismissSceneRevision(scene.id)}
                                  className="cursor-pointer opacity-75 hover:opacity-100 hover:underline"
                                >
                                  Dismiss
                                </button>
                              ) : null}
                            </div>
                          ) : scene.revisionState === 'revised' ? (
                            <div className="inline-flex items-center gap-1 text-[10.5px] font-medium text-sky-700 dark:text-sky-300">
                              <span>Revised</span>
                              {onDismissSceneRevision && (permissions.canUpdateWorkingScene || permissions.canManageScripts) ? (
                                <button
                                  type="button"
                                  onClick={() => void onDismissSceneRevision(scene.id)}
                                  className="cursor-pointer opacity-75 hover:opacity-100 hover:underline"
                                >
                                  Dismiss
                                </button>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-3.5 align-top">
                        {chips.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {chips.map(chip => (
                              <AppTooltip
                                key={chip.path}
                                content={`View ${chip.label} linked to ${formatSceneShortCode(scene.sceneNumber)}.`}
                              >
                                <button
                                  type="button"
                                  onClick={() => onNavigateDepartment(chip.path, scene.id)}
                                  className="cursor-pointer rounded bg-[color:var(--app-surface-muted)]/75 px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)] transition-colors duration-150 ease-out hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent-soft-text)]"
                                >
                                  {chip.label}
                                </button>
                              </AppTooltip>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11.5px] text-[color:var(--app-muted)]">No links yet</span>
                        )}
                      </td>
                      <td className="px-3 py-3.5 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {onRetrySceneAiBudget ? (
                            <AppTooltip content="Re-run AI budget extraction for this scene only.">
                              <button
                                type="button"
                                disabled={retryingSceneId === scene.id}
                                onClick={() => onRetrySceneAiBudget(scene.id)}
                                aria-label={`Re-analyze ${formatSceneShortCode(scene.sceneNumber)} for budget`}
                                className={cn(
                                  'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[color:var(--app-muted)] transition-all duration-150 ease-out hover:bg-[color:var(--app-accent-soft)] hover:text-[color:var(--app-accent)] disabled:cursor-not-allowed',
                                  !reducedMotion && 'active:scale-[0.98]',
                                )}
                              >
                                {retryingSceneId === scene.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </AppTooltip>
                          ) : null}
                          <button
                            type="button"
                            onClick={() => onOpenSceneReader(scene.id)}
                            className={cn(
                              'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] transition-all duration-150 ease-out hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
                              !reducedMotion && 'active:scale-[0.98]',
                            )}
                          >
                            <BookOpen className="h-3 w-3" aria-hidden="true" />
                            <span>Read</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenNotesTab(scene.id)}
                            className={cn(
                              'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] transition-all duration-150 ease-out hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]',
                              !reducedMotion && 'active:scale-[0.98]',
                            )}
                          >
                            <NotebookPen className="h-3 w-3" aria-hidden="true" />
                            <span>Notes</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Boxless Mobile Rows */}
          <div className="divide-y divide-[color:var(--app-hairline)] md:hidden">
            {paginatedScenes.map(scene => {
              const statusMeta = SCENE_STATUS_META[scene.status]
              const chips = buildDeptChips(scene)
              return (
                <div key={scene.id} className="space-y-2.5 py-4 transition-colors hover:bg-[color:var(--app-surface-hover)]">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                        {formatSceneShortCode(scene.sceneNumber)} · {scene.slugline}
                      </p>
                      <p className="text-[11.5px] text-[color:var(--app-muted)]">
                        {formatPageEighths(scene.pageEighths)}
                        {scene.characters.length > 0 ? ` · ${scene.characters.slice(0, 3).join(', ')}` : ''}
                      </p>
                    </div>
                    <StatusBadge variant={statusMeta.badgeVariant} label={statusMeta.label} />
                  </div>
                  {scene.revisedAfterWrap || scene.revisionState === 'new' || scene.revisionState === 'revised' ? (
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      {scene.revisedAfterWrap ? (
                        <span className="font-medium text-amber-700 dark:text-amber-300">
                          Script changed after wrap
                        </span>
                      ) : scene.revisionState === 'new' ? (
                        <span className="font-medium text-emerald-700 dark:text-emerald-300">New</span>
                      ) : (
                        <span className="font-medium text-sky-700 dark:text-sky-300">Revised</span>
                      )}
                      {scene.revisedAfterWrap && (permissions.canUpdateWorkingScene || permissions.canManageScripts) ? (
                        <button
                          type="button"
                          onClick={() => void onUpdateSceneStatus(scene, 'reshoot')}
                          className="cursor-pointer text-amber-700 underline decoration-dotted dark:text-amber-300"
                        >
                          Flag for Reshoot
                        </button>
                      ) : null}
                      {onDismissSceneRevision && (permissions.canUpdateWorkingScene || permissions.canManageScripts) ? (
                        <button
                          type="button"
                          onClick={() => void onDismissSceneRevision(scene.id)}
                          className="cursor-pointer text-[color:var(--app-muted)] hover:underline"
                        >
                          Dismiss
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                  {scene.synopsis ? (
                    <p className="text-[12px] text-[color:var(--app-text-secondary)]">{scene.synopsis}</p>
                  ) : null}
                  {chips.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {chips.map(chip => (
                        <button
                          key={chip.path}
                          type="button"
                          onClick={() => onNavigateDepartment(chip.path, scene.id)}
                          className="cursor-pointer rounded bg-[color:var(--app-surface-muted)]/75 px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:text-[color:var(--app-accent)]"
                        >
                          {chip.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onOpenSceneReader(scene.id)}
                      className={cn(FORM_BTN_SECONDARY, 'h-8 flex-1 cursor-pointer text-[12px]')}
                    >
                      Read Scene
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenNotesTab(scene.id)}
                      className={cn(FORM_BTN_SECONDARY, 'h-8 flex-1 cursor-pointer text-[12px]')}
                    >
                      Shot List
                    </button>
                  </div>
                </div>
              )
            })}
          </div>

          <TablePagination
            page={safePage}
            pageSize={pageSize}
            totalItems={filteredScenes.length}
            pageSizeOptions={[5, 10, 15]}
            itemLabel="scenes"
            onPageChange={setPage}
            onPageSizeChange={size => {
              setPageSize(size)
              setPage(1)
            }}
          />
        </>
      )}
    </div>
  )
}

function buildDeptChips(scene: ScriptSceneRecord) {
  return [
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
    scene.linkedCounts.budget > 0
      ? { label: `${scene.linkedCounts.budget} Budget`, path: '/budget' }
      : null,
  ].filter((item): item is { label: string; path: string } => Boolean(item))
}
