import { useMemo, useState } from 'react'
import { BookOpen, Clapperboard, NotebookPen, Plus, RotateCcw, Search, Upload } from 'lucide-react'
import { AppSelect } from '@/components/shared/AppSelect'
import { CANVAS_ROW, CANVAS_TH, CANVAS_THEAD_ROW } from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { Surface } from '@/components/shared/Surface'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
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
  onOpenSceneReader: (sceneId: string) => void
  onOpenNotesTab: (sceneId: string) => void
  onNavigateDepartment: (path: string, sceneId: string) => void
  onUpdateSceneStatus: (scene: ScriptSceneRecord, nextStatus: SceneStatus) => Promise<boolean>
  onGoToUpload: () => void
  onOpenAddScene: () => void
}

export function ScenesBreakdownTab({
  scenes,
  permissions,
  onOpenSceneReader,
  onOpenNotesTab,
  onNavigateDepartment,
  onGoToUpload,
  onOpenAddScene,
}: ScenesBreakdownTabProps) {
  const [search, setSearch] = useState('')
  const [intExtFilter, setIntExtFilter] = useState('')
  const [timeFilter, setTimeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [characterFilter, setCharacterFilter] = useState('')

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
  }

  const filteredScenes = useMemo(() => {
    const q = search.trim().toLowerCase()
    return scenes.filter(scene => {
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
  }, [characterFilter, intExtFilter, scenes, search, statusFilter, timeFilter])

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
      </Surface>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--app-muted)]" />
            <input
              type="text"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search scene, slugline, cast..."
              className={cn(FORM_INPUT_CLASS, 'pl-8')}
            />
          </div>
          <AppSelect
            value={intExtFilter}
            onChange={setIntExtFilter}
            options={intExtOptions}
            searchable={false}
            ariaLabel="Filter by interior or exterior"
          />
          <AppSelect
            value={timeFilter}
            onChange={setTimeFilter}
            options={timeOptions}
            searchable={false}
            ariaLabel="Filter by time of day"
          />
          <AppSelect
            value={statusFilter}
            onChange={setStatusFilter}
            options={statusOptions}
            searchable={false}
            ariaLabel="Filter by status"
          />
          <AppSelect
            value={characterFilter}
            onChange={setCharacterFilter}
            options={characterOptions}
            ariaLabel="Filter by character"
          />
        </div>

        <div className="flex shrink-0 items-center gap-2">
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

      {filteredScenes.length === 0 ? (
        <Surface variant="raised" padding="lg" className="text-center">
          <div className="space-y-3 py-8">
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
        </Surface>
      ) : (
        <>
          {/* Desktop Breakdown Table */}
          <div className="hidden overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className={CANVAS_THEAD_ROW}>
                    <th className={CANVAS_TH}>Scene</th>
                    <th className={CANVAS_TH}>Slugline &amp; Synopsis</th>
                    <th className={CANVAS_TH}>Cast</th>
                    <th className={CANVAS_TH}>Pages</th>
                    <th className={CANVAS_TH}>Status</th>
                    <th className={CANVAS_TH}>Synced Departments</th>
                    <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredScenes.map(scene => {
                    const statusMeta = SCENE_STATUS_META[scene.status]
                    const chips = buildDeptChips(scene)
                    return (
                      <tr key={scene.id} className={CANVAS_ROW}>
                        <td className="px-3 py-3 align-top font-semibold text-[13px] text-[color:var(--app-text)] whitespace-nowrap">
                          {formatSceneShortCode(scene.sceneNumber)}
                        </td>
                        <td className="px-3 py-3 align-top max-w-xs">
                          <button
                            type="button"
                            onClick={() => onOpenSceneReader(scene.id)}
                            className="text-left text-[13px] font-semibold text-[color:var(--app-text)] hover:text-[color:var(--app-accent)]"
                          >
                            {scene.slugline}
                          </button>
                          {scene.synopsis ? (
                            <p className="mt-0.5 line-clamp-1 text-[12px] text-[color:var(--app-muted)]">
                              {scene.synopsis}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-3 align-top text-[12px] text-[color:var(--app-text-secondary)]">
                          {scene.characters.length > 0 ? (
                            <span>
                              {scene.characters.slice(0, 3).join(', ')}
                              {scene.characters.length > 3 ? ` +${scene.characters.length - 3}` : ''}
                            </span>
                          ) : (
                            <span className="text-[color:var(--app-muted)]">None</span>
                          )}
                        </td>
                        <td className="px-3 py-3 align-top text-[12.5px] font-medium text-[color:var(--app-text)] whitespace-nowrap">
                          {formatPageEighths(scene.pageEighths)}
                        </td>
                        <td className="px-3 py-3 align-top">
                          <StatusBadge variant={statusMeta.badgeVariant} label={statusMeta.label} />
                        </td>
                        <td className="px-3 py-3 align-top">
                          {chips.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {chips.map(chip => (
                                <button
                                  key={chip.path}
                                  type="button"
                                  onClick={() => onNavigateDepartment(chip.path, scene.id)}
                                  className="rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)] hover:border-[color:var(--app-accent)] hover:text-[color:var(--app-accent)]"
                                >
                                  {chip.label}
                                </button>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11.5px] text-[color:var(--app-muted)]">No links yet</span>
                          )}
                        </td>
                        <td className="px-3 py-3 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenSceneReader(scene.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)]"
                            >
                              <BookOpen className="h-3 w-3" aria-hidden="true" />
                              <span>Read</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenNotesTab(scene.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-[color:var(--app-border)] px-2 text-[11.5px] font-medium text-[color:var(--app-text)] hover:bg-[color:var(--app-surface-muted)]"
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
          </div>

          {/* Mobile Cards */}
          <div className="space-y-3 md:hidden">
            {filteredScenes.map(scene => {
              const statusMeta = SCENE_STATUS_META[scene.status]
              const chips = buildDeptChips(scene)
              return (
                <Surface key={scene.id} variant="raised" padding="sm" className="space-y-2.5">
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
                          className="rounded-md bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]"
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
                      className={cn(FORM_BTN_SECONDARY, 'h-8 flex-1 text-[12px]')}
                    >
                      Read Scene
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenNotesTab(scene.id)}
                      className={cn(FORM_BTN_SECONDARY, 'h-8 flex-1 text-[12px]')}
                    >
                      Shot List
                    </button>
                  </div>
                </Surface>
              )
            })}
          </div>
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
