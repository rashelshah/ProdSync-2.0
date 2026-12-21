import { AppTooltip } from '@/components/shared/AppTooltip'
import {
  formatSceneShortCode,
  type SceneStatus,
  type ScreenplayPermissions,
  type ScriptSceneRecord,
} from '@/modules/screenplay/types'
import { cn } from '@/utils'

const TONES = {
  wrapped: 'bg-amber-500/12 text-amber-700 dark:text-amber-300',
  new: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
  revised: 'bg-sky-500/12 text-sky-700 dark:text-sky-300',
}
const ACTION_CLASS =
  'cursor-pointer rounded-sm underline decoration-dotted underline-offset-2 opacity-80 transition-opacity duration-150 ease-out hover:opacity-100'

export function SceneRevisionBadge({
  scene,
  permissions,
  onUpdateSceneStatus,
  onDismiss,
}: {
  scene: ScriptSceneRecord
  permissions: ScreenplayPermissions
  onUpdateSceneStatus: (scene: ScriptSceneRecord, nextStatus: SceneStatus) => Promise<boolean>
  onDismiss?: (sceneId: string) => Promise<void> | void
}) {
  const kind = scene.revisedAfterWrap
    ? 'wrapped'
    : scene.revisionState === 'new' || scene.revisionState === 'revised'
      ? scene.revisionState
      : null
  if (!kind) return null

  const label = kind === 'wrapped' ? 'Script changed after wrap' : kind === 'new' ? 'New' : 'Revised'
  const code = formatSceneShortCode(scene.sceneNumber)
  const source = scene.lastRevisedDraft ? ` in ${scene.lastRevisedDraft}` : ''

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-1.5 rounded px-1.5 py-0.5 text-[10.5px] font-medium', TONES[kind])}>
      <AppTooltip
        content={
          kind === 'wrapped'
            ? `${code} was already wrapped when its script changed${source}. Check whether it needs a reshoot.`
            : `${code} was ${kind === 'new' ? 'added' : 'revised'}${source}.`
        }
      >
        <span>{label}</span>
      </AppTooltip>
      {kind === 'wrapped' && permissions.canUpdateWorkingScene ? (
        <button type="button" onClick={() => void onUpdateSceneStatus(scene, 'reshoot')} className={ACTION_CLASS} aria-label={`Flag ${code} for reshoot`}>
          Flag for Reshoot
        </button>
      ) : null}
      {onDismiss && (permissions.canUpdateWorkingScene || permissions.canManageScripts) ? (
        <button type="button" onClick={() => void onDismiss(scene.id)} className={ACTION_CLASS} aria-label={`Dismiss "${label}" on ${code}`}>
          Dismiss
        </button>
      ) : null}
    </span>
  )
}
