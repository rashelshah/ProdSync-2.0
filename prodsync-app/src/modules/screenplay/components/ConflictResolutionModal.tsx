import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  GitMerge,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react'
import { AppModal } from '@/components/shared/AppModal'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
} from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  formatPageEighths,
  formatSceneShortCode,
  REVISION_COLOR_META,
  type UploadCommitPayload,
  type UploadPreviewResponse,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn } from '@/utils'

interface ConflictResolutionModalProps {
  open: boolean
  projectId: string | null
  preview: UploadPreviewResponse | null
  onClose: () => void
  onCommitted: () => Promise<void>
}

type ConflictChoice = 'merge' | 'add_separate' | 'discard_incoming'

export function ConflictResolutionModal({
  open,
  projectId,
  preview,
  onClose,
  onCommitted,
}: ConflictResolutionModalProps) {
  const { reducedMotion } = useTheme()
  const [committing, setCommitting] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [showUnchanged, setShowUnchanged] = useState(false)

  const [conflictActions, setConflictActions] = useState<
    Record<string, { action: ConflictChoice; sceneNumber: string; slugline: string }>
  >({})
  const [newActions, setNewActions] = useState<
    Record<string, { action: 'add' | 'skip'; sceneNumber: string; slugline: string }>
  >({})
  const [missingActions, setMissingActions] = useState<
    Record<string, 'mark_omitted' | 'keep_active'>
  >({})

  const effectiveConflictMap = useMemo(() => {
    const out: Record<string, { action: ConflictChoice; sceneNumber: string; slugline: string }> = {}
    for (const c of preview?.conflicts ?? []) {
      out[c.conflictKey] = conflictActions[c.conflictKey] ?? {
        action: c.existing ? 'merge' : 'add_separate',
        sceneNumber: c.suggestedRenameNumber,
        slugline: c.incoming.slugline,
      }
    }
    return out
  }, [conflictActions, preview?.conflicts])

  const effectiveNewMap = useMemo(() => {
    const out: Record<string, { action: 'add' | 'skip'; sceneNumber: string; slugline: string }> = {}
    for (const n of preview?.newScenes ?? []) {
      out[n.tempKey] = newActions[n.tempKey] ?? {
        action: 'add',
        sceneNumber: n.sceneNumber,
        slugline: n.slugline,
      }
    }
    return out
  }, [newActions, preview?.newScenes])

  const effectiveMissingMap = useMemo(() => {
    const out: Record<string, 'mark_omitted' | 'keep_active'> = {}
    for (const m of preview?.missingScenes ?? []) {
      out[m.id] = missingActions[m.id] ?? 'mark_omitted'
    }
    return out
  }, [missingActions, preview?.missingScenes])

  const duplicateRenameError = useMemo(() => {
    if (!preview) return null
    const used = new Set<string>()
    for (const u of preview.unchangedMatches) {
      used.add(u.sceneNumber.trim().toUpperCase())
    }
    for (const m of preview.missingScenes) {
      if (effectiveMissingMap[m.id] === 'keep_active') {
        used.add(m.sceneNumber.trim().toUpperCase())
      }
    }
    for (const c of preview.conflicts) {
      const choice = effectiveConflictMap[c.conflictKey]
      if (c.existing && choice?.action !== 'merge') {
        used.add(c.existing.sceneNumber.trim().toUpperCase())
      } else if (c.existing && choice?.action === 'merge') {
        used.add(c.incoming.sceneNumber.trim().toUpperCase())
      }
    }
    for (const c of preview.conflicts) {
      const choice = effectiveConflictMap[c.conflictKey]
      if (choice?.action === 'add_separate') {
        const num = choice.sceneNumber.trim().toUpperCase()
        if (!num) return 'Enter a scene number for every scene added separately.'
        if (used.has(num)) return `Scene number "${choice.sceneNumber}" conflicts with another scene.`
        used.add(num)
      }
    }
    return null
  }, [effectiveConflictMap, effectiveMissingMap, preview])

  if (!preview || !open) return null

  const colorMeta = REVISION_COLOR_META[preview.fileMeta.revisionColor]

  const handleMergeAllConflicts = () => {
    const next: typeof conflictActions = {}
    for (const c of preview.conflicts) {
      next[c.conflictKey] = {
        action: c.existing ? 'merge' : 'add_separate',
        sceneNumber: c.suggestedRenameNumber,
        slugline: c.incoming.slugline,
      }
    }
    setConflictActions(next)
  }

  const handleOmitAllMissing = () => {
    const next: typeof missingActions = {}
    for (const m of preview.missingScenes) {
      next[m.id] = 'mark_omitted'
    }
    setMissingActions(next)
  }

  const handleCancelUpload = async () => {
    if (committing || cancelling) return
    setCancelling(true)
    try {
      if (projectId && preview.stagingId) {
        await screenplayService.cancelStagingUpload(projectId, preview.stagingId)
      }
    } catch {
      // Staging cleanup is best-effort
    } finally {
      setCancelling(false)
      onClose()
    }
  }

  const handleCommit = async () => {
    if (!projectId || !preview.stagingId || committing || duplicateRenameError) return
    setCommitting(true)
    try {
      const payload: UploadCommitPayload = {
        stagingId: preview.stagingId,
        importMode: 'merge',
        resolutions: {
          conflicts: preview.conflicts.map(c => {
            const dec = effectiveConflictMap[c.conflictKey]
            return {
              conflictKey: c.conflictKey,
              action: dec.action,
              ...(dec.action === 'add_separate'
                ? {
                    editedSceneNumber: dec.sceneNumber.trim(),
                    editedSlugline: dec.slugline.trim(),
                  }
                : {}),
            }
          }),
          newScenes: preview.newScenes.map(n => {
            const dec = effectiveNewMap[n.tempKey]
            return {
              tempKey: n.tempKey,
              action: dec.action,
              editedSceneNumber: dec.sceneNumber.trim(),
              editedSlugline: dec.slugline.trim(),
            }
          }),
          missingScenes: preview.missingScenes.map(m => ({
            sceneId: m.id,
            action: effectiveMissingMap[m.id],
          })),
        },
      }

      const res = await screenplayService.commitUpload(projectId, payload)
      await onCommitted()
      showSuccess(
        `${colorMeta.label} synced: ${res.summary.updatedCount} merged, ${res.summary.addedCount} added, ${res.summary.omittedCount} omitted.`,
      )
      onClose()
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not commit draft merge.'))
    } finally {
      setCommitting(false)
    }
  }

  return (
    <AppModal
      open={open}
      onClose={() => void handleCancelUpload()}
      kicker="Draft Upload Preview"
      title={`Review Changes for ${preview.fileMeta.draftLabel}`}
      subtitle={`${colorMeta.label} · ${preview.fileMeta.totalScenes} scenes parsed (${preview.fileMeta.totalPages} pages)`}
      maxWidthClassName="max-w-4xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-3">
          {duplicateRenameError ? (
            <p className="text-[12px] font-medium text-red-500">{duplicateRenameError}</p>
          ) : (
            <p className="text-[12px] text-[color:var(--app-muted)]">
              Director shots and department links are preserved on merged scenes.
            </p>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={committing || cancelling}
              onClick={() => void handleCancelUpload()}
              className={cn(
                FORM_BTN_SECONDARY,
                'cursor-pointer transition-all duration-150 ease-out disabled:cursor-not-allowed',
                !reducedMotion && 'active:scale-[0.98]',
              )}
            >
              {cancelling ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
              <span>Cancel Upload</span>
            </button>
            <button
              type="button"
              disabled={committing || Boolean(duplicateRenameError)}
              onClick={() => void handleCommit()}
              className={cn(
                FORM_BTN_PRIMARY,
                'cursor-pointer transition-all duration-150 ease-out disabled:cursor-not-allowed',
                !reducedMotion && 'active:scale-[0.98]',
              )}
            >
              {committing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{committing ? 'Syncing Script...' : 'Apply & Sync Script'}</span>
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Boxless Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
            <span className="font-semibold text-amber-600 dark:text-amber-400">
              {preview.summary.conflictsCount} Conflicts
            </span>
            <span className="text-[color:var(--app-muted)]">·</span>
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              {preview.summary.newCount} New
            </span>
            <span className="text-[color:var(--app-muted)]">·</span>
            <span className="font-semibold text-[color:var(--app-text)]">
              {preview.summary.missingCount} Missing
            </span>
            <span className="text-[color:var(--app-muted)]">·</span>
            <span className="text-[color:var(--app-muted)]">
              {preview.summary.unchangedCount} Unchanged
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {preview.conflicts.length > 0 ? (
              <button
                type="button"
                onClick={handleMergeAllConflicts}
                className="cursor-pointer rounded px-2 py-1 text-[11.5px] font-medium text-[color:var(--app-accent)] transition-colors hover:bg-[color:var(--app-accent-soft)]"
              >
                Merge all conflicts
              </button>
            ) : null}
            {preview.missingScenes.length > 0 ? (
              <button
                type="button"
                onClick={handleOmitAllMissing}
                className="cursor-pointer rounded px-2 py-1 text-[11.5px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
              >
                Keep all missing as omitted
              </button>
            ) : null}
          </div>
        </div>

        <TaperedDivider />

        {/* Conflicts / Matching Scenes Section */}
        {preview.conflicts.length > 0 ? (
          <section className="space-y-4">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Conflicts &amp; Revised Scenes ({preview.conflicts.length})
            </h4>

            <div className="divide-y divide-[color:var(--app-hairline)]">
              {preview.conflicts.map(conflict => {
                const choice = effectiveConflictMap[conflict.conflictKey]
                return (
                  <div key={conflict.conflictKey} className="space-y-3 py-4">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      {/* Existing */}
                      <div className="space-y-1.5 border-l-2 border-l-[color:var(--app-border-strong)] pl-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                            Existing Scene
                          </span>
                          {conflict.existing?.isWrapped ? (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              <span>Already Wrapped</span>
                            </span>
                          ) : null}
                          {conflict.existing && conflict.existing.shotCount > 0 ? (
                            <span className="rounded bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[color:var(--app-text-secondary)]">
                              {conflict.existing.shotCount} Shots
                            </span>
                          ) : null}
                          {conflict.existing && conflict.existing.linkedDeptCount > 0 ? (
                            <span className="rounded bg-[color:var(--app-surface-muted)] px-1.5 py-0.5 text-[10.5px] font-medium text-[color:var(--app-text-secondary)]">
                              {conflict.existing.linkedDeptCount} Linked Items
                            </span>
                          ) : null}
                        </div>

                        {conflict.existing ? (
                          <>
                            <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                              {formatSceneShortCode(conflict.existing.sceneNumber)} · {conflict.existing.slugline}
                            </p>
                            <p className="text-[11.5px] text-[color:var(--app-muted)]">
                              {formatPageEighths(conflict.existing.pageEighths)}
                              {conflict.existing.characters.length > 0
                                ? ` · ${conflict.existing.characters.slice(0, 3).join(', ')}`
                                : ''}
                            </p>
                          </>
                        ) : (
                          <p className="text-[12.5px] text-[color:var(--app-muted)]">
                            Duplicate scene number inside this uploaded draft.
                          </p>
                        )}
                      </div>

                      {/* Incoming */}
                      <div className="space-y-1.5 border-l-2 border-l-[color:var(--app-accent)] pl-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-accent)]">
                            Incoming Draft
                          </span>
                          {conflict.incoming.diffHighlights.map(tag => (
                            <span
                              key={tag}
                              className="rounded bg-[color:var(--app-accent-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[color:var(--app-accent-soft-text)]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                        <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                          {formatSceneShortCode(conflict.incoming.sceneNumber)} · {conflict.incoming.slugline}
                        </p>
                        <p className="text-[11.5px] text-[color:var(--app-muted)]">
                          {formatPageEighths(conflict.incoming.pageEighths)}
                          {conflict.incoming.characters.length > 0
                            ? ` · ${conflict.incoming.characters.slice(0, 3).join(', ')}`
                            : ''}
                        </p>
                      </div>
                    </div>

                    {/* Action Controls */}
                    <div className="flex flex-wrap items-center gap-2">
                      {conflict.existing ? (
                        <AppTooltip content="Updates scene text cleanly while keeping shots, links, and wrap status.">
                          <button
                            type="button"
                            onClick={() =>
                              setConflictActions(prev => ({
                                ...prev,
                                [conflict.conflictKey]: { ...choice, action: 'merge' },
                              }))
                            }
                            className={cn(
                              'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-[11.5px] font-medium transition-all duration-150 ease-out',
                              choice.action === 'merge'
                                ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                                : 'border-[color:var(--app-border)] text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-hover)]',
                            )}
                          >
                            <GitMerge className="h-3 w-3" aria-hidden="true" />
                            <span>Merge with older</span>
                          </button>
                        </AppTooltip>
                      ) : null}

                      <AppTooltip content="Keeps older scene untouched and adds this incoming scene under a separate number.">
                        <button
                          type="button"
                          onClick={() =>
                            setConflictActions(prev => ({
                              ...prev,
                              [conflict.conflictKey]: { ...choice, action: 'add_separate' },
                            }))
                          }
                          className={cn(
                            'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-[11.5px] font-medium transition-all duration-150 ease-out',
                            choice.action === 'add_separate'
                              ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                              : 'border-[color:var(--app-border)] text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-hover)]',
                          )}
                        >
                          <Plus className="h-3 w-3" aria-hidden="true" />
                          <span>Add separately</span>
                        </button>
                      </AppTooltip>

                      <AppTooltip content="Ignores the incoming scene and preserves the older scene as is.">
                        <button
                          type="button"
                          onClick={() =>
                            setConflictActions(prev => ({
                              ...prev,
                              [conflict.conflictKey]: { ...choice, action: 'discard_incoming' },
                            }))
                          }
                          className={cn(
                            'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border px-2.5 text-[11.5px] font-medium transition-all duration-150 ease-out',
                            choice.action === 'discard_incoming'
                              ? 'border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400'
                              : 'border-[color:var(--app-border)] text-[color:var(--app-text-secondary)] hover:bg-[color:var(--app-surface-hover)]',
                          )}
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Remove / Keep older</span>
                        </button>
                      </AppTooltip>
                    </div>

                    {choice.action === 'add_separate' ? (
                      <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-3">
                        <input
                          type="text"
                          value={choice.sceneNumber}
                          onChange={e =>
                            setConflictActions(prev => ({
                              ...prev,
                              [conflict.conflictKey]: {
                                ...choice,
                                action: 'add_separate',
                                sceneNumber: e.target.value,
                              },
                            }))
                          }
                          placeholder="New Scene # (e.g. 4B)"
                          className={cn(FORM_INPUT_CLASS, 'h-8 text-[12px]')}
                        />
                        <input
                          type="text"
                          value={choice.slugline}
                          onChange={e =>
                            setConflictActions(prev => ({
                              ...prev,
                              [conflict.conflictKey]: {
                                ...choice,
                                action: 'add_separate',
                                slugline: e.target.value,
                              },
                            }))
                          }
                          placeholder="Slugline"
                          className={cn(FORM_INPUT_CLASS, 'h-8 text-[12px] sm:col-span-2')}
                        />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </section>
        ) : null}

        {/* New Scenes Section */}
        {preview.newScenes.length > 0 ? (
          <>
            <TaperedDivider />
            <section className="space-y-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                New Scenes Added in Draft ({preview.newScenes.length})
              </h4>
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {preview.newScenes.map(item => {
                  const dec = effectiveNewMap[item.tempKey]
                  return (
                    <div key={item.tempKey} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                          {formatSceneShortCode(dec.sceneNumber)} · {dec.slugline}
                        </p>
                        <p className="text-[11.5px] text-[color:var(--app-muted)]">
                          {formatPageEighths(item.pageEighths)}
                          {item.characters.length > 0 ? ` · ${item.characters.slice(0, 3).join(', ')}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setNewActions(prev => ({
                            ...prev,
                            [item.tempKey]: {
                              ...dec,
                              action: dec.action === 'add' ? 'skip' : 'add',
                            },
                          }))
                        }
                        className={cn(
                          'cursor-pointer rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                          dec.action === 'add'
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-[color:var(--app-border)] text-[color:var(--app-muted)]',
                        )}
                      >
                        {dec.action === 'add' ? 'Include New Scene' : 'Skipped'}
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        ) : null}

        {/* Missing Scenes Section */}
        {preview.missingScenes.length > 0 ? (
          <>
            <TaperedDivider />
            <section className="space-y-3">
              <h4 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                Missing from New Draft ({preview.missingScenes.length})
              </h4>
              <div className="divide-y divide-[color:var(--app-hairline)]">
                {preview.missingScenes.map(item => {
                  const action = effectiveMissingMap[item.id]
                  return (
                    <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-[color:var(--app-text)]">
                          {formatSceneShortCode(item.sceneNumber)} · {item.slugline}
                        </p>
                        <p className="text-[11.5px] text-[color:var(--app-muted)]">
                          {item.shotCount} Shots · {item.linkedDeptCount} Linked Items
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setMissingActions(prev => ({
                            ...prev,
                            [item.id]: action === 'mark_omitted' ? 'keep_active' : 'mark_omitted',
                          }))
                        }
                        className={cn(
                          'cursor-pointer rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition-colors',
                          action === 'mark_omitted'
                            ? 'border-[color:var(--app-border)] bg-[color:var(--app-surface-muted)] text-[color:var(--app-text-secondary)]'
                            : 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]',
                        )}
                      >
                        {action === 'mark_omitted' ? 'Mark Omitted' : 'Keep Active'}
                      </button>
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        ) : null}

        {/* Collapsible Unchanged Matches */}
        {preview.unchangedMatches.length > 0 ? (
          <>
            <TaperedDivider />
            <section className="space-y-2">
              <button
                type="button"
                onClick={() => setShowUnchanged(prev => !prev)}
                className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] font-medium text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
              >
                {showUnchanged ? (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {preview.unchangedMatches.length} unchanged scene(s) will keep their current progress and links
                </span>
              </button>
              {showUnchanged ? (
                <div className="space-y-1 pl-5 text-[12px] text-[color:var(--app-muted)]">
                  {preview.unchangedMatches.map(u => (
                    <p key={u.existingId}>
                      {formatSceneShortCode(u.sceneNumber)} · {u.slugline}
                    </p>
                  ))}
                </div>
              ) : null}
            </section>
          </>
        ) : null}
      </div>
    </AppModal>
  )
}
