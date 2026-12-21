import { useEffect, useState, type FormEvent } from 'react'
import { Loader2 } from 'lucide-react'
import { AppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import { resolveErrorMessage, showError, showSuccess } from '@/lib/toast'
import type { SceneIntExt, SceneStatus, ScriptSceneRecord } from '@/modules/screenplay/types'
import { screenplayService } from '@/services/screenplay.service'

interface ManualSceneModalProps {
  open: boolean
  projectId: string | null
  sceneToEdit?: ScriptSceneRecord | null
  initialBody?: string | null
  onClose: () => void
  onSaved: (scene: ScriptSceneRecord) => void
}

const INT_EXT_OPTIONS = [
  { value: 'INT', label: 'INT (Interior)' },
  { value: 'EXT', label: 'EXT (Exterior)' },
  { value: 'INT/EXT', label: 'INT/EXT' },
  { value: 'EST', label: 'EST (Establishing)' },
  { value: 'UNKNOWN', label: 'Unspecified' },
] as const

const TIME_SUGGESTIONS = ['DAY', 'NIGHT', 'DAWN', 'DUSK', 'CONTINUOUS', 'MORNING', 'EVENING']

export function ManualSceneModal({
  open,
  projectId,
  sceneToEdit,
  initialBody,
  onClose,
  onSaved,
}: ManualSceneModalProps) {
  const [sceneNumber, setSceneNumber] = useState('')
  const [slugline, setSlugline] = useState('')
  const [intExt, setIntExt] = useState<SceneIntExt>('INT')
  const [locationName, setLocationName] = useState('')
  const [timeOfDay, setTimeOfDay] = useState('DAY')
  const [actLabel, setActLabel] = useState('')
  const [shootDay, setShootDay] = useState('')
  const [charactersRaw, setCharactersRaw] = useState('')
  const [pageEighths, setPageEighths] = useState('8')
  const [synopsis, setSynopsis] = useState('')
  const [body, setBody] = useState('')
  const [status, setStatus] = useState<SceneStatus>('drafted')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!open) return
    if (sceneToEdit) {
      setSceneNumber(sceneToEdit.sceneNumber)
      setSlugline(sceneToEdit.slugline)
      setIntExt(sceneToEdit.intExt)
      setLocationName(sceneToEdit.locationName ?? '')
      setTimeOfDay(sceneToEdit.timeOfDay ?? 'DAY')
      setActLabel(sceneToEdit.actLabel ?? '')
      setShootDay(sceneToEdit.shootDay ?? '')
      setCharactersRaw(sceneToEdit.characters.join(', '))
      setPageEighths(String(sceneToEdit.pageEighths ?? 8))
      setSynopsis(sceneToEdit.synopsis ?? '')
      setBody(initialBody ?? '')
      setStatus(sceneToEdit.status)
    } else {
      setSceneNumber('')
      setSlugline('')
      setIntExt('INT')
      setLocationName('')
      setTimeOfDay('DAY')
      setActLabel('')
      setShootDay('')
      setCharactersRaw('')
      setPageEighths('8')
      setSynopsis('')
      setBody('')
      setStatus('drafted')
    }
  }, [initialBody, open, sceneToEdit])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!projectId || submitting) return

    const trimmedNumber = sceneNumber.trim()
    const computedSlugline =
      slugline.trim()
      || [intExt !== 'UNKNOWN' ? `${intExt}.` : '', locationName.trim().toUpperCase(), timeOfDay.trim() ? `- ${timeOfDay.trim().toUpperCase()}` : '']
        .filter(Boolean)
        .join(' ')

    if (!trimmedNumber || !computedSlugline) {
      showError('Please enter a scene number and slugline or location.')
      return
    }

    const parsedEighths = Math.max(1, Math.min(256, Math.round(Number(pageEighths) || 8)))
    const characters = Array.from(
      new Set(
        charactersRaw
          .split(',')
          .map(name => name.trim().toUpperCase())
          .filter(Boolean),
      ),
    )

    setSubmitting(true)
    try {
      const response = sceneToEdit
        ? await screenplayService.updateScene(projectId, sceneToEdit.id, {
            sceneNumber: trimmedNumber,
            slugline: computedSlugline,
            intExt,
            locationName: locationName.trim() || null,
            timeOfDay: timeOfDay.trim().toUpperCase() || null,
            actLabel: actLabel.trim() || null,
            shootDay: shootDay.trim() || null,
            characters,
            pageEighths: parsedEighths,
            synopsis: synopsis.trim() || null,
            ...(body.trim() ? { body: body.trim() } : {}),
          })
        : await screenplayService.createScene(projectId, {
            sceneNumber: trimmedNumber,
            slugline: computedSlugline,
            intExt,
            locationName: locationName.trim() || null,
            timeOfDay: timeOfDay.trim().toUpperCase() || null,
            actLabel: actLabel.trim() || null,
            shootDay: shootDay.trim() || null,
            characters,
            pageEighths: parsedEighths,
            synopsis: synopsis.trim() || null,
            body: body.trim() || null,
            status,
          })

      showSuccess(sceneToEdit ? `Scene ${trimmedNumber} updated.` : `Scene ${trimmedNumber} added.`)
      onSaved(response.scene)
      onClose()
    } catch (error) {
      showError(resolveErrorMessage(error, 'Could not save scene details.'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Scene Breakdown"
      title={sceneToEdit ? `Edit Scene ${sceneToEdit.sceneNumber}` : 'Add Scene Manually'}
      subtitle="Manual scenes sync immediately across Timeline, Breakdown, Shot List, and every department."
      maxWidthClassName="max-w-xl"
      isSubmitting={submitting}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={submitting} className={FORM_BTN_SECONDARY}>
            Cancel
          </button>
          <button type="submit" form="manual-scene-form" disabled={submitting} className={FORM_BTN_PRIMARY}>
            {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{submitting ? 'Saving...' : sceneToEdit ? 'Save Changes' : 'Add Scene'}</span>
          </button>
        </>
      }
    >
      <form id="manual-scene-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
              Scene Number
            </label>
            <input
              type="text"
              value={sceneNumber}
              onChange={e => setSceneNumber(e.target.value)}
              placeholder="e.g. 4A"
              className={FORM_INPUT_CLASS}
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
              Setting
            </label>
            <AppSelect
              value={intExt}
              onChange={val => setIntExt(val as SceneIntExt)}
              options={INT_EXT_OPTIONS}
              searchable={false}
              ariaLabel="Interior or exterior"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
              Length (Page Eighths)
            </label>
            <input
              type="number"
              min={1}
              max={256}
              value={pageEighths}
              onChange={e => setPageEighths(e.target.value)}
              className={FORM_INPUT_CLASS}
            />
            <p className="mt-1 text-[11px] text-[color:var(--app-muted)]">8 = 1 full page</p>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
            Full Slugline
          </label>
          <input
            type="text"
            value={slugline}
            onChange={e => setSlugline(e.target.value)}
            placeholder="e.g. INT. ABANDONED WAREHOUSE - NIGHT"
            className={FORM_INPUT_CLASS}
            required
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
              Location Name
            </label>
            <input
              type="text"
              value={locationName}
              onChange={e => setLocationName(e.target.value)}
              placeholder="ABANDONED WAREHOUSE"
              className={FORM_INPUT_CLASS}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
              Time of Day
            </label>
            <input
              type="text"
              list="screenplay-time-suggestions"
              value={timeOfDay}
              onChange={e => setTimeOfDay(e.target.value)}
              placeholder="DAY or NIGHT"
              className={FORM_INPUT_CLASS}
            />
            <datalist id="screenplay-time-suggestions">
              {TIME_SUGGESTIONS.map(item => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
              Act Label
            </label>
            <input
              type="text"
              value={actLabel}
              onChange={e => setActLabel(e.target.value)}
              placeholder="e.g. Act 1"
              className={FORM_INPUT_CLASS}
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
              Shoot Day
            </label>
            <input
              type="text"
              value={shootDay}
              onChange={e => setShootDay(e.target.value)}
              placeholder="e.g. Day 03"
              className={FORM_INPUT_CLASS}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
            Characters (comma separated)
          </label>
          <input
            type="text"
            value={charactersRaw}
            onChange={e => setCharactersRaw(e.target.value)}
            placeholder="e.g. ARJUN, MAYA, INSPECTOR"
            className={FORM_INPUT_CLASS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
            Short Synopsis
          </label>
          <input
            type="text"
            value={synopsis}
            onChange={e => setSynopsis(e.target.value)}
            placeholder="Brief 1-line summary for call sheets and department views"
            className={FORM_INPUT_CLASS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[12px] font-medium text-[color:var(--app-text-secondary)]">
            Scene Action &amp; Dialogue (Encrypted at rest)
          </label>
          <textarea
            value={body}
            onChange={e => setBody(e.target.value)}
            placeholder="Optional full scene pages or action notes..."
            className={FORM_TEXTAREA_CLASS}
            rows={4}
          />
        </div>
      </form>
    </AppModal>
  )
}
