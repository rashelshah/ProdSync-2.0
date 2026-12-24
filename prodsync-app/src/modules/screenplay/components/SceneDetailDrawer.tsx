import { canAccessDepartmentPath } from '@/features/auth/access-rules'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Edit3,
  ExternalLink,
  Loader2,
  NotebookPen,
} from 'lucide-react'
import { AppDrawer } from '@/components/shared/AppModal'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { useAuthStore } from '@/features/auth/auth.store'
import { resolveErrorMessage } from '@/lib/toast'
import {
  SCENE_STATUS_META,
  formatPageEighths,
  formatSceneShortCode,
  type ScriptSceneRecord,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'

interface SceneDetailDrawerProps {
  open: boolean
  projectId: string | null
  sceneId: string | null
  scenes: ScriptSceneRecord[]
  canManageScripts: boolean
  onClose: () => void
  onSelectScene: (sceneId: string) => void
  onOpenNotesTab: (sceneId: string) => void
  onEditScene: (scene: ScriptSceneRecord, body: string) => void
  onNavigateDepartment: (path: string, sceneId: string) => void
}

export function SceneDetailDrawer({
  open,
  projectId,
  sceneId,
  scenes,
  canManageScripts,
  onClose,
  onSelectScene,
  onOpenNotesTab,
  onEditScene,
  onNavigateDepartment,
}: SceneDetailDrawerProps) {
  const projectUser = useProjectUser()
  const user = useAuthStore(state => state.user)

  const detailQuery = useQuery({
    queryKey: ['screenplay-scene-detail', projectId ?? 'none', sceneId ?? 'none'],
    queryFn: () => screenplayService.readScene(projectId!, sceneId!),
    enabled: Boolean(open && projectId && sceneId),
    staleTime: 30_000,
  })

  const currentIndex = scenes.findIndex(item => item.id === sceneId)
  const prevScene = currentIndex > 0 ? scenes[currentIndex - 1] : null
  const nextScene = currentIndex >= 0 && currentIndex < scenes.length - 1 ? scenes[currentIndex + 1] : null

  useEffect(() => {
    if (!open) return undefined
    const handleKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (event.key === 'ArrowLeft' && prevScene) {
        event.preventDefault()
        onSelectScene(prevScene.id)
      } else if (event.key === 'ArrowRight' && nextScene) {
        event.preventDefault()
        onSelectScene(nextScene.id)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [nextScene, onSelectScene, open, prevScene])

  const detail = detailQuery.data?.scene ?? scenes.find(item => item.id === sceneId) ?? null
  const watermarkLine = `${user?.name ?? 'ProdSync Crew'}${user?.email ? ` · ${user.email}` : ''} · ${new Date().toLocaleDateString()}`

  const linkedSections = detailQuery.data?.scene
    ? [
        { key: 'wardrobe', label: 'Wardrobe', path: '/wardrobe', items: detailQuery.data.scene.linkedItems.wardrobe },
        { key: 'locations', label: 'Locations', path: '/locations', items: detailQuery.data.scene.linkedItems.locations },
        { key: 'transport', label: 'Transport', path: '/transport', items: detailQuery.data.scene.linkedItems.transport },
        { key: 'actors', label: 'Cast & Call Sheets', path: '/actors', items: detailQuery.data.scene.linkedItems.actors },
        { key: 'art', label: 'Art & Sets', path: '/expenses', items: detailQuery.data.scene.linkedItems.art },
        { key: 'camera', label: 'Camera & Grip', path: '/camera', items: detailQuery.data.scene.linkedItems.camera },
        {
          key: 'budget',
          label: 'Budget Items',
          path: '/budget',
          items: detailQuery.data.scene.linkedItems.budget.map(item => ({
            id: item.id,
            label: item.label,
            subtitle: item.subtitle,
            status: null as string | null,
          })),
        },
      ].filter(section => canAccessDepartmentPath(projectUser, section.path))
    : []

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      kicker={detail ? `${formatSceneShortCode(detail.sceneNumber)} · ${detail.intExt}` : 'Scene Detail'}
      title={detail?.slugline ?? 'Scene Breakdown'}
      subtitle={
        detail
          ? [
              formatPageEighths(detail.pageEighths),
              detail.timeOfDay,
              detail.shootDay,
            ]
              .filter(Boolean)
              .join(' · ')
          : undefined
      }
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => prevScene && onSelectScene(prevScene.id)}
              disabled={!prevScene}
              className={FORM_BTN_SECONDARY}
              title="Previous scene (Left Arrow)"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onClick={() => nextScene && onSelectScene(nextScene.id)}
              disabled={!nextScene}
              className={FORM_BTN_SECONDARY}
              title="Next scene (Right Arrow)"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            {detail && canManageScripts && detailQuery.data?.scene ? (
              <button
                type="button"
                onClick={() => onEditScene(detail, detailQuery.data.scene.body)}
                className={FORM_BTN_SECONDARY}
              >
                <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
            ) : null}
            {detail ? (
              <button
                type="button"
                onClick={() => onOpenNotesTab(detail.id)}
                className={FORM_BTN_SECONDARY}
              >
                <NotebookPen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Shot List &amp; Notes</span>
              </button>
            ) : null}
          </div>
        </div>
      }
    >
      {detail ? (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatusBadge
              variant={SCENE_STATUS_META[detail.status].badgeVariant}
              label={SCENE_STATUS_META[detail.status].label}
            />
            <span className="text-[11.5px] text-[color:var(--app-muted)]">
              Use Left / Right keys to browse scenes · Esc to close
            </span>
          </div>

          {detail.characters.length > 0 ? (
            <div>
              <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                Cast in Scene ({detail.characters.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {detail.characters.map(name => (
                  <span
                    key={name}
                    className="rounded-full border border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] px-2.5 py-0.5 text-[11.5px] font-medium text-[color:var(--app-text)]"
                  >
                    {name}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          <div className="relative overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] p-4 select-none">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 grid grid-cols-1 gap-8 overflow-hidden p-4 opacity-[0.06] dark:opacity-[0.08]"
            >
              {Array.from({ length: 4 }, (_, idx) => (
                <div
                  key={idx}
                  className="-rotate-12 text-center text-[10px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-text)]"
                >
                  {watermarkLine}
                </div>
              ))}
            </div>

            <div className="relative z-10 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Scene Script Content</span>
                </span>
                <span>{formatPageEighths(detail.pageEighths)}</span>
              </div>

              {detailQuery.isLoading ? (
                <div className="flex items-center gap-2 py-8 text-[12.5px] text-[color:var(--app-muted)]">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Decrypting scene pages...</span>
                </div>
              ) : detailQuery.isError ? (
                <p className="py-4 text-[12.5px] text-red-600 dark:text-red-400">
                  {resolveErrorMessage(detailQuery.error, 'Could not load scene body.')}
                </p>
              ) : (
                <pre className="whitespace-pre-wrap font-mono text-[12.5px] leading-6 text-[color:var(--app-text)]">
                  {detailQuery.data?.scene.body || detail.synopsis || 'No scene pages logged yet.'}
                </pre>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              Synced Department Records
            </p>
            {detailQuery.isLoading ? (
              <div className="h-20 animate-pulse rounded-xl bg-[color:var(--app-surface-muted)]" />
            ) : (
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {linkedSections.map(section => (
                  <div
                    key={section.key}
                    className="rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-[color:var(--app-text)]">
                        {section.label} ({section.items.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => onNavigateDepartment(section.path, detail.id)}
                        className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--app-accent)] hover:underline"
                      >
                        <span>Open</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                    {section.items.length > 0 ? (
                      <ul className="mt-2 space-y-1">
                        {section.items.slice(0, 3).map(item => (
                          <li
                            key={item.id}
                            className="truncate text-[12px] text-[color:var(--app-text-secondary)]"
                          >
                            {item.label}
                            {item.subtitle ? ` · ${item.subtitle}` : ''}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-1.5 text-[11.5px] text-[color:var(--app-muted)]">
                        No linked items yet.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </AppDrawer>
  )
}
