import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Check, Clapperboard, Edit3, Loader2, NotebookPen, Plus, Trash2 } from 'lucide-react'
import { AppSelect } from '@/components/shared/AppSelect'
import { Surface } from '@/components/shared/Surface'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import {
  SCENE_STATUS_META,
  type DirectorNoteRecord,
  type DirectorShotType,
  type ScreenplayPermissions,
  type ScriptSceneRecord,
  formatSceneOptionLabel,
  formatSceneShortCode,
} from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'
import { cn } from '@/utils'

interface DirectorNotesTabProps {
  projectId: string | null
  scenes: ScriptSceneRecord[]
  selectedSceneId: string | null
  permissions: ScreenplayPermissions
  onSelectScene: (sceneId: string) => void
  onRefreshScenes: () => Promise<void>
}

const SHOT_TYPES: DirectorShotType[] = [
  'Wide',
  'Medium',
  'Close-Up',
  'Tracking',
  'Handheld',
  'Drone',
  'Insert',
  'Note',
]

export function DirectorNotesTab({
  projectId,
  scenes,
  selectedSceneId,
  permissions,
  onSelectScene,
  onRefreshScenes,
}: DirectorNotesTabProps) {
  const queryClient = useQueryClient()
  const nonOmittedScenes = useMemo(
    () => scenes.filter(scene => scene.status !== 'omitted'),
    [scenes],
  )

  const defaultScene = useMemo(() => {
    if (selectedSceneId && nonOmittedScenes.some(s => s.id === selectedSceneId)) {
      return nonOmittedScenes.find(s => s.id === selectedSceneId) ?? null
    }
    return nonOmittedScenes.find(s => s.status === 'in_progress') ?? nonOmittedScenes[0] ?? null
  }, [nonOmittedScenes, selectedSceneId])

  const activeSceneId = defaultScene?.id ?? ''

  useEffect(() => {
    if (!selectedSceneId && defaultScene?.id) {
      onSelectScene(defaultScene.id)
    }
  }, [defaultScene?.id, onSelectScene, selectedSceneId])

  const notesQuery = useQuery({
    queryKey: ['screenplay-notes', projectId ?? 'none', activeSceneId || 'none'],
    queryFn: () => screenplayService.listNotes(projectId!, activeSceneId),
    enabled: Boolean(projectId && activeSceneId),
    staleTime: 20_000,
  })

  const [shotNumber, setShotNumber] = useState('')
  const [shotType, setShotType] = useState<DirectorShotType>('Wide')
  const [lensNotes, setLensNotes] = useState('')
  const [noteText, setNoteText] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [editingNote, setEditingNote] = useState<DirectorNoteRecord | null>(null)

  const sceneSelectOptions = useMemo(
    () =>
      nonOmittedScenes.map(scene => ({
        value: scene.id,
        label: formatSceneOptionLabel(scene),
        description: SCENE_STATUS_META[scene.status].label,
      })),
    [nonOmittedScenes],
  )

  const shotTypeOptions = SHOT_TYPES.map(type => ({ value: type, label: type }))
  const notes = notesQuery.data?.notes ?? []
  const cacheKey = ['screenplay-notes', projectId ?? 'none', activeSceneId || 'none'] as const

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!projectId || !activeSceneId || !noteText.trim() || submitting) return

    setSubmitting(true)
    try {
      if (editingNote) {
        await screenplayService.updateNote(projectId, activeSceneId, editingNote.id, {
          shotNumber: shotNumber.trim() || null,
          shotType,
          lensNotes: lensNotes.trim() || null,
          note: noteText.trim(),
        })
        showSuccess('Shot note updated.')
      } else {
        await screenplayService.createNote(projectId, activeSceneId, {
          shotNumber: shotNumber.trim() || null,
          shotType,
          lensNotes: lensNotes.trim() || null,
          note: noteText.trim(),
        })
        showSuccess('Shot note logged and encrypted.')
      }
      setShotNumber('')
      setShotType('Wide')
      setLensNotes('')
      setNoteText('')
      setEditingNote(null)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: cacheKey }),
        onRefreshScenes(),
      ])
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not save director note.'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleToggleCompleted = async (note: DirectorNoteRecord) => {
    if (!projectId || !activeSceneId || !permissions.canManageDirectorNotes) return
    const prevData = queryClient.getQueryData<{ notes: DirectorNoteRecord[]; permissions: ScreenplayPermissions }>(cacheKey)
    const nextCompleted = !note.isCompleted

    if (prevData) {
      queryClient.setQueryData(cacheKey, {
        ...prevData,
        notes: prevData.notes.map(item =>
          item.id === note.id ? { ...item, isCompleted: nextCompleted } : item,
        ),
      })
    }

    try {
      await screenplayService.updateNote(projectId, activeSceneId, note.id, {
        isCompleted: nextCompleted,
      })
      await queryClient.invalidateQueries({ queryKey: cacheKey })
      showSuccess(nextCompleted ? 'Shot marked complete.' : 'Shot reopened.')
    } catch (error) {
      if (prevData) queryClient.setQueryData(cacheKey, prevData)
      showError(resolveErrorMessage(error, 'Could not update shot status.'))
    }
  }

  const handleDelete = async (note: DirectorNoteRecord) => {
    if (!projectId || !activeSceneId || !permissions.canManageDirectorNotes) return
    const prevData = queryClient.getQueryData<{ notes: DirectorNoteRecord[]; permissions: ScreenplayPermissions }>(cacheKey)

    if (prevData) {
      queryClient.setQueryData(cacheKey, {
        ...prevData,
        notes: prevData.notes.filter(item => item.id !== note.id),
      })
    }

    try {
      await screenplayService.deleteNote(projectId, activeSceneId, note.id)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: cacheKey }),
        onRefreshScenes(),
      ])
      showSuccess('Shot note removed.')
    } catch (error) {
      if (prevData) queryClient.setQueryData(cacheKey, prevData)
      showError(resolveErrorMessage(error, 'Could not remove shot note.'))
    }
  }

  if (nonOmittedScenes.length === 0) {
    return (
      <Surface variant="raised" padding="lg" className="text-center">
        <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-8">
          <Clapperboard className="h-7 w-7 text-[color:var(--app-accent)]" aria-hidden="true" />
          <p className="text-[13px] text-[color:var(--app-muted)]">
            No active scenes available yet. Upload a screenplay or add a scene manually to start logging director notes and shot lists.
          </p>
        </div>
      </Surface>
    )
  }

  return (
    <div className="space-y-5">
      {/* Pinned Scene Selector */}
      <Surface variant="raised" padding="sm" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <NotebookPen className="h-4 w-4 text-[color:var(--app-accent)]" aria-hidden="true" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              Selected Scene
            </p>
            <p className="text-[13px] font-medium text-[color:var(--app-text)]">
              {defaultScene ? formatSceneOptionLabel(defaultScene) : 'Choose a scene'}
            </p>
          </div>
        </div>
        <div className="w-full sm:w-96">
          <AppSelect
            value={activeSceneId}
            onChange={onSelectScene}
            options={sceneSelectOptions}
            placeholder="Select a scene..."
            searchPlaceholder="Filter scenes..."
            ariaLabel="Select scene for shot list"
          />
        </div>
      </Surface>

      {/* Add / Edit Shot Form */}
      {permissions.canManageDirectorNotes ? (
        <Surface variant="raised" padding="md">
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[14px] font-semibold text-[color:var(--app-text)]">
                {editingNote ? 'Edit Shot / Director Note' : 'Log Shot or Director Note'}
              </h3>
              {editingNote ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNote(null)
                    setShotNumber('')
                    setShotType('Wide')
                    setLensNotes('')
                    setNoteText('')
                  }}
                  className="text-[12px] font-medium text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]"
                >
                  Cancel edit
                </button>
              ) : null}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
                  Shot Number
                </label>
                <input
                  type="text"
                  value={shotNumber}
                  onChange={e => setShotNumber(e.target.value)}
                  placeholder="e.g. 4A or Wide 1"
                  className={FORM_INPUT_CLASS}
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
                  Shot Type
                </label>
                <AppSelect
                  value={shotType}
                  onChange={val => setShotType(val as DirectorShotType)}
                  options={shotTypeOptions}
                  searchable={false}
                  ariaLabel="Shot type"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
                  Lens &amp; Movement
                </label>
                <input
                  type="text"
                  value={lensNotes}
                  onChange={e => setLensNotes(e.target.value)}
                  placeholder="e.g. 35mm anamorphic · Dolly"
                  className={FORM_INPUT_CLASS}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
                Creative Direction &amp; Blocking Note (Encrypted at rest)
              </label>
              <textarea
                value={noteText}
                onChange={e => setNoteText(e.target.value)}
                placeholder="Camera framing, performance cue, lighting beat, or continuity reminder..."
                rows={2}
                required
                className={FORM_TEXTAREA_CLASS}
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="submit" disabled={submitting || !noteText.trim()} className={FORM_BTN_PRIMARY}>
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
                <span>{submitting ? 'Saving...' : editingNote ? 'Save Note' : 'Add Shot Note'}</span>
              </button>
            </div>
          </form>
        </Surface>
      ) : null}

      {/* Notes & Shot List */}
      {notesQuery.isLoading ? (
        <div className="space-y-2.5">
          {[0, 1, 2].map(idx => (
            <div key={idx} className="h-16 animate-pulse rounded-xl bg-[color:var(--app-surface-muted)]" />
          ))}
        </div>
      ) : notes.length === 0 ? (
        <Surface variant="raised" padding="lg" className="text-center">
          <p className="py-6 text-[13px] text-[color:var(--app-muted)]">
            No shots or director notes logged for {defaultScene ? formatSceneShortCode(defaultScene.sceneNumber) : 'this scene'} yet. Add your first shot above to build the scene breakdown.
          </p>
        </Surface>
      ) : (
        <div className="divide-y divide-[color:var(--app-hairline)] overflow-hidden rounded-xl border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)]">
          {notes.map(note => (
            <div
              key={note.id}
              className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-[color:var(--app-surface-hover)]"
            >
              <button
                type="button"
                onClick={() => void handleToggleCompleted(note)}
                disabled={!permissions.canManageDirectorNotes}
                aria-label={note.isCompleted ? 'Mark shot incomplete' : 'Mark shot complete'}
                className={cn(
                  'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors',
                  note.isCompleted
                    ? 'border-emerald-500 bg-emerald-500 text-white'
                    : 'border-[color:var(--app-border-strong)] bg-[color:var(--app-surface-recessed)]',
                  !permissions.canManageDirectorNotes && 'cursor-default opacity-80',
                )}
              >
                {note.isCompleted ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}
              </button>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {note.shotNumber ? (
                    <span className="rounded bg-[color:var(--app-surface-muted)] px-2 py-0.5 text-[11.5px] font-semibold text-[color:var(--app-text)]">
                      Shot {note.shotNumber}
                    </span>
                  ) : null}
                  {note.shotType ? (
                    <span className="rounded-full border border-[color:var(--app-border)] px-2 py-0.5 text-[11px] font-medium text-[color:var(--app-text-secondary)]">
                      {note.shotType}
                    </span>
                  ) : null}
                  {note.lensNotes ? (
                    <span className="text-[11.5px] text-[color:var(--app-muted)]">
                      {note.lensNotes}
                    </span>
                  ) : null}
                </div>
                <p
                  className={cn(
                    'text-[13px] leading-relaxed text-[color:var(--app-text)]',
                    note.isCompleted && 'line-through text-[color:var(--app-muted)]',
                  )}
                >
                  {note.note}
                </p>
                <p className="text-[11px] text-[color:var(--app-muted)]">
                  {note.createdByName ?? 'Direction'} · {new Date(note.createdAt).toLocaleString()}
                </p>
              </div>

              {permissions.canManageDirectorNotes ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNote(note)
                      setShotNumber(note.shotNumber ?? '')
                      setShotType(note.shotType ?? 'Wide')
                      setLensNotes(note.lensNotes ?? '')
                      setNoteText(note.note)
                    }}
                    className={cn(FORM_BTN_SECONDARY, 'h-7 px-2 text-[11px]')}
                    aria-label="Edit shot note"
                  >
                    <Edit3 className="h-3 w-3" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(note)}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[color:var(--app-border)] text-[color:var(--app-muted)] hover:border-red-400/50 hover:text-red-500"
                    aria-label="Delete shot note"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
