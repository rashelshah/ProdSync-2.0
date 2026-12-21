import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState, type DragEvent } from 'react'
import {
  AlertCircle,
  BookOpen,
  Download,
  FileText,
  Loader2,
  Lock,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react'
import { AppModal, ConfirmAppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS } from '@/components/shared/formClasses'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import { ConflictResolutionModal } from '@/modules/screenplay/components/ConflictResolutionModal'
import {
  countLabel,
  REVISION_COLOR_META,
  type RevisionColor,
  type ScreenplayPermissions,
  type ScriptDeleteImpact,
  type ScriptRevisionRecord,
  type UploadPreviewResponse,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn } from '@/utils'

interface ScriptRevisionsTabProps {
  projectId: string | null
  scripts: ScriptRevisionRecord[]
  existingScenesCount: number
  permissions: ScreenplayPermissions
  onOpenScriptReader: (scriptId: string) => void
  onRefresh: () => Promise<void>
}

const ACCEPTED_EXTENSIONS = new Set(['pdf', 'fdx', 'fountain', 'docx'])
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024

const COLOR_OPTIONS: Array<{ value: RevisionColor; label: string }> = [
  { value: 'white', label: 'White Draft' },
  { value: 'blue', label: 'Blue Draft' },
  { value: 'pink', label: 'Pink Draft' },
  { value: 'yellow', label: 'Yellow Draft' },
  { value: 'green', label: 'Green Draft' },
  { value: 'goldenrod', label: 'Goldenrod Draft' },
]

type UploadStep = 'idle' | 'scanning' | 'extracting' | 'syncing'

const STEP_LABELS: Record<Exclude<UploadStep, 'idle'>, string> = {
  scanning: 'Scanning file...',
  extracting: 'Extracting scenes...',
  syncing: 'Encrypting & syncing...',
}

export function ScriptRevisionsTab({
  projectId,
  scripts,
  existingScenesCount,
  permissions,
  onOpenScriptReader,
  onRefresh,
}: ScriptRevisionsTabProps) {
  const { reducedMotion } = useTheme()
  const queryClient = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [typedDraftLabel, setDraftLabel] = useState<string | null>(null)
  const nextDraftLabel = `Draft ${scripts.length + 1}`
  const draftLabel = typedDraftLabel ?? nextDraftLabel
  const [revisionColor, setRevisionColor] = useState<RevisionColor>('white')
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge')
  const [isDragging, setIsDragging] = useState(false)
  const [uploadStep, setUploadStep] = useState<UploadStep>('idle')
  const [uploadError, setUploadError] = useState<string | null>(null)
  const [previewData, setPreviewData] = useState<UploadPreviewResponse | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [lockTarget, setLockTarget] = useState<ScriptRevisionRecord | null>(null)
  const [lockBusy, setLockBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<ScriptRevisionRecord | null>(null)
  const [deleteImpact, setDeleteImpact] = useState<ScriptDeleteImpact | null>(null)
  const [impactError, setImpactError] = useState<string | null>(null)
  const [deleteBusyMode, setDeleteBusyMode] = useState<'file_only' | 'reset_scenes' | null>(null)
  const [downloadingId, setDownloadingId] = useState<string | null>(null)

  const validateAndSelectFile = (file: File | null) => {
    setUploadError(null)
    if (!file) {
      setSelectedFile(null)
      return
    }
    const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
    if (!ACCEPTED_EXTENSIONS.has(ext)) {
      const msg = 'Unsupported file format. Please upload a .pdf, .fdx, .fountain, or .docx screenplay.'
      setUploadError(msg)
      showError(msg)
      return
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      const msg = 'This file exceeds the 15 MB limit. Try exporting a compressed PDF or .fdx file.'
      setUploadError(msg)
      showError(msg)
      return
    }
    setSelectedFile(file)
    if (!title.trim()) {
      const base = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim()
      if (base) setTitle(base)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (!permissions.canManageScripts || uploadStep !== 'idle') return
    const dropped = event.dataTransfer.files?.[0] ?? null
    validateAndSelectFile(dropped)
  }

  const handleUploadSubmit = async () => {
    if (!projectId || !selectedFile || uploadStep !== 'idle') return
    setUploadError(null)
    setUploadStep('scanning')

    const stageTimer1 = window.setTimeout(() => setUploadStep(prev => (prev === 'scanning' ? 'extracting' : prev)), 450)
    const stageTimer2 = window.setTimeout(() => setUploadStep(prev => (prev === 'extracting' ? 'syncing' : prev)), 1100)

    try {
      const effectiveMode = existingScenesCount > 0 ? importMode : 'merge'

      if (effectiveMode === 'merge' && existingScenesCount > 0) {
        const preview = await screenplayService.previewUpload(projectId, {
          file: selectedFile,
          draftLabel: draftLabel.trim() || nextDraftLabel,
          revisionColor,
          title: title.trim() || undefined,
          importMode: 'merge',
        })

        window.clearTimeout(stageTimer1)
        window.clearTimeout(stageTimer2)

        const needsReview =
          !preview.directCommitRecommended &&
          preview.stagingId &&
          (preview.summary.conflictsCount > 0 ||
            preview.summary.newCount > 0 ||
            preview.summary.missingCount > 0)

        if (needsReview && preview.stagingId) {
          setPreviewData(preview)
          setReviewOpen(true)
          setUploadStep('idle')
          return
        }

        if (preview.stagingId) {
          const committed = await screenplayService.commitUpload(projectId, {
            stagingId: preview.stagingId,
            importMode: 'merge',
            resolutions: {
              conflicts: [],
              newScenes: [],
              missingScenes: [],
            },
          })
          const colorLabel =
            REVISION_COLOR_META[committed.script.revisionColor]?.label ?? committed.script.draftLabel
          showSuccess(
            `${colorLabel} synced: ${countLabel(committed.summary.totalScenes, 'scene', 'scenes')} matched with no changes.`,
          )
          setSelectedFile(null)
          setTitle('')
          setDraftLabel(null)
          if (fileInputRef.current) fileInputRef.current.value = ''
          await onRefresh()
          return
        }
      }

      const res = await screenplayService.uploadScript(projectId, {
        file: selectedFile,
        draftLabel: draftLabel.trim() || nextDraftLabel,
        revisionColor,
        title: title.trim() || undefined,
        importMode: effectiveMode,
      })

      window.clearTimeout(stageTimer1)
      window.clearTimeout(stageTimer2)

      const colorLabel = REVISION_COLOR_META[res.script.revisionColor]?.label ?? res.script.draftLabel
      if (effectiveMode === 'replace' && existingScenesCount > 0) {
        showSuccess(
          `${colorLabel} replaced workspace scenes cleanly (${res.summary.totalScenes} scenes extracted).`,
        )
      } else {
        showSuccess(
          `${colorLabel} synced: ${res.summary.totalScenes} scenes extracted and encrypted across all departments.`,
        )
      }

      setSelectedFile(null)
      setTitle('')
      setDraftLabel(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      await onRefresh()
    } catch (error) {
      window.clearTimeout(stageTimer1)
      window.clearTimeout(stageTimer2)
      const msg = resolveErrorMessage(
        error,
        'This file could not be verified as a safe screenplay document and was blocked for security.',
      )
      setUploadError(msg)
      showError(msg)
      // The scene list may be out of date, for example when someone else just uploaded a draft.
      void onRefresh()
    } finally {
      setUploadStep('idle')
    }
  }

  const handleConfirmLock = async () => {
    if (!projectId || !lockTarget || lockBusy) return
    setLockBusy(true)
    const nextLocked = !lockTarget.isLocked
    const colorName = REVISION_COLOR_META[lockTarget.revisionColor]?.label ?? lockTarget.draftLabel
    try {
      await screenplayService.setScriptLock(projectId, lockTarget.id, nextLocked)
      await onRefresh()
      showSuccess(nextLocked ? `${colorName} locked.` : `${colorName} unlocked.`)
      setLockTarget(null)
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not update lock status.'))
    } finally {
      setLockBusy(false)
    }
  }

  const openSmartDeleteModal = async (script: ScriptRevisionRecord) => {
    setDeleteTarget(script)
    setDeleteImpact(null)
    setImpactError(null)
    if (!projectId) return
    try {
      const res = await screenplayService.getScriptDeleteImpact(projectId, script.id)
      setDeleteImpact(res.impact)
    } catch (error) {
      setImpactError(resolveErrorMessage(error, 'Could not check what this script is linked to.'))
    }
  }

  const handleConfirmDelete = async (mode: 'file_only' | 'reset_scenes') => {
    if (!projectId || !deleteTarget || deleteBusyMode) return
    setDeleteBusyMode(mode)
    try {
      await screenplayService.deleteScript(projectId, deleteTarget.id, mode)

      if (mode === 'reset_scenes') {
        // Pages that are not open drop their copy, so none of them can flash the old scenes.
        queryClient.removeQueries({ type: 'inactive', predicate: query => query.queryKey[1] === projectId })
      }
      await onRefresh()

      if (mode === 'reset_scenes') {
        showSuccess('Script removed and workspace scenes cleared.')
      } else {
        showSuccess('Script file removed. Existing scenes and progress were kept.')
      }
      setDeleteTarget(null)
      setDeleteImpact(null)
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not remove screenplay revision.'))
    } finally {
      setDeleteBusyMode(null)
    }
  }

  const handleDownload = async (script: ScriptRevisionRecord) => {
    if (!projectId || downloadingId) return
    setDownloadingId(script.id)
    try {
      const { signedUrl } = await screenplayService.getScriptDownloadUrl(projectId, script.id)
      window.open(signedUrl, '_blank', 'noopener,noreferrer')
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not generate a download link.'))
    } finally {
      setDownloadingId(null)
    }
  }

  return (
    <div className="space-y-8">
      {permissions.canManageScripts ? (
        <section className="space-y-5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
              Draft Upload
            </p>
            <h2 className="text-[15px] font-semibold text-[color:var(--app-text)]">
              Upload New Script Draft
            </h2>
            <p className="text-[12.5px] text-[color:var(--app-muted)]">
              Accepted formats: .pdf, .fdx, .fountain, .docx (max 15 MB). Existing department links are preserved on re-import.
            </p>
          </div>

          <div
            onDragOver={e => {
              e.preventDefault()
              setIsDragging(true)
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={cn(
              'flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-8 text-center transition-colors',
              isDragging
                ? 'border-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)]'
                : 'border-[color:var(--app-border-strong)]/80 bg-[color:var(--app-surface-recessed)]/50 hover:border-[color:var(--app-accent)]/60 hover:bg-[color:var(--app-surface-hover)]',
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.fdx,.fountain,.docx"
              onChange={e => validateAndSelectFile(e.target.files?.[0] ?? null)}
              className="sr-only"
              id="screenplay-file-input"
            />
            <Upload className="h-6 w-6 text-[color:var(--app-accent)]" aria-hidden="true" />
            {selectedFile ? (
              <div className="space-y-1">
                <p className="text-[13px] font-semibold text-[color:var(--app-text)]">
                  {selectedFile.name}
                </p>
                <p className="text-[11.5px] text-[color:var(--app-muted)]">
                  {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Ready to verify and sync
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                <p className="text-[13px] font-medium text-[color:var(--app-text)]">
                  Drag and drop your screenplay here, or click to browse
                </p>
                <p className="text-[11.5px] text-[color:var(--app-muted)]">
                  Supports Final Draft (.fdx), Fountain (.fountain), Word (.docx), and text-based PDF (.pdf)
                </p>
              </div>
            )}
            <label
              htmlFor="screenplay-file-input"
              className={cn(FORM_BTN_SECONDARY, 'mt-1 cursor-pointer h-8 text-[12px]')}
            >
              {selectedFile ? 'Choose Another File' : 'Select Screenplay File'}
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
                Script Title
              </label>
              <input
                type="text"
                value={title}
                onChange={e => setTitle(e.target.value)}
                placeholder="e.g. Midnight Harbor"
                className={FORM_INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
                Draft Label
              </label>
              <input
                type="text"
                value={draftLabel}
                onChange={e => setDraftLabel(e.target.value)}
                placeholder="e.g. Shooting Script"
                className={FORM_INPUT_CLASS}
              />
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
                Revision Color
              </label>
              <AppSelect
                value={revisionColor}
                onChange={val => setRevisionColor(val as RevisionColor)}
                options={COLOR_OPTIONS}
                searchable={false}
                ariaLabel="Revision color"
              />
            </div>
          </div>

          {existingScenesCount > 0 ? (
            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={importMode === 'merge'}
                onClick={() => setImportMode('merge')}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 border-l-2 px-3.5 py-2.5 text-left transition-all duration-150 ease-out',
                  importMode === 'merge'
                    ? 'border-l-[color:var(--app-accent)] bg-[color:var(--app-accent-soft)]/60'
                    : 'border-l-[color:var(--app-border)] hover:bg-[color:var(--app-surface-hover)]',
                )}
              >
                <span className="text-[12.5px] font-semibold text-[color:var(--app-text)]">
                  Merge as new revision (Recommended)
                </span>
                <span className="text-[11.5px] text-[color:var(--app-muted)]">
                  Detect matching or conflicting scenes and let you decide how to merge, rename, or skip them.
                </span>
              </button>

              <button
                type="button"
                aria-pressed={importMode === 'replace'}
                onClick={() => setImportMode('replace')}
                className={cn(
                  'flex cursor-pointer flex-col gap-1 border-l-2 px-3.5 py-2.5 text-left transition-all duration-150 ease-out',
                  importMode === 'replace'
                    ? 'border-l-amber-500 bg-amber-500/[0.08]'
                    : 'border-l-[color:var(--app-border)] hover:bg-[color:var(--app-surface-hover)]',
                )}
              >
                <span className="text-[12.5px] font-semibold text-[color:var(--app-text)]">
                  Replace all scenes
                </span>
                <span className="text-[11.5px] text-[color:var(--app-muted)]">
                  Clears current scenes and pending AI proposals to start fresh.
                </span>
              </button>
            </div>
          ) : null}

          {uploadError ? (
            <div className="flex items-start gap-2 border-l-2 border-red-500 bg-red-50/70 px-3 py-2.5 text-[12.5px] text-red-700 dark:bg-red-500/10 dark:text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-3">
            {uploadStep !== 'idle' ? (
              <span className="inline-flex items-center gap-2 text-[12.5px] font-medium text-[color:var(--app-text-secondary)]">
                <Loader2 className="h-4 w-4 animate-spin text-[color:var(--app-accent)]" aria-hidden="true" />
                <span>{STEP_LABELS[uploadStep]}</span>
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => void handleUploadSubmit()}
              disabled={!selectedFile || uploadStep !== 'idle'}
              className={FORM_BTN_PRIMARY}
            >
              {uploadStep !== 'idle' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Upload className="h-4 w-4" aria-hidden="true" />
              )}
              <span>{uploadStep !== 'idle' ? STEP_LABELS[uploadStep] : 'Upload & Sync Scenes'}</span>
            </button>
          </div>
        </section>
      ) : null}

      {permissions.canManageScripts ? <TaperedDivider /> : null}

      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
            Script Revision History ({scripts.length})
          </h3>
        </div>

        {scripts.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-[13px] text-[color:var(--app-muted)]">
              {permissions.canManageScripts
                ? 'No script revisions uploaded yet. Upload your first draft above to extract and encrypt scene breakdowns.'
                : 'No script has been uploaded for this production yet. Once Direction uploads a draft, you can read it with your watermarked viewer.'}
            </p>
          </div>
        ) : (
          <div>
            <TaperedDivider />
            <div className="divide-y divide-[color:var(--app-hairline)]">
              {scripts.map(script => {
                const colorMeta = REVISION_COLOR_META[script.revisionColor]
                return (
                  <div
                    key={script.id}
                    className="flex flex-col gap-3 px-2 py-4 transition-colors hover:bg-[color:var(--app-surface-hover)] sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-start gap-3">
                      <FileText className="mt-1 h-4 w-4 shrink-0 text-[color:var(--app-accent)]" aria-hidden="true" />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate text-[14px] font-semibold text-[color:var(--app-text)]">
                            {script.title}
                          </p>
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ring-1 ring-inset',
                              colorMeta.badgeClass,
                            )}
                          >
                            <span className={cn('h-1.5 w-1.5 rounded-full', colorMeta.dotClass)} />
                            <span>{script.draftLabel}</span>
                          </span>
                          {script.isActive ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300">
                              Active
                            </span>
                          ) : null}
                          {script.isLocked ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[10.5px] font-semibold text-[color:var(--app-text-secondary)]">
                              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Locked</span>
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[12px] text-[color:var(--app-muted)]">
                          {[
                            `.${script.fileFormat.toUpperCase()}`,
                            `${script.totalScenes} scenes`,
                            script.totalPages != null ? `${script.totalPages} pages` : null,
                            script.uploadedByName ? `Uploaded by ${script.uploadedByName}` : null,
                            new Date(script.createdAt).toLocaleDateString(),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenScriptReader(script.id)}
                        className={cn(
                          FORM_BTN_PRIMARY,
                          'h-8 cursor-pointer px-3 text-[12px] transition-all duration-150 ease-out',
                          !reducedMotion && 'active:scale-[0.98]',
                        )}
                      >
                        <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Read Script</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDownload(script)}
                        disabled={downloadingId === script.id}
                        className={cn(
                          FORM_BTN_SECONDARY,
                          'h-8 cursor-pointer px-2.5 text-[12px] transition-all duration-150 ease-out disabled:cursor-not-allowed',
                          !reducedMotion && 'active:scale-[0.98]',
                        )}
                      >
                        {downloadingId === script.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Download</span>
                      </button>
                      {permissions.canManageScripts ? (
                        <>
                          <AppTooltip content="Locks this draft against edits. Future uploads will be saved as a new revision.">
                            <button
                              type="button"
                              onClick={() => setLockTarget(script)}
                              className={cn(
                                FORM_BTN_SECONDARY,
                                'h-8 cursor-pointer px-2.5 text-[12px] transition-all duration-150 ease-out',
                                !reducedMotion && 'active:scale-[0.98]',
                              )}
                            >
                              {script.isLocked ? (
                                <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                              <span>{script.isLocked ? 'Unlock' : 'Lock'}</span>
                            </button>
                          </AppTooltip>
                          <AppTooltip content="Remove this revision from history.">
                            <button
                              type="button"
                              onClick={() => void openSmartDeleteModal(script)}
                              className={cn(
                                'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-[color:var(--app-muted)] transition-all duration-150 ease-out hover:bg-[color:var(--app-surface-muted)] hover:text-red-500',
                                !reducedMotion && 'active:scale-[0.98]',
                              )}
                              aria-label={`Delete ${script.draftLabel}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </AppTooltip>
                        </>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
            <TaperedDivider />
          </div>
        )}
      </section>

      <ConfirmAppModal
        open={Boolean(lockTarget)}
        title={
          lockTarget?.isLocked
            ? `Unlock ${REVISION_COLOR_META[lockTarget.revisionColor]?.label ?? lockTarget.draftLabel}?`
            : `Lock ${lockTarget ? REVISION_COLOR_META[lockTarget.revisionColor]?.label ?? lockTarget.draftLabel : ''}?`
        }
        message={
          lockTarget?.isLocked
            ? 'Unlocking restores edit capability for this revision.'
            : `Lock ${lockTarget ? REVISION_COLOR_META[lockTarget.revisionColor]?.label ?? lockTarget.draftLabel : ''}? Crew will still be able to read it, and future uploads will be saved as a new revision.`
        }
        confirmLabel={lockTarget?.isLocked ? 'Unlock Revision' : 'Lock Revision'}
        tone="primary"
        isSubmitting={lockBusy}
        onClose={() => !lockBusy && setLockTarget(null)}
        onConfirm={() => void handleConfirmLock()}
      />

      <AppModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleteBusyMode) {
            setDeleteTarget(null)
            setDeleteImpact(null)
          }
        }}
        kicker="Script Lifecycle"
        title={`Remove "${deleteTarget?.draftLabel ?? ''}"?`}
        subtitle={
          deleteTarget?.isActive
            ? 'This is the active screenplay revision for the project.'
            : 'Older draft revision cleanup.'
        }
        maxWidthClassName="max-w-2xl"
        isSubmitting={Boolean(deleteBusyMode)}
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(deleteBusyMode)}
              onClick={() => {
                setDeleteTarget(null)
                setDeleteImpact(null)
              }}
              className={FORM_BTN_SECONDARY}
            >
              Cancel
            </button>
            {deleteImpact?.isActive && deleteImpact.sceneCount > 0 ? (
              <>
                <button
                  type="button"
                  disabled={Boolean(deleteBusyMode) || !deleteImpact}
                  onClick={() => void handleConfirmDelete('file_only')}
                  className={cn(FORM_BTN_SECONDARY, 'cursor-pointer disabled:cursor-not-allowed')}
                >
                  {deleteBusyMode === 'file_only' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>Remove script file only</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(deleteBusyMode) || !deleteImpact}
                  onClick={() => void handleConfirmDelete('reset_scenes')}
                  className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg bg-red-600 px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {deleteBusyMode === 'reset_scenes' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>Delete script and clear extracted scenes</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={Boolean(deleteBusyMode) || !deleteImpact}
                onClick={() => void handleConfirmDelete('file_only')}
                className="inline-flex h-9 cursor-pointer items-center justify-center gap-2 rounded-lg bg-red-600 px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deleteBusyMode ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : null}
                <span>Remove Revision</span>
              </button>
            )}
          </div>
        }
      >
        {impactError ? (
          <div className="flex flex-wrap items-center justify-between gap-3 py-2 text-[13px]">
            <p role="alert" className="text-red-600 dark:text-red-400">{impactError}</p>
            <button
              type="button"
              onClick={() => deleteTarget && void openSmartDeleteModal(deleteTarget)}
              className={cn(FORM_BTN_SECONDARY, 'cursor-pointer')}
            >
              Try Again
            </button>
          </div>
        ) : !deleteImpact ? (
          <div className="flex items-center gap-2.5 py-6 text-[13px] text-[color:var(--app-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[color:var(--app-accent)]" aria-hidden="true" />
            <span>Checking linked scenes, shots, and pending AI proposals...</span>
          </div>
        ) : deleteImpact.isActive && deleteImpact.sceneCount > 0 ? (
          <div className="space-y-4 text-[13px]">
            <p className="text-[color:var(--app-text)]">
              Workspace impact: <span className="font-semibold">{countLabel(deleteImpact.sceneCount, 'scene', 'scenes')}</span>,{' '}
              <span className="font-semibold">{deleteImpact.wrappedCount} wrapped</span>,{' '}
              <span className="font-semibold">{countLabel(deleteImpact.shotNotesCount, 'shot', 'shots')}</span>
              {deleteImpact.pendingProposalsCount !== null ? (
                <>
                  , and{' '}
                  <span className="font-semibold">{countLabel(deleteImpact.pendingProposalsCount, 'pending AI proposal', 'pending AI proposals')}</span>
                </>
              ) : null}
              .
              {deleteImpact.linkedDepartmentItemsCount > 0
                ? ` ${countLabel(deleteImpact.linkedDepartmentItemsCount, 'department item is', 'department items are')} linked to these scenes.`
                : ''}
            </p>
            {deleteImpact.remainingScriptsCount > 0 ? (
              <p className="text-[12.5px] text-[color:var(--app-muted)]">
                Your latest older draft becomes the active script.
              </p>
            ) : null}
            <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-3 text-[12.5px] text-[color:var(--app-muted)]">
              <div>
                <p className="font-semibold text-[color:var(--app-text)]">
                  Delete script and clear extracted scenes
                </p>
                <p>
                  Resets Working Timeline, Scenes, Shot List, and pending AI proposals. Linked Locations, Wardrobe, Transport, and approved Budget items stay safe, with only their scene tags unlinked.
                </p>
                {deleteImpact.manualSceneCount > 0 ? (
                  <p>
                    {deleteImpact.manualSceneCount === 1
                      ? '1 scene added by hand stays.'
                      : `${deleteImpact.manualSceneCount} scenes added by hand stay.`}
                  </p>
                ) : null}
              </div>
              <div>
                <p className="font-semibold text-[color:var(--app-text)]">
                  Remove script file only
                </p>
                <p>
                  Removes the uploaded document from Revisions while keeping all scenes, progress, shots, and links intact.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[13px] leading-relaxed text-[color:var(--app-muted)]">
            Deleting this revision removes the stored file from revision history. Active scenes, shots, and department links remain untouched.
          </p>
        )}
      </AppModal>

      {projectId && previewData ? (
        <ConflictResolutionModal
          key={previewData.stagingId}
          open={reviewOpen}
          projectId={projectId}
          preview={previewData}
          onClose={() => setReviewOpen(false)}
          onCommitted={async () => {
            setSelectedFile(null)
            setTitle('')
            setDraftLabel(null)
            if (fileInputRef.current) fileInputRef.current.value = ''
            await onRefresh()
          }}
        />
      ) : null}
    </div>
  )
}
