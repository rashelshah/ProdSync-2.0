import { Loader2, Plus, X } from 'lucide-react'
import { ActorAutocomplete, type AutocompleteSuggestion } from '@/components/shared/ActorAutocomplete'
import { AppDrawer, AppModal, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { FileUploadDropzone } from '@/components/shared/FileUploadDropzone'
import { SceneSelect } from '@/components/shared/SceneSelect'
import {
  FORM_BTN_PRIMARY,
  FORM_BTN_SECONDARY,
  FORM_INPUT_CLASS,
  FORM_TEXTAREA_CLASS,
} from '@/components/shared/formClasses'
import type {
  ActorCallSheetAssignment,
  ActorCallSheetAssignmentType,
  ActorCallSheetType,
  ActorCrewMemberOption,
  ActorPaymentType,
  ActorProjectLocation,
  CreateActorCallSheetInput,
  CreateActorPaymentInput,
  CreateJuniorArtistLogInput,
} from '@/modules/actors/types'
import type { ProjectCurrency } from '@/types'
import { formatCurrency } from '@/utils'

export interface LookTestFormState {
  actorName: string
  characterName: string
  sceneId?: string | null
  sceneLabel?: string
  notes: string
  image: File | null
}

function ModalErrorBanner({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] font-medium text-red-500 dark:text-red-400">
      {message}
    </div>
  )
}

function describeAssignment(assignment: ActorCallSheetAssignment) {
  if (assignment.assignmentType === 'crew') {
    return [assignment.crewName, assignment.department, assignment.designation]
      .filter(Boolean)
      .join(' · ')
  }
  return [assignment.actorName, assignment.characterName].filter(Boolean).join(' · ')
}

export function CreateCallSheetDrawer({
  open,
  projectId,
  form,
  projectLocations,
  crewMembers,
  activePresets,
  presetIndex,
  assignmentType,
  actorDraft,
  crewDraftId,
  actorSuggestions,
  characterSuggestions,
  startDate,
  endDate,
  isSubmitting,
  errorMessage,
  onClose,
  onFormChange,
  onCallTypeChange,
  onPresetChange,
  onAssignmentTypeChange,
  onActorDraftChange,
  onCrewDraftChange,
  onAddAssignment,
  onRemoveAssignment,
  onSubmit,
}: {
  open: boolean
  projectId: string | null
  form: CreateActorCallSheetInput
  projectLocations: ActorProjectLocation[]
  crewMembers: ActorCrewMemberOption[]
  activePresets: Array<{ label: string; timeIn: string; timeOut: string }>
  presetIndex: number
  assignmentType: ActorCallSheetAssignmentType
  actorDraft: { actorName: string; characterName: string }
  crewDraftId: string
  actorSuggestions: AutocompleteSuggestion[]
  characterSuggestions: AutocompleteSuggestion[]
  startDate?: string
  endDate?: string
  isSubmitting: boolean
  errorMessage: string | null
  onClose: () => void
  onFormChange: (updater: (prev: CreateActorCallSheetInput) => CreateActorCallSheetInput) => void
  onCallTypeChange: (callType: ActorCallSheetType) => void
  onPresetChange: (index: number) => void
  onAssignmentTypeChange: (type: ActorCallSheetAssignmentType) => void
  onActorDraftChange: (updater: (prev: { actorName: string; characterName: string }) => { actorName: string; characterName: string }) => void
  onCrewDraftChange: (crewMemberId: string) => void
  onAddAssignment: () => void
  onRemoveAssignment: (index: number) => void
  onSubmit: () => void
}) {
  const selectedCrew = crewMembers.find((member) => member.id === crewDraftId) ?? null
  const isReadyToSubmit =
    Boolean(form.shootDate) &&
    Boolean(form.locationId) &&
    Boolean(form.timeIn && form.timeOut && form.timeIn !== form.timeOut) &&
    form.assignments.length > 0

  return (
    <AppDrawer
      open={open}
      onClose={onClose}
      kicker="Call Sheets"
      title="Create Call Sheet"
      subtitle="Schedule shoot dates, call times, locations, and cast or crew assignees."
      isSubmitting={isSubmitting}
      footer={
        <>
          {!isReadyToSubmit ? (
            <span className="mr-auto text-[11.5px] text-zinc-500 dark:text-neutral-400">
              Add date, location, and at least 1 assignee.
            </span>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting || !isReadyToSubmit}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{isSubmitting ? 'Creating...' : 'Create Call Sheet'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <ModalErrorBanner message={errorMessage} />

        <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
          <FormField
            label="Shoot Date"
            required
            hint={startDate && endDate ? `${startDate} to ${endDate}` : undefined}
          >
            <input
              type="date"
              value={form.shootDate}
              min={startDate || undefined}
              max={endDate || undefined}
              disabled={isSubmitting}
              onChange={(e) =>
                onFormChange((prev) => ({ ...prev, shootDate: e.target.value }))
              }
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Project Location" required>
            <AppSelect
              value={form.locationId}
              disabled={isSubmitting}
              ariaLabel="Project Location"
              onChange={(value) => {
                const loc = projectLocations.find((item) => item.id === value)
                onFormChange((prev) => ({
                  ...prev,
                  locationId: loc?.id ?? '',
                  location: loc?.name ?? '',
                }))
              }}
              options={[
                { value: '', label: 'Select project location' },
                ...projectLocations.map((location) => ({
                  value: location.id,
                  label: location.name,
                })),
              ]}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Call Type" required>
            <AppSelect
              value={form.callType}
              disabled={isSubmitting}
              ariaLabel="Call Type"
              onChange={(value) => onCallTypeChange(value as ActorCallSheetType)}
              options={[
                { value: 'standard', label: 'Standard Shift' },
                { value: 'one_and_half', label: '1.5 Shift' },
                { value: 'double', label: 'Double Shift' },
                { value: 'custom', label: 'Custom Time' },
              ]}
            />
          </FormField>

          {form.callType === 'custom' ? (
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Call Time In" required>
                <input
                  type="time"
                  value={form.timeIn}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    onFormChange((prev) => ({
                      ...prev,
                      timeIn: e.target.value,
                      callTime: e.target.value,
                    }))
                  }
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
              <FormField label="Wrap Time Out" required>
                <input
                  type="time"
                  value={form.timeOut}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    onFormChange((prev) => ({ ...prev, timeOut: e.target.value }))
                  }
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
            </div>
          ) : (
            <FormField label="Shift Window" required>
              <AppSelect
                value={String(presetIndex)}
                disabled={isSubmitting}
                ariaLabel="Shift Window"
                onChange={(value) => onPresetChange(Number(value))}
                options={activePresets.map((preset, index) => ({
                  value: String(index),
                  label: preset.label,
                }))}
              />
            </FormField>
          )}
        </div>

        <div className="border-t border-zinc-200/80 pt-4 dark:border-white/[0.08]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
              Assignees ({form.assignments.length})
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <FormField label="Role Group">
              <AppSelect
                value={assignmentType}
                disabled={isSubmitting}
                ariaLabel="Role Group"
                onChange={(value) =>
                  onAssignmentTypeChange(value as ActorCallSheetAssignmentType)
                }
                options={[
                  { value: 'actor', label: 'Actor / Cast' },
                  { value: 'crew', label: 'Crew Member' },
                ]}
              />
            </FormField>

            {assignmentType === 'actor' ? (
              <FormField label="Actor Name" required>
                <ActorAutocomplete
                  value={actorDraft.actorName}
                  disabled={isSubmitting}
                  placeholder="Type or pick actor..."
                  suggestions={actorSuggestions}
                  onChange={(val) =>
                    onActorDraftChange((prev) => ({ ...prev, actorName: val }))
                  }
                  onSelectSuggestion={(item) =>
                    onActorDraftChange((prev) => ({
                      ...prev,
                      actorName: item.name,
                      characterName: prev.characterName || item.secondary || '',
                    }))
                  }
                />
              </FormField>
            ) : (
              <FormField label="Crew Member" required>
                <AppSelect
                  value={crewDraftId}
                  disabled={isSubmitting}
                  ariaLabel="Crew Member"
                  onChange={onCrewDraftChange}
                  options={[
                    { value: '', label: 'Select crew member' },
                    ...crewMembers.map((member) => ({
                      value: member.id,
                      label: `${member.name} · ${member.department} (${member.designation})`,
                    })),
                  ]}
                />
              </FormField>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            {assignmentType === 'actor' ? (
              <FormField label="Character Name" className="flex-1">
                <ActorAutocomplete
                  value={actorDraft.characterName}
                  disabled={isSubmitting}
                  placeholder="Optional character role"
                  suggestions={characterSuggestions}
                  onChange={(val) =>
                    onActorDraftChange((prev) => ({ ...prev, characterName: val }))
                  }
                />
              </FormField>
            ) : (
              <FormField label="Department & Designation" className="flex-1">
                <input
                  type="text"
                  readOnly
                  value={
                    selectedCrew
                      ? `${selectedCrew.department} · ${selectedCrew.designation}`
                      : ''
                  }
                  placeholder="Select a crew member above"
                  className={FORM_INPUT_CLASS}
                />
              </FormField>
            )}

            <button
              type="button"
              disabled={isSubmitting}
              onClick={onAddAssignment}
              className={FORM_BTN_SECONDARY}
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Add Assignee
            </button>
          </div>

          {form.assignments.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {form.assignments.map((assignment, index) => (
                <span
                  key={`${assignment.assignmentType}-${index}-${describeAssignment(assignment)}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[12px] font-medium text-zinc-800 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-neutral-200"
                >
                  <span>{describeAssignment(assignment)}</span>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => onRemoveAssignment(index)}
                    aria-label={`Remove ${describeAssignment(assignment)}`}
                    className="rounded p-0.5 text-zinc-400 transition-colors hover:text-red-400"
                  >
                    <X className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <FormField label="Linked Scene" hint="Optional screenplay link">
          <SceneSelect
            projectId={projectId}
            value={form.sceneId ?? null}
            sceneLabel={form.sceneLabel ?? ''}
            disabled={isSubmitting}
            placeholder="Select or type a scene..."
            onChange={(selection) =>
              onFormChange((prev) => ({
                ...prev,
                sceneId: selection.sceneId,
                sceneLabel: selection.sceneLabel || selection.sceneNumber || null,
              }))
            }
          />
        </FormField>

        <FormField label="Notes" hint="Optional call notes">
          <textarea
            value={form.notes ?? ''}
            disabled={isSubmitting}
            placeholder="Wardrobe reporting instructions, hair/makeup call time, or unit notes..."
            onChange={(e) =>
              onFormChange((prev) => ({ ...prev, notes: e.target.value }))
            }
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>
      </div>
    </AppDrawer>
  )
}

export function LogJuniorSupplyModal({
  open,
  form,
  currency,
  isSubmitting,
  errorMessage,
  fieldErrors,
  onClearFieldError,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean
  form: CreateJuniorArtistLogInput
  currency: ProjectCurrency
  isSubmitting: boolean
  errorMessage: string | null
  fieldErrors: Partial<Record<'shootDate' | 'agentName' | 'numberOfArtists' | 'ratePerArtist', string>>
  onClearFieldError: (field: 'shootDate' | 'agentName' | 'numberOfArtists' | 'ratePerArtist') => void
  onChange: (updater: (prev: CreateJuniorArtistLogInput) => CreateJuniorArtistLogInput) => void
  onClose: () => void
  onSubmit: () => void
}) {
  const calculatedCost = (form.numberOfArtists || 0) * (form.ratePerArtist || 0)

  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Junior Artists"
      title="Log Junior Supply"
      subtitle="Record daily crowd or junior artist supply and per-head cost."
      isSubmitting={isSubmitting}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{isSubmitting ? 'Saving...' : 'Add Entry'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <ModalErrorBanner message={errorMessage} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Shoot Date" required error={fieldErrors.shootDate}>
            <input
              type="date"
              value={form.shootDate}
              disabled={isSubmitting}
              onChange={(e) => {
                onClearFieldError('shootDate')
                onChange((prev) => ({ ...prev, shootDate: e.target.value }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Agent / Supplier Name" required error={fieldErrors.agentName}>
            <input
              type="text"
              value={form.agentName}
              disabled={isSubmitting}
              placeholder="e.g. Raju Casting Agency"
              onChange={(e) => {
                onClearFieldError('agentName')
                onChange((prev) => ({ ...prev, agentName: e.target.value }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Number of Junior Artists" required error={fieldErrors.numberOfArtists}>
            <input
              type="number"
              min="1"
              value={form.numberOfArtists > 0 ? form.numberOfArtists : ''}
              disabled={isSubmitting}
              placeholder="e.g. 50"
              onChange={(e) => {
                onClearFieldError('numberOfArtists')
                onChange((prev) => ({
                  ...prev,
                  numberOfArtists: e.target.value ? Number(e.target.value) : 0,
                }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Rate per Artist" required error={fieldErrors.ratePerArtist}>
            <input
              type="number"
              min="1"
              step="0.01"
              value={form.ratePerArtist > 0 ? form.ratePerArtist : ''}
              disabled={isSubmitting}
              placeholder="e.g. 800"
              onChange={(e) => {
                onClearFieldError('ratePerArtist')
                onChange((prev) => ({
                  ...prev,
                  ratePerArtist: e.target.value ? Number(e.target.value) : 0,
                }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>

        <div className="flex items-center justify-between border-l-2 border-brand-500/60 bg-zinc-50 px-3.5 py-2.5 text-[13px] tabular-nums dark:bg-white/[0.025]">
          <span className="text-zinc-500 dark:text-neutral-400">
            {form.numberOfArtists || 0} {form.numberOfArtists === 1 ? 'artist' : 'artists'} ×{' '}
            {formatCurrency(form.ratePerArtist || 0, currency)}
          </span>
          <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
            {formatCurrency(calculatedCost, currency)}
          </strong>
        </div>
      </div>
    </AppModal>
  )
}

export function AddActorPaymentModal({
  open,
  form,
  actorSuggestions,
  isSubmitting,
  errorMessage,
  fieldErrors,
  onClearFieldError,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean
  form: CreateActorPaymentInput
  actorSuggestions: AutocompleteSuggestion[]
  isSubmitting: boolean
  errorMessage: string | null
  fieldErrors: Partial<Record<'actorName' | 'amount' | 'paymentDate', string>>
  onClearFieldError: (field: 'actorName' | 'amount' | 'paymentDate') => void
  onChange: (updater: (prev: CreateActorPaymentInput) => CreateActorPaymentInput) => void
  onClose: () => void
  onSubmit: () => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Batta & Payments"
      title="Add Actor Payment"
      subtitle="Log daily batta allowances or contract remuneration for cast."
      isSubmitting={isSubmitting}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{isSubmitting ? 'Saving...' : 'Add Payment'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <ModalErrorBanner message={errorMessage} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Actor Name" required error={fieldErrors.actorName}>
            <ActorAutocomplete
              value={form.actorName}
              disabled={isSubmitting}
              placeholder="Select or enter actor name"
              suggestions={actorSuggestions}
              onChange={(val) => {
                onClearFieldError('actorName')
                onChange((prev) => ({ ...prev, actorName: val }))
              }}
            />
          </FormField>

          <FormField label="Payment Type" required>
            <AppSelect
              value={form.paymentType}
              disabled={isSubmitting}
              ariaLabel="Payment Type"
              onChange={(value) =>
                onChange((prev) => ({
                  ...prev,
                  paymentType: value as ActorPaymentType,
                }))
              }
              options={[
                { value: 'batta', label: 'Batta (daily allowance)' },
                { value: 'remuneration', label: 'Remuneration (contract payment)' },
              ]}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Amount" required error={fieldErrors.amount}>
            <input
              type="number"
              min="1"
              step="0.01"
              value={form.amount > 0 ? form.amount : ''}
              disabled={isSubmitting}
              placeholder="e.g. 5000"
              onChange={(e) => {
                onClearFieldError('amount')
                onChange((prev) => ({
                  ...prev,
                  amount: e.target.value ? Number(e.target.value) : 0,
                }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Payment Date" required error={fieldErrors.paymentDate}>
            <input
              type="date"
              value={form.paymentDate}
              disabled={isSubmitting}
              onChange={(e) => {
                onClearFieldError('paymentDate')
                onChange((prev) => ({ ...prev, paymentDate: e.target.value }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>
      </div>
    </AppModal>
  )
}

export function UploadLookTestModal({
  open,
  projectId,
  form,
  actorSuggestions,
  characterSuggestions,
  isSubmitting,
  errorMessage,
  fieldErrors,
  onClearFieldError,
  onChange,
  onClose,
  onSubmit,
}: {
  open: boolean
  projectId: string | null
  form: LookTestFormState
  actorSuggestions: AutocompleteSuggestion[]
  characterSuggestions: AutocompleteSuggestion[]
  isSubmitting: boolean
  errorMessage: string | null
  fieldErrors: Partial<Record<'actorName' | 'image', string>>
  onClearFieldError: (field: 'actorName' | 'image') => void
  onChange: (updater: (prev: LookTestFormState) => LookTestFormState) => void
  onClose: () => void
  onSubmit: () => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Look Continuity"
      title="Upload Look Test"
      subtitle="Save a hair, makeup, and wardrobe look reference for an actor."
      isSubmitting={isSubmitting}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className={FORM_BTN_SECONDARY}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting}
            className={FORM_BTN_PRIMARY}
          >
            {isSubmitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : null}
            <span>{isSubmitting ? 'Uploading...' : 'Upload Look Test'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <ModalErrorBanner message={errorMessage} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Actor Name" required error={fieldErrors.actorName}>
            <ActorAutocomplete
              value={form.actorName}
              disabled={isSubmitting}
              placeholder="Type or select actor"
              suggestions={actorSuggestions}
              onChange={(val) => {
                onClearFieldError('actorName')
                onChange((prev) => ({ ...prev, actorName: val }))
              }}
              onSelectSuggestion={(item) => {
                onClearFieldError('actorName')
                onChange((prev) => ({
                  ...prev,
                  actorName: item.name,
                  characterName: prev.characterName || item.secondary || '',
                }))
              }}
            />
          </FormField>

          <FormField label="Character Name" hint="Optional">
            <ActorAutocomplete
              value={form.characterName}
              disabled={isSubmitting}
              placeholder="Character role"
              suggestions={characterSuggestions}
              onChange={(val) => onChange((prev) => ({ ...prev, characterName: val }))}
            />
          </FormField>
        </div>

        <FormField label="Look Test Photo" required error={fieldErrors.image}>
          <FileUploadDropzone
            file={form.image}
            disabled={isSubmitting}
            onValidationError={() => onClearFieldError('image')}
            onChange={(file) => {
              onClearFieldError('image')
              onChange((prev) => ({ ...prev, image: file }))
            }}
          />
        </FormField>

        <FormField label="Linked Scene" hint="Optional screenplay link">
          <SceneSelect
            projectId={projectId}
            value={form.sceneId ?? null}
            sceneLabel={form.sceneLabel ?? ''}
            disabled={isSubmitting}
            placeholder="Select or type a scene..."
            onChange={(selection) =>
              onChange((prev) => ({
                ...prev,
                sceneId: selection.sceneId,
                sceneLabel: selection.sceneLabel || selection.sceneNumber,
              }))
            }
          />
        </FormField>

        <FormField label="Look Notes" hint="Optional">
          <textarea
            value={form.notes}
            disabled={isSubmitting}
            placeholder="Makeup notes, facial hair continuity, lighting references..."
            onChange={(e) => onChange((prev) => ({ ...prev, notes: e.target.value }))}
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>
      </div>
    </AppModal>
  )
}
