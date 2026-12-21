import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  BookOpen,
  Clapperboard,
  FileText,
  ListChecks,
  Lock,
  NotebookPen,
  Sparkles,
  Upload,
} from 'lucide-react'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { ModuleTabs, type ModuleTabItem } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY } from '@/components/shared/formClasses'
import { ErrorState } from '@/components/system/SystemStates'
import { useTheme } from '@/components/theme/ThemeProvider'
import { tabContentVariants } from '@/lib/motion'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { AiBudgetProposalsTab } from '@/modules/screenplay/components/AiBudgetProposalsTab'
import { DirectorNotesTab } from '@/modules/screenplay/components/DirectorNotesTab'
import { ManualSceneModal } from '@/modules/screenplay/components/ManualSceneModal'
import { SceneDetailDrawer } from '@/modules/screenplay/components/SceneDetailDrawer'
import { ScenesBreakdownTab } from '@/modules/screenplay/components/ScenesBreakdownTab'
import { ScriptRevisionsTab } from '@/modules/screenplay/components/ScriptRevisionsTab'
import { WatermarkedScriptReaderModal } from '@/modules/screenplay/components/WatermarkedScriptReaderModal'
import { WorkingTimelineTab } from '@/modules/screenplay/components/WorkingTimelineTab'
import { useScreenplayData } from '@/modules/screenplay/hooks/useScreenplayData'
import { screenplayService } from '@/services/screenplay.service'
import {
  countLabel,
  REVISION_COLOR_META,
  type ScreenplayTabId,
  type ScriptSceneRecord,
} from '@/modules/screenplay/types'
import { cn } from '@/utils'

const VALID_TABS = new Set<ScreenplayTabId>(['timeline', 'scenes', 'scripts', 'notes', 'budget'])

function ScreenplaySkeleton() {
  return (
    <div className="page-shell space-y-7 animate-pulse">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <div className="h-3 w-36 rounded bg-[color:var(--app-surface-muted)]" />
          <div className="h-7 w-64 rounded bg-[color:var(--app-surface-muted)]" />
          <div className="h-4 w-80 max-w-full rounded bg-[color:var(--app-surface-muted)]" />
        </div>
        <div className="h-9 w-40 rounded-lg bg-[color:var(--app-surface-muted)]" />
      </div>
      <div className="flex gap-6 border-b border-[color:var(--app-border)] pb-3">
        {[0, 1, 2, 3].map(idx => (
          <div key={idx} className="h-4 w-32 rounded bg-[color:var(--app-surface-muted)]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {[0, 1, 2].map(idx => (
          <div key={idx} className="space-y-2.5 py-2">
            <div className="h-3 w-24 rounded bg-[color:var(--app-surface-muted)]" />
            <div className="h-5 w-48 rounded bg-[color:var(--app-surface-muted)]" />
            <div className="h-4 w-full rounded bg-[color:var(--app-surface-muted)]" />
          </div>
        ))}
      </div>
      <TaperedDivider />
      <div className="divide-y divide-[color:var(--app-hairline)]">
        {[0, 1, 2, 3, 4].map(idx => (
          <div key={idx} className="flex items-center justify-between py-4">
            <div className="h-4 w-72 rounded bg-[color:var(--app-surface-muted)]" />
            <div className="h-6 w-24 rounded bg-[color:var(--app-surface-muted)]" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function ScreenplayView() {
  const { projectId: routeProjectId } = useParams<{ projectId?: string }>()
  const navigate = useNavigate()
  const { reducedMotion } = useTheme()
  const [searchParams, setSearchParams] = useSearchParams()

  const rawTab = searchParams.get('tab') as ScreenplayTabId | null
  const urlSceneId = searchParams.get('scene')

  const {
    projectId,
    activeProject,
    scenes,
    activeScript,
    scripts,
    permissions,
    isLoadingScenes,
    scenesError,
    refetchScenes,
    invalidateScreenplay,
    updateSceneStatusOptimistic,
    dismissSceneRevisionOptimistic,
  } = useScreenplayData(routeProjectId ?? null)
  const canSeeBudget = Boolean(permissions.canManageBudgetProposals)
  const activeTab: ScreenplayTabId =
    rawTab && VALID_TABS.has(rawTab) && (rawTab !== 'budget' || canSeeBudget) ? rawTab : 'timeline'

  const [readerScriptId, setReaderScriptId] = useState<string | null>(null)
  const [manualSceneOpen, setManualSceneOpen] = useState(false)
  const [editingScene, setEditingScene] = useState<ScriptSceneRecord | null>(null)
  const [editingSceneBody, setEditingSceneBody] = useState<string | null>(null)
  const [activeAiJobId, setActiveAiJobId] = useState<string | null>(null)
  const [retryingSceneId, setRetryingSceneId] = useState<string | null>(null)

  const setTab = useCallback(
    (nextTab: ScreenplayTabId, extra?: { scene?: string | null }) => {
      const next = new URLSearchParams(searchParams)
      next.set('tab', nextTab)
      if (extra && 'scene' in extra) {
        if (extra.scene) {
          next.set('scene', extra.scene)
        } else {
          next.delete('scene')
        }
      } else if (nextTab !== 'notes') {
        next.delete('scene')
      }
      setSearchParams(next)
    },
    [searchParams, setSearchParams],
  )

  const openSceneDrawer = useCallback(
    (sceneId: string) => {
      const next = new URLSearchParams(searchParams)
      if (!next.get('tab')) next.set('tab', activeTab)
      next.set('scene', sceneId)
      setSearchParams(next)
    },
    [activeTab, searchParams, setSearchParams],
  )

  const closeSceneDrawer = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('scene')
    setSearchParams(next)
  }, [searchParams, setSearchParams])

  const openNotesForScene = useCallback(
    (sceneId: string) => {
      setTab('notes', { scene: sceneId })
    },
    [setTab],
  )

  const navigateToDepartment = useCallback(
    (deptPath: string, sceneId: string) => {
      const qs = new URLSearchParams({
        scene: sceneId,
        from: 'screenplay',
        ...(projectId ? { projectId } : {}),
      })
      navigate(`${deptPath}?${qs.toString()}`)
    },
    [navigate, projectId],
  )

  const handleRetrySceneAiBudget = useCallback(
    async (sceneId: string) => {
      if (!projectId || retryingSceneId) return
      setRetryingSceneId(sceneId)
      try {
        const res = await screenplayService.retrySceneAiBudget(projectId, sceneId)
        setActiveAiJobId(res.job.jobId)
        showSuccess('Running AI budget extraction for this scene...')
        setTab('budget')
      } catch (error) {
        showError(resolveErrorMessage(error, 'Could not re-analyze this scene.'))
      } finally {
        setRetryingSceneId(null)
      }
    },
    [projectId, retryingSceneId, setTab],
  )

  useEffect(() => {
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && readerScriptId) {
        setReaderScriptId(null)
      }
    }
    window.addEventListener('keydown', handleEsc)
    return () => window.removeEventListener('keydown', handleEsc)
  }, [readerScriptId])

  if (!projectId) {
    return (
      <div className="page-shell py-12 text-center">
        <p className="text-[13.5px] text-[color:var(--app-muted)]">
          Select or create a project first to open Direction &amp; Screenplay.
        </p>
      </div>
    )
  }

  if (isLoadingScenes) {
    return <ScreenplaySkeleton />
  }

  if (scenesError) {
    return (
      <div className="page-shell">
        <ErrorState
          message={resolveErrorMessage(scenesError, 'Could not load Direction & Screenplay data.')}
          retry={() => void refetchScenes()}
        />
      </div>
    )
  }

  const activeSceneCount = scenes.filter(scene => scene.status !== 'omitted').length
  const tabs: readonly ModuleTabItem<ScreenplayTabId>[] = [
    {
      id: 'timeline',
      label: 'Working Timeline',
      icon: Clapperboard,
      tooltip: 'Track the live scene on set, wrap completed scenes, and queue what shoots next.',
    },
    {
      id: 'scenes',
      label: 'Scenes & Breakdown',
      icon: ListChecks,
      badge: activeSceneCount || undefined,
      tooltip: 'Browse extracted scenes, cast lists, page eighths, and linked department items.',
    },
    {
      id: 'scripts',
      label: 'Script & Revisions',
      icon: FileText,
      badge: scripts.length || undefined,
      tooltip: 'Upload screenplay drafts (.pdf, .fdx, .fountain, .docx) and open the watermarked reader.',
    },
    {
      id: 'notes',
      label: "Director's Notes & Shot List",
      icon: NotebookPen,
      tooltip: 'Plan camera shots, lens notes, and private direction notes per scene.',
    },
    // Budget figures are for the Executive Producer and Line Producer. The API refuses everyone else.
    ...(canSeeBudget
      ? [{
          id: 'budget' as const,
          label: 'AI Budget Proposals',
          icon: Sparkles,
          tooltip: 'Review AI-estimated resources from the script before approving them into the live budget.',
        }]
      : []),
  ]

  const activeColorMeta = activeScript ? REVISION_COLOR_META[activeScript.revisionColor] : null
  const isDrawerOpen = Boolean(
    urlSceneId && scenes.some(scene => scene.id === urlSceneId) && (activeTab === 'timeline' || activeTab === 'scenes' || activeTab === 'budget'),
  )

  return (
    <div className="page-shell space-y-7">
      <PageHeader
        eyebrow={activeProject ? `${activeProject.name} · Direction & Screenplay` : 'Direction & Screenplay'}
        title="Direction & Screenplay"
        subtitle="Encrypted script revisions, canonical synced scenes, live working timeline, and director shot lists."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            {activeScript && activeColorMeta ? (
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-semibold ring-1 ring-inset',
                  activeColorMeta.badgeClass,
                )}
              >
                <span className={cn('h-2 w-2 rounded-full', activeColorMeta.dotClass)} />
                <span>
                  {activeScript.draftLabel} · {activeColorMeta.label} · {countLabel(activeSceneCount, 'scene', 'scenes')}
                </span>
                {activeScript.isLocked ? <Lock className="h-3 w-3" aria-hidden="true" /> : null}
              </span>
            ) : null}

            {permissions.canManageScripts ? (
              <AppTooltip content="Jump to Script & Revisions to upload or manage screenplay drafts.">
                <button
                  type="button"
                  onClick={() => setTab('scripts')}
                  className={cn(
                    FORM_BTN_PRIMARY,
                    'cursor-pointer transition-all duration-150 ease-out',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  <span>Upload New Draft</span>
                </button>
              </AppTooltip>
            ) : (
              <AppTooltip content="Open the active draft in the watermarked reader.">
                <button
                  type="button"
                  disabled={!activeScript}
                  onClick={() => activeScript && setReaderScriptId(activeScript.id)}
                  className={cn(
                    FORM_BTN_PRIMARY,
                    'cursor-pointer transition-all duration-150 ease-out disabled:cursor-not-allowed',
                    !reducedMotion && 'active:scale-[0.98]',
                  )}
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Read Active Script</span>
                </button>
              </AppTooltip>
            )}
          </div>
        }
      />

      <ModuleTabs
        tabs={tabs}
        activeTab={activeTab}
        onChange={nextTab => setTab(nextTab)}
        idPrefix="screenplay-tabs"
      />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={activeTab}
          variants={reducedMotion ? undefined : tabContentVariants}
          initial={reducedMotion ? false : 'hidden'}
          animate="visible"
          exit={reducedMotion ? undefined : { opacity: 0, transition: { duration: 0.1 } }}
          role="tabpanel"
          id={`screenplay-tabs-panel-${activeTab}`}
          aria-labelledby={`screenplay-tabs-${activeTab}`}
        >
          {activeTab === 'timeline' ? (
            <WorkingTimelineTab
              projectId={projectId}
              scenes={scenes}
              permissions={permissions}
              onUpdateSceneStatus={updateSceneStatusOptimistic}
              onDismissSceneRevision={dismissSceneRevisionOptimistic}
              onOpenSceneReader={openSceneDrawer}
              onOpenNotesTab={openNotesForScene}
              onNavigateDepartment={navigateToDepartment}
              onGoToUpload={() => setTab('scripts')}
              onOpenAddScene={() => {
                setEditingScene(null)
                setEditingSceneBody(null)
                setManualSceneOpen(true)
              }}
            />
          ) : null}

          {activeTab === 'scenes' ? (
            <ScenesBreakdownTab
              scenes={scenes}
              permissions={permissions}
              retryingSceneId={retryingSceneId}
              onRetrySceneAiBudget={permissions.canTriggerAiBudget ? (id => void handleRetrySceneAiBudget(id)) : undefined}
              onOpenSceneReader={openSceneDrawer}
              onOpenNotesTab={openNotesForScene}
              onNavigateDepartment={navigateToDepartment}
              onUpdateSceneStatus={updateSceneStatusOptimistic}
              onDismissSceneRevision={dismissSceneRevisionOptimistic}
              onGoToUpload={() => setTab('scripts')}
              onOpenAddScene={() => {
                setEditingScene(null)
                setEditingSceneBody(null)
                setManualSceneOpen(true)
              }}
            />
          ) : null}

          {activeTab === 'scripts' ? (
            <ScriptRevisionsTab
              projectId={projectId}
              scripts={scripts}
              existingScenesCount={scenes.length}
              permissions={permissions}
              onOpenScriptReader={scriptId => setReaderScriptId(scriptId)}
              onRefresh={invalidateScreenplay}
            />
          ) : null}

          {activeTab === 'notes' ? (
            <DirectorNotesTab
              projectId={projectId}
              scenes={scenes}
              selectedSceneId={urlSceneId}
              permissions={permissions}
              onSelectScene={sceneId => setTab('notes', { scene: sceneId })}
              onRefreshScenes={invalidateScreenplay}
              onOpenSceneReader={openSceneDrawer}
              onNavigateDepartment={navigateToDepartment}
            />
          ) : null}

          {activeTab === 'budget' ? (
            <AiBudgetProposalsTab
              projectId={projectId}
              permissions={permissions}
              activeJobId={activeAiJobId}
              onActiveJobChange={setActiveAiJobId}
              onOpenSceneReader={openSceneDrawer}
            />
          ) : null}
        </motion.div>
      </AnimatePresence>

      <SceneDetailDrawer
        open={isDrawerOpen}
        projectId={projectId}
        sceneId={isDrawerOpen ? urlSceneId : null}
        scenes={scenes}
        canManageScripts={permissions.canManageScripts}
        onClose={closeSceneDrawer}
        onSelectScene={openSceneDrawer}
        onOpenNotesTab={openNotesForScene}
        onEditScene={(scene, body) => {
          setEditingScene(scene)
          setEditingSceneBody(body)
          setManualSceneOpen(true)
        }}
        onNavigateDepartment={navigateToDepartment}
      />

      <WatermarkedScriptReaderModal
        open={Boolean(readerScriptId)}
        projectId={projectId}
        scriptId={readerScriptId}
        onClose={() => setReaderScriptId(null)}
      />

      <ManualSceneModal
        open={manualSceneOpen}
        projectId={projectId}
        sceneToEdit={editingScene}
        initialBody={editingSceneBody}
        onClose={() => {
          setManualSceneOpen(false)
          setEditingScene(null)
          setEditingSceneBody(null)
        }}
        onSaved={() => void invalidateScreenplay()}
      />
    </div>
  )
}
