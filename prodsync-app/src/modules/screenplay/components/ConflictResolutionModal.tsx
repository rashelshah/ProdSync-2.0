import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronRight, GitMerge, Loader2, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react'
import { AppModal } from '@/components/shared/AppModal'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_DANGER, FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  countLabel,
  formatPageEighths,
  formatSceneShortCode,
  normalizeSceneNumberKey,
  REVISION_COLOR_META,
  SCENE_STATUS_META,
  type SceneLinkedCounts,
  type SceneStatus,
  type UploadPreviewResponse,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn } from '@/utils'

interface ConflictResolutionModalProps {
  open: boolean
  projectId: string
  preview: UploadPreviewResponse
  onClose: () => void
  onCommitted: () => Promise<void>
}

type ConflictAction = 'merge' | 'add_separate' | 'discard_incoming'
type NewAction = 'add' | 'skip'
type MissingAction = 'mark_omitted' | 'keep_active'
interface SceneDecision<Action> {
  action: Action
  sceneNumber: string
  slugline: string
}

const LINK_LABELS: Array<[Exclude<keyof SceneLinkedCounts, 'notes'>, string, string]> = [
  ['locations', 'Location', 'Locations'],
  ['wardrobe', 'Wardrobe Item', 'Wardrobe Items'],
  ['transport', 'Trip', 'Trips'],
  ['actors', 'Cast Item', 'Cast Items'],
  ['art', 'Art Item', 'Art Items'],
  ['camera', 'Camera Item', 'Camera Items'],
  ['budget', 'Budget Item', 'Budget Items'],
]

const SECTION_TITLE = 'text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]'
const META_TEXT = 'text-[11.5px] text-[color:var(--app-muted)]'

function Chip({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'warning' | 'accent' }) {
  return (
    <span
      className={cn(
        'rounded px-1.5 py-0.5 text-[10.5px] font-medium',
        tone === 'warning' && 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
        tone === 'accent' && 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]',
        tone === 'neutral' && 'bg-[color:var(--app-surface-muted)] text-[color:var(--app-text-secondary)]',
      )}
    >
      {children}
    </span>
  )
}

function ProgressChips({
  status,
  isWrapped,
  shotCount,
  linkedCounts,
}: {
  status: SceneStatus
  isWrapped: boolean
  shotCount: number
  linkedCounts: SceneLinkedCounts
}) {
  return (
    <>
      {isWrapped ? <Chip tone="warning">Already Wrapped</Chip> : null}
      {status !== 'wrapped' ? <Chip>{SCENE_STATUS_META[status].label}</Chip> : null}
      {shotCount > 0 ? <Chip>{countLabel(shotCount, 'Shot', 'Shots')}</Chip> : null}
      {LINK_LABELS.filter(([key]) => linkedCounts[key] > 0).map(([key, one, many]) => (
        <Chip key={key}>{countLabel(linkedCounts[key], one, many)} Linked</Chip>
      ))}
    </>
  )
}

function SceneSummary({ scene }: {
  scene: { sceneNumber: string; slugline: string; pageEighths: number; characters: string[]; synopsis: string | null }
}) {
  return (
    <>
      <p className="break-words text-[13px] font-semibold text-[color:var(--app-text)]">
        {formatSceneShortCode(scene.sceneNumber)} · {scene.slugline}
      </p>
      <p className={META_TEXT}>
        {formatPageEighths(scene.pageEighths)}
        {scene.characters.length > 0 ? ` · ${scene.characters.slice(0, 4).join(', ')}` : ''}
        {scene.characters.length > 4 ? ` +${scene.characters.length - 4}` : ''}
      </p>
      {scene.synopsis ? (
        <p className="line-clamp-2 text-[12px] text-[color:var(--app-text-secondary)]">{scene.synopsis}</p>
      ) : null}
    </>
  )
}

function ChoiceGroup<Value extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: Value
  options: Array<{ value: Value; label: string; tooltip: string; icon?: LucideIcon; danger?: boolean }>
  disabled: boolean
  onChange: (value: Value) => void
}) {
  const { reducedMotion } = useTheme()
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      {options.map(({ value: option, label: text, tooltip, icon: Icon, danger }) => (
        <AppTooltip key={option} content={tooltip}>
          <button
            type="button"
            aria-pressed={value === option}
            disabled={disabled}
            onClick={() => onChange(option)}
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-[11.5px] font-medium transition-colors duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-55',
              !reducedMotion && 'active:scale-[0.98]',
              value !== option &&
                'border-[color:var(--app-border)] text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-hover)] hover:text-[color:var(--app-text)]',
              value === option &&
                (danger
                  ? 'border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400'
                  : 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'),
            )}
          >
            {Icon ? <Icon className="h-3 w-3" aria-hidden="true" /> : null}
            <span>{text}</span>
          </button>
        </AppTooltip>
      ))}
    </div>
  )
}

function SceneEditFields({
  sceneNumber,
  slugline,
  error,
  disabled,
  onChange,
}: {
  sceneNumber: string
  slugline: string
  error?: string
  disabled: boolean
  onChange: (patch: { sceneNumber?: string; slugline?: string }) => void
}) {
  const inputClass = cn(FORM_INPUT_CLASS, 'mt-1 h-8 text-[12px]')
  return (
    <div className="space-y-1 pt-1">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <label className="text-[11px] font-medium text-[color:var(--app-text-secondary)]">
          Scene Number
          <input
            type="text"
            value={sceneNumber}
            maxLength={24}
            disabled={disabled}
            aria-invalid={Boolean(error)}
            onChange={event => onChange({ sceneNumber: event.target.value })}
            className={cn(inputClass, error && 'border-red-500')}
          />
        </label>
        <label className="text-[11px] font-medium text-[color:var(--app-text-secondary)] sm:col-span-2">
          Slugline
          <input
            type="text"
            value={slugline}
            maxLength={240}
            disabled={disabled}
            onChange={event => onChange({ slugline: event.target.value })}
            className={inputClass}
          />
        </label>
      </div>
      {error ? <p className="text-[11.5px] font-medium text-red-600 dark:text-red-400">{error}</p> : null}
    </div>
  )
}

/** Mount with key={stagingId}: every upload starts with fresh decisions. */
export function ConflictResolutionModal({ open, projectId, preview, onClose, onCommitted }: ConflictResolutionModalProps) {
  const { reducedMotion } = useTheme()
  const [busy, setBusy] = useState<'commit' | 'cancel' | null>(null)
  const [confirmingCancel, setConfirmingCancel] = useState(false)
  const [showUnchanged, setShowUnchanged] = useState(false)
  const [editingNew, setEditingNew] = useState<ReadonlySet<string>>(new Set())
  const keepReviewingRef = useRef<HTMLButtonElement | null>(null)

  const defaultConflicts = () =>
    Object.fromEntries(
      preview.conflicts.map(item => [
        item.conflictKey,
        {
          action: item.existing ? 'merge' : 'add_separate',
          sceneNumber: item.suggestedRenameNumber,
          slugline: item.incoming.slugline,
        } satisfies SceneDecision<ConflictAction>,
      ]),
    ) as Record<string, SceneDecision<ConflictAction>>
  const defaultMissing = () =>
    Object.fromEntries(preview.missingScenes.map(item => [item.id, 'mark_omitted'])) as Record<string, MissingAction>

  const [conflicts, setConflicts] = useState(defaultConflicts)
  const [missing, setMissing] = useState(defaultMissing)
  const [newScenes, setNewScenes] = useState(
    () =>
      Object.fromEntries(
        preview.newScenes.map(item => [item.tempKey, { action: 'add', sceneNumber: item.sceneNumber, slugline: item.slugline }]),
      ) as Record<string, SceneDecision<NewAction>>,
  )

  useEffect(() => {
    if (confirmingCancel) keepReviewingRef.current?.focus()
  }, [confirmingCancel])

  // Same rule as the API: an added scene may not reuse a number that stays active after this merge.
  const errors = useMemo(() => {
    const used = new Set(
      [
        ...preview.unchangedMatches.map(item => item.sceneNumber),
        ...preview.missingScenes.filter(item => missing[item.id] === 'keep_active').map(item => item.sceneNumber),
        ...preview.conflicts.flatMap(item => {
          if (!item.existing) return []
          if (conflicts[item.conflictKey].action === 'merge') return [item.incoming.sceneNumber]
          return item.existing.status === 'omitted' ? [] : [item.existing.sceneNumber]
        }),
      ].map(normalizeSceneNumberKey),
    )
    const found: Record<string, string> = {}
    const check = (key: string, decision: SceneDecision<string>) => {
      const number = normalizeSceneNumberKey(decision.sceneNumber)
      if (!number) found[key] = 'Enter a scene number.'
      else if (used.has(number)) found[key] = `Scene number ${decision.sceneNumber.trim()} is already in use. Try another suffix.`
      else if (decision.slugline.trim().length < 2) found[key] = 'Enter a slugline.'
      used.add(number)
    }
    for (const [key, decision] of Object.entries(conflicts)) if (decision.action === 'add_separate') check(key, decision)
    for (const [key, decision] of Object.entries(newScenes)) if (decision.action === 'add') check(key, decision)
    return found
  }, [conflicts, missing, newScenes, preview])
  const errorCount = Object.keys(errors).length

  const colorMeta = REVISION_COLOR_META[preview.fileMeta.revisionColor]
  const { conflictsCount, newCount, missingCount, unchangedCount } = preview.summary

  const updateConflict = (key: string, patch: Partial<SceneDecision<ConflictAction>>) =>
    setConflicts(current => ({ ...current, [key]: { ...current[key], ...patch } }))
  const updateNew = (key: string, patch: Partial<SceneDecision<NewAction>>) =>
    setNewScenes(current => ({ ...current, [key]: { ...current[key], ...patch } }))

  const handleCancelUpload = async () => {
    if (busy) return
    setBusy('cancel')
    try {
      if (preview.stagingId) await screenplayService.cancelStagingUpload(projectId, preview.stagingId)
      showSuccess('Upload cancelled. Nothing was changed.')
    } catch {
      // The server removes unfinished uploads by itself after 15 minutes.
    }
    setBusy(null)
    onClose()
  }

  const handleCommit = async () => {
    if (!preview.stagingId || busy || errorCount > 0) return
    setBusy('commit')
    const edited = (decision: SceneDecision<string>) => ({
      editedSceneNumber: decision.sceneNumber.trim(),
      editedSlugline: decision.slugline.trim(),
    })
    try {
      const { summary } = await screenplayService.commitUpload(projectId, {
        stagingId: preview.stagingId,
        importMode: 'merge',
        resolutions: {
          conflicts: Object.entries(conflicts).map(([conflictKey, decision]) => ({
            conflictKey,
            action: decision.action,
            ...(decision.action === 'add_separate' ? edited(decision) : {}),
          })),
          newScenes: Object.entries(newScenes).map(([tempKey, decision]) => ({
            tempKey,
            action: decision.action,
            ...(decision.action === 'add' ? edited(decision) : {}),
          })),
          missingScenes: Object.entries(missing).map(([sceneId, action]) => ({ sceneId, action })),
        },
      })
      await onCommitted()
      showSuccess(
        `${preview.fileMeta.draftLabel} synced: ${summary.updatedCount} merged, ${summary.addedCount} added, ${summary.omittedCount} omitted.`,
      )
      onClose()
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not apply this draft. Nothing was changed.'))
    } finally {
      setBusy(null)
    }
  }

  const buttonMotion = !reducedMotion && 'active:scale-[0.98]'
  const helperClass =
    'cursor-pointer rounded px-2 py-1 text-[11.5px] font-medium transition-colors duration-150 ease-out disabled:cursor-not-allowed disabled:opacity-55'

  return (
    <AppModal
      open={open}
      // Escape, the backdrop and the close button ask first: closing throws the review away.
      onClose={() => setConfirmingCancel(current => !current)}
      isSubmitting={busy !== null}
      kicker="Draft Upload Preview"
      title={`Review Changes for ${preview.fileMeta.draftLabel}`}
      subtitle={`${colorMeta.label} · ${countLabel(preview.fileMeta.totalScenes, 'scene', 'scenes')} · ${countLabel(preview.fileMeta.totalPages, 'page', 'pages')}`}
      maxWidthClassName="max-w-4xl"
      footer={
        confirmingCancel ? (
          <div role="alert" className="flex w-full flex-wrap items-center justify-between gap-3">
            <p className="text-[12.5px] font-medium text-[color:var(--app-text)]">
              Cancel this upload? Your choices are discarded and no scenes are changed.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                ref={keepReviewingRef}
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirmingCancel(false)}
                className={cn(FORM_BTN_SECONDARY, 'cursor-pointer', buttonMotion)}
              >
                Keep Reviewing
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleCancelUpload()}
                className={cn(FORM_BTN_DANGER, 'cursor-pointer', buttonMotion)}
              >
                {busy === 'cancel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                <span>Discard Upload</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex w-full flex-wrap items-center justify-between gap-3">
            {errorCount > 0 ? (
              <p role="status" className="text-[12px] font-medium text-red-600 dark:text-red-400">
                {countLabel(errorCount, 'scene needs', 'scenes need')} a fix before syncing.
              </p>
            ) : (
              <p className="text-[12px] text-[color:var(--app-muted)]">
                Merged scenes keep their shots, links, and progress.
              </p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleCancelUpload()}
                className={cn(FORM_BTN_SECONDARY, 'cursor-pointer', buttonMotion)}
              >
                {busy === 'cancel' ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
                <span>Cancel Upload</span>
              </button>
              <button
                type="button"
                disabled={busy !== null || errorCount > 0}
                onClick={() => void handleCommit()}
                className={cn(FORM_BTN_PRIMARY, 'cursor-pointer', buttonMotion)}
              >
                {busy === 'commit' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{busy === 'commit' ? 'Syncing Script...' : 'Apply & Sync Script'}</span>
              </button>
            </div>
          </div>
        )
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold tabular-nums">
            <span className="text-amber-700 dark:text-amber-400">{countLabel(conflictsCount, 'Conflict', 'Conflicts')}</span>
            <span aria-hidden="true" className="text-[color:var(--app-muted)]">·</span>
            <span className="text-emerald-700 dark:text-emerald-400">{newCount} New</span>
            <span aria-hidden="true" className="text-[color:var(--app-muted)]">·</span>
            <span className="text-[color:var(--app-text)]">{missingCount} Missing</span>
            <span aria-hidden="true" className="text-[color:var(--app-muted)]">·</span>
            <span className="font-medium text-[color:var(--app-muted)]">{unchangedCount} Unchanged</span>
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {conflictsCount > 0 ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConflicts(defaultConflicts())}
                className={cn(helperClass, 'text-[color:var(--app-accent)] hover:bg-[color:var(--app-accent-soft)]')}
              >
                Merge all conflicts
              </button>
            ) : null}
            {missingCount > 0 ? (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setMissing(defaultMissing())}
                className={cn(helperClass, 'text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-muted)]')}
              >
                Keep all missing as omitted
              </button>
            ) : null}
          </div>
        </div>

        {conflictsCount > 0 ? (
          <>
            <TaperedDivider />
            <section className="space-y-2">
              <h3 className={SECTION_TITLE}>Conflicts and Matching Scenes ({conflictsCount})</h3>
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {preview.conflicts.map(item => {
                  const { existing, incoming, conflictKey } = item
                  const decision = conflicts[conflictKey]
                  return (
                    <div key={conflictKey} className="space-y-3 py-4">
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="min-w-0 space-y-1.5 border-l-2 border-l-[color:var(--app-border-strong)] pl-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="mr-0.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                              Existing Scene
                            </span>
                            {existing ? <ProgressChips {...existing} /> : null}
                          </div>
                          {existing ? (
                            <SceneSummary scene={existing} />
                          ) : (
                            <p className="text-[12.5px] text-[color:var(--app-muted)]">
                              No older scene to merge with. This draft uses the number {incoming.sceneNumber} more than once.
                            </p>
                          )}
                        </div>
                        <div className="min-w-0 space-y-1.5 border-l-2 border-l-[color:var(--app-accent)] pl-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="mr-0.5 text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-accent)]">
                              Incoming Scene
                            </span>
                            {incoming.diffHighlights.map(text => (
                              <Chip key={text} tone="accent">{text}</Chip>
                            ))}
                          </div>
                          <SceneSummary scene={incoming} />
                        </div>
                      </div>

                      <ChoiceGroup<ConflictAction>
                        label={`Decision for ${formatSceneShortCode(incoming.sceneNumber)}`}
                        value={decision.action}
                        disabled={busy !== null}
                        onChange={action => updateConflict(conflictKey, { action })}
                        options={[
                          ...(existing
                            ? [{
                                value: 'merge' as const,
                                label: 'Merge with older',
                                icon: GitMerge,
                                tooltip: 'Updates the script text and keeps shots, links, and wrap status.',
                              }]
                            : []),
                          {
                            value: 'add_separate',
                            label: 'Add separately',
                            icon: Plus,
                            tooltip: existing
                              ? 'Leaves the older scene untouched and adds this one under its own number.'
                              : 'Adds this scene under its own number.',
                          },
                          {
                            value: 'discard_incoming',
                            label: existing ? 'Remove / Keep older' : 'Remove',
                            icon: Trash2,
                            danger: true,
                            tooltip: existing
                              ? 'Skips the incoming scene and leaves the older one as it is.'
                              : 'Skips this scene.',
                          },
                        ]}
                      />
                      {decision.action === 'add_separate' ? (
                        <SceneEditFields
                          {...decision}
                          error={errors[conflictKey]}
                          disabled={busy !== null}
                          onChange={patch => updateConflict(conflictKey, patch)}
                        />
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        ) : null}

        {newCount > 0 ? (
          <>
            <TaperedDivider />
            <section className="space-y-2">
              <h3 className={SECTION_TITLE}>New Scenes ({newCount})</h3>
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {preview.newScenes.map(item => {
                  const decision = newScenes[item.tempKey]
                  const code = formatSceneShortCode(decision.sceneNumber)
                  const error = errors[item.tempKey]
                  const editing = decision.action === 'add' && (editingNew.has(item.tempKey) || Boolean(error))
                  return (
                    <div key={item.tempKey} className="space-y-2 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className={cn('min-w-0 flex-1 space-y-0.5', decision.action === 'skip' && 'opacity-55')}>
                          <SceneSummary scene={{ ...item, ...decision }} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {decision.action === 'add' && !editing ? (
                            <button
                              type="button"
                              disabled={busy !== null}
                              onClick={() => setEditingNew(current => new Set(current).add(item.tempKey))}
                              className={cn(helperClass, 'inline-flex items-center gap-1 text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-muted)]')}
                              aria-label={`Edit ${code}`}
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                          ) : null}
                          <ChoiceGroup<NewAction>
                            label={`Decision for new scene ${code}`}
                            value={decision.action}
                            disabled={busy !== null}
                            onChange={action => updateNew(item.tempKey, { action })}
                            options={[
                              { value: 'add', label: 'Add', tooltip: 'Adds this scene as Drafted.' },
                              { value: 'skip', label: 'Skip', tooltip: 'Leaves this scene out.' },
                            ]}
                          />
                        </div>
                      </div>
                      {editing ? (
                        <SceneEditFields
                          {...decision}
                          error={error}
                          disabled={busy !== null}
                          onChange={patch => updateNew(item.tempKey, patch)}
                        />
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        ) : null}

        {missingCount > 0 ? (
          <>
            <TaperedDivider />
            <section className="space-y-2">
              <h3 className={SECTION_TITLE}>Missing from This Draft ({missingCount})</h3>
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {preview.missingScenes.map(item => (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="break-words text-[13px] font-semibold text-[color:var(--app-text)]">
                        {formatSceneShortCode(item.sceneNumber)} · {item.slugline}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <ProgressChips {...item} isWrapped={item.status === 'wrapped'} />
                      </div>
                    </div>
                    <ChoiceGroup<MissingAction>
                      label={`Decision for missing scene ${formatSceneShortCode(item.sceneNumber)}`}
                      value={missing[item.id]}
                      disabled={busy !== null}
                      onChange={action => setMissing(current => ({ ...current, [item.id]: action }))}
                      options={[
                        {
                          value: 'mark_omitted',
                          label: 'Mark Omitted',
                          tooltip: 'Takes the scene out of the timeline. Shots and links are kept.',
                        },
                        {
                          value: 'keep_active',
                          label: 'Keep Active',
                          tooltip: 'Keeps the scene in the timeline as a manual scene.',
                        },
                      ]}
                    />
                  </div>
                ))}
              </div>
            </section>
          </>
        ) : null}

        {unchangedCount > 0 ? (
          <>
            <TaperedDivider />
            <section className="space-y-2">
              <button
                type="button"
                aria-expanded={showUnchanged}
                onClick={() => setShowUnchanged(current => !current)}
                className="inline-flex cursor-pointer items-center gap-1.5 text-left text-[12px] font-medium text-[color:var(--app-muted)] transition-colors duration-150 ease-out hover:text-[color:var(--app-text)]"
              >
                <ChevronRight
                  className={cn('h-3.5 w-3.5 shrink-0', showUnchanged && 'rotate-90', !reducedMotion && 'transition-transform duration-150 ease-out')}
                  aria-hidden="true"
                />
                <span>
                  {unchangedCount === 1
                    ? '1 unchanged scene will keep its current progress and links'
                    : `${unchangedCount} unchanged scenes will keep their current progress and links`}
                </span>
              </button>
              {showUnchanged ? (
                <ul className="space-y-1.5 pl-5 text-[12px] text-[color:var(--app-text-secondary)]">
                  {preview.unchangedMatches.map(item => (
                    <li key={item.existingId} className="flex flex-wrap items-center gap-1.5">
                      <span>{formatSceneShortCode(item.sceneNumber)} · {item.slugline}</span>
                      {normalizeSceneNumberKey(item.previousSceneNumber) !== normalizeSceneNumberKey(item.sceneNumber) ? (
                        <Chip>Was {formatSceneShortCode(item.previousSceneNumber)}</Chip>
                      ) : null}
                      <Chip>{item.status === 'omitted' ? 'Back from omitted' : SCENE_STATUS_META[item.status].label}</Chip>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </AppModal>
  )
}
