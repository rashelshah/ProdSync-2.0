import { Loader2 } from 'lucide-react'
import { ActorAutocomplete, type AutocompleteSuggestion } from '@/components/shared/ActorAutocomplete'
import { AppModal, FormField } from '@/components/shared/AppModal'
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
  WardrobeAccessoryCategory,
  WardrobeAccessoryItem,
  WardrobeAccessoryStatus,
  WardrobeInventoryItem,
  WardrobeInventoryStatus,
  WardrobeLaundryBatch,
  WardrobeLaundryStatus,
} from '@/modules/wardrobe/types'

export interface ContinuityFormState {
  sceneNumber: string
  sceneId?: string | null
  characterName: string
  actorName: string
  notes: string
  image: File | null
  images: File[]
}

export interface InventoryFormState {
  costumeName: string
  characterName: string
  actorName: string
  status: WardrobeInventoryStatus
  lastUsedScene: string
  sceneId?: string | null
}

export interface LaundryFormState {
  items: string
  vendorName: string
  sentDate: string
  expectedReturnDate: string
  status: WardrobeLaundryStatus
}

export interface AccessoryFormState {
  itemName: string
  category: WardrobeAccessoryCategory
  assignedCharacter: string
  status: WardrobeAccessoryStatus
}

function ModalErrorBanner({ message }: { message: string | null }) {
  if (!message) return null
  return (
    <div className="border-l-2 border-red-500 bg-red-500/10 px-3 py-2 text-[12.5px] font-medium text-red-500 dark:text-red-400">
      {message}
    </div>
  )
}

export function UploadContinuityModal({
  open,
  projectId,
  form,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
  actorSuggestions,
  characterSuggestions,
  fieldErrors,
  onClearFieldError,
}: {
  open: boolean
  projectId: string | null
  form: ContinuityFormState
  onChange: (updater: (prev: ContinuityFormState) => ContinuityFormState) => void
  onSubmit: () => void
  onClose: () => void
  isSubmitting: boolean
  errorMessage: string | null
  actorSuggestions: AutocompleteSuggestion[]
  characterSuggestions: AutocompleteSuggestion[]
  fieldErrors: Partial<Record<'sceneNumber' | 'characterName' | 'image', string>>
  onClearFieldError: (field: 'sceneNumber' | 'characterName' | 'image') => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Continuity"
      title="Upload Continuity Log"
      subtitle="Attach a reference still with scene and character tags."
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
            <span>{isSubmitting ? 'Uploading...' : 'Upload Log'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <ModalErrorBanner message={errorMessage} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Scene" required error={fieldErrors.sceneNumber}>
            <SceneSelect
              projectId={projectId}
              value={form.sceneId ?? null}
              sceneLabel={form.sceneNumber}
              disabled={isSubmitting}
              placeholder="Select scene or type (e.g. SC 04)..."
              onChange={(selection) => {
                onClearFieldError('sceneNumber')
                onChange((prev) => ({
                  ...prev,
                  sceneId: selection.sceneId,
                  sceneNumber: selection.sceneNumber || selection.sceneLabel,
                }))
              }}
            />
          </FormField>

          <FormField label="Character Name" required error={fieldErrors.characterName}>
            <ActorAutocomplete
              value={form.characterName}
              disabled={isSubmitting}
              placeholder="e.g. Detective John"
              suggestions={characterSuggestions}
              onChange={(val) => {
                onClearFieldError('characterName')
                onChange((prev) => ({ ...prev, characterName: val }))
              }}
              onSelectSuggestion={(item) => {
                onClearFieldError('characterName')
                onChange((prev) => ({
                  ...prev,
                  characterName: item.name,
                  actorName: prev.actorName || item.secondary || '',
                }))
              }}
            />
          </FormField>
        </div>

        <FormField label="Actor Name" hint="Optional">
          <ActorAutocomplete
            value={form.actorName}
            disabled={isSubmitting}
            placeholder="Select or enter actor name"
            suggestions={actorSuggestions}
            onChange={(val) => onChange((prev) => ({ ...prev, actorName: val }))}
            onSelectSuggestion={(item) => {
              onChange((prev) => ({
                ...prev,
                actorName: item.name,
                characterName: prev.characterName || item.secondary || '',
              }))
            }}
          />
        </FormField>

        <FormField label="Continuity Photo" required error={fieldErrors.image}>
          <FileUploadDropzone
            file={form.image}
            files={form.images}
            multiple
            maxFiles={5}
            disabled={isSubmitting}
            onValidationError={() => onClearFieldError('image')}
            onFilesChange={(files) => {
              onClearFieldError('image')
              onChange((prev) => ({ ...prev, images: files, image: files[0] ?? null }))
            }}
            onChange={(file) => {
              onClearFieldError('image')
              onChange((prev) => ({ ...prev, image: file }))
            }}
          />
        </FormField>

        <FormField label="Notes" hint="Optional">
          <textarea
            value={form.notes}
            disabled={isSubmitting}
            placeholder="Hair, makeup, or costume breakdown notes for this shot..."
            onChange={(e) => onChange((prev) => ({ ...prev, notes: e.target.value }))}
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>
      </div>
    </AppModal>
  )
}

export function AddCostumeModal({
  open,
  projectId,
  form,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
  actorSuggestions,
  characterSuggestions,
  fieldErrors,
  onClearFieldError,
}: {
  open: boolean
  projectId: string | null
  form: InventoryFormState
  onChange: (updater: (prev: InventoryFormState) => InventoryFormState) => void
  onSubmit: () => void
  onClose: () => void
  isSubmitting: boolean
  errorMessage: string | null
  actorSuggestions: AutocompleteSuggestion[]
  characterSuggestions: AutocompleteSuggestion[]
  fieldErrors: Partial<Record<'costumeName', string>>
  onClearFieldError: (field: 'costumeName') => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Costume Inventory"
      title="Add Costume"
      subtitle="Register a costume piece with scene readiness status."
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
            <span>{isSubmitting ? 'Saving...' : 'Add Costume'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <ModalErrorBanner message={errorMessage} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Costume Name" required error={fieldErrors.costumeName}>
            <input
              type="text"
              value={form.costumeName}
              disabled={isSubmitting}
              placeholder="e.g. Velvet blazer"
              onChange={(e) => {
                onClearFieldError('costumeName')
                onChange((prev) => ({ ...prev, costumeName: e.target.value }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Status" required>
            <AppSelect
              value={form.status}
              disabled={isSubmitting}
              ariaLabel="Costume status"
              onChange={(value) =>
                onChange((prev) => ({ ...prev, status: value as WardrobeInventoryStatus }))
              }
              options={[
                { value: 'in_storage', label: 'In Storage (Ready)' },
                { value: 'on_set', label: 'On Set (In Use)' },
                { value: 'in_laundry', label: 'In Laundry' },
                { value: 'missing', label: 'Missing' },
              ]}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Character Name" hint="Optional">
            <ActorAutocomplete
              value={form.characterName}
              disabled={isSubmitting}
              placeholder="Character name"
              suggestions={characterSuggestions}
              onChange={(val) => onChange((prev) => ({ ...prev, characterName: val }))}
              onSelectSuggestion={(item) =>
                onChange((prev) => ({
                  ...prev,
                  characterName: item.name,
                  actorName: prev.actorName || item.secondary || '',
                }))
              }
            />
          </FormField>

          <FormField label="Actor Name" hint="Optional">
            <ActorAutocomplete
              value={form.actorName}
              disabled={isSubmitting}
              placeholder="Actor name"
              suggestions={actorSuggestions}
              onChange={(val) => onChange((prev) => ({ ...prev, actorName: val }))}
            />
          </FormField>
        </div>

        <FormField label="Last Used Scene" hint="Tracks scene readiness">
          <SceneSelect
            projectId={projectId}
            value={form.sceneId ?? null}
            sceneLabel={form.lastUsedScene}
            disabled={isSubmitting}
            placeholder="Select or enter scene..."
            onChange={(selection) =>
              onChange((prev) => ({
                ...prev,
                sceneId: selection.sceneId,
                lastUsedScene: selection.sceneNumber || selection.sceneLabel,
              }))
            }
          />
        </FormField>
      </div>
    </AppModal>
  )
}

export function EditCostumeModal({
  target,
  projectId,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
}: {
  target: WardrobeInventoryItem | null
  projectId: string | null
  onChange: (next: WardrobeInventoryItem | null) => void
  onSubmit: () => void
  onClose: () => void
  isSubmitting: boolean
  errorMessage: string | null
}) {
  return (
    <AppModal
      open={Boolean(target)}
      onClose={onClose}
      kicker="Costume Inventory"
      title={target ? `Update ${target.costumeName}` : 'Update Costume'}
      subtitle="Adjust current status or assign a scene check."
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
            <span>{isSubmitting ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </>
      }
    >
      {target ? (
        <div className="space-y-4">
          <ModalErrorBanner message={errorMessage} />
          <FormField label="Status" required>
            <AppSelect
              value={target.status}
              disabled={isSubmitting}
              ariaLabel="Costume status"
              onChange={(value) =>
                onChange({ ...target, status: value as WardrobeInventoryStatus })
              }
              options={[
                { value: 'in_storage', label: 'In Storage (Ready)' },
                { value: 'on_set', label: 'On Set (In Use)' },
                { value: 'in_laundry', label: 'In Laundry' },
                { value: 'missing', label: 'Missing' },
              ]}
            />
          </FormField>

          <FormField label="Last Used Scene">
            <SceneSelect
              projectId={projectId}
              value={target.sceneId ?? null}
              sceneLabel={target.lastUsedScene ?? ''}
              disabled={isSubmitting}
              placeholder="Select or enter scene..."
              onChange={(selection) =>
                onChange({
                  ...target,
                  sceneId: selection.sceneId,
                  lastUsedScene: (selection.sceneNumber || selection.sceneLabel) || null,
                })
              }
            />
          </FormField>
        </div>
      ) : null}
    </AppModal>
  )
}

export function CreateLaundryBatchModal({
  open,
  form,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
  fieldErrors,
  onClearFieldError,
}: {
  open: boolean
  form: LaundryFormState
  onChange: (updater: (prev: LaundryFormState) => LaundryFormState) => void
  onSubmit: () => void
  onClose: () => void
  isSubmitting: boolean
  errorMessage: string | null
  fieldErrors: Partial<Record<'items' | 'vendorName' | 'expectedReturnDate', string>>
  onClearFieldError: (field: 'items' | 'vendorName' | 'expectedReturnDate') => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="Laundry Batches"
      title="New Laundry Batch"
      subtitle="Log costumes dispatched for dry cleaning or pressing."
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
            <span>{isSubmitting ? 'Creating...' : 'Create Batch'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <ModalErrorBanner message={errorMessage} />
        <FormField label="Costume Items" required hint="Comma or line separated" error={fieldErrors.items}>
          <textarea
            value={form.items}
            disabled={isSubmitting}
            placeholder="e.g. Trench coat, White linen shirt, Stunt vest"
            onChange={(e) => {
              onClearFieldError('items')
              onChange((prev) => ({ ...prev, items: e.target.value }))
            }}
            className={FORM_TEXTAREA_CLASS}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Vendor Name" required error={fieldErrors.vendorName}>
            <input
              type="text"
              value={form.vendorName}
              disabled={isSubmitting}
              placeholder="e.g. Studio Express Cleaners"
              onChange={(e) => {
                onClearFieldError('vendorName')
                onChange((prev) => ({ ...prev, vendorName: e.target.value }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Initial Status" required>
            <AppSelect
              value={form.status}
              disabled={isSubmitting}
              ariaLabel="Initial laundry status"
              onChange={(value) =>
                onChange((prev) => ({ ...prev, status: value as WardrobeLaundryStatus }))
              }
              options={[
                { value: 'sent', label: 'Sent' },
                { value: 'in_cleaning', label: 'In Cleaning' },
                { value: 'returned', label: 'Returned' },
                { value: 'delayed', label: 'Delayed' },
              ]}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Sent Date" required>
            <input
              type="date"
              value={form.sentDate}
              disabled={isSubmitting}
              onChange={(e) => onChange((prev) => ({ ...prev, sentDate: e.target.value }))}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Expected Return Date" required error={fieldErrors.expectedReturnDate}>
            <input
              type="date"
              value={form.expectedReturnDate}
              disabled={isSubmitting}
              onChange={(e) => {
                onClearFieldError('expectedReturnDate')
                onChange((prev) => ({ ...prev, expectedReturnDate: e.target.value }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>
      </div>
    </AppModal>
  )
}

export function EditLaundryBatchModal({
  target,
  defaultReturnDate,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
}: {
  target: WardrobeLaundryBatch | null
  defaultReturnDate: string
  onChange: (next: WardrobeLaundryBatch | null) => void
  onSubmit: () => void
  onClose: () => void
  isSubmitting: boolean
  errorMessage: string | null
}) {
  return (
    <AppModal
      open={Boolean(target)}
      onClose={onClose}
      kicker="Laundry Batches"
      title={target ? `Update Batch ${target.batchId}` : 'Update Laundry Batch'}
      subtitle="Update batch turnaround state or return date."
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
            <span>{isSubmitting ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </>
      }
    >
      {target ? (
        <div className="space-y-4">
          <ModalErrorBanner message={errorMessage} />
          <FormField label="Batch Status" required>
            <AppSelect
              value={target.status}
              disabled={isSubmitting}
              ariaLabel="Batch status"
              onChange={(value) =>
                onChange({ ...target, status: value as WardrobeLaundryStatus })
              }
              options={[
                { value: 'sent', label: 'Sent' },
                { value: 'in_cleaning', label: 'In Cleaning' },
                { value: 'returned', label: 'Returned' },
                { value: 'delayed', label: 'Delayed' },
              ]}
            />
          </FormField>

          <FormField label="Actual Return Date">
            <input
              type="date"
              value={target.actualReturnDate ?? defaultReturnDate}
              disabled={isSubmitting}
              onChange={(e) => onChange({ ...target, actualReturnDate: e.target.value })}
              className={FORM_INPUT_CLASS}
            />
          </FormField>
        </div>
      ) : null}
    </AppModal>
  )
}

export function CreateAccessoryModal({
  open,
  form,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
  characterSuggestions,
  fieldErrors,
  onClearFieldError,
}: {
  open: boolean
  form: AccessoryFormState
  onChange: (updater: (prev: AccessoryFormState) => AccessoryFormState) => void
  onSubmit: () => void
  onClose: () => void
  isSubmitting: boolean
  errorMessage: string | null
  characterSuggestions: AutocompleteSuggestion[]
  fieldErrors: Partial<Record<'itemName', string>>
  onClearFieldError: (field: 'itemName') => void
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="High-Value Accessories"
      title="Log Accessory"
      subtitle="Register jewellery, watches, or hero props under safe custody tracking."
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
            <span>{isSubmitting ? 'Saving...' : 'Log Accessory'}</span>
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <ModalErrorBanner message={errorMessage} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Accessory Name" required error={fieldErrors.itemName}>
            <input
              type="text"
              value={form.itemName}
              disabled={isSubmitting}
              placeholder="e.g. Vintage Watch #82"
              onChange={(e) => {
                onClearFieldError('itemName')
                onChange((prev) => ({ ...prev, itemName: e.target.value }))
              }}
              className={FORM_INPUT_CLASS}
            />
          </FormField>

          <FormField label="Category" required>
            <AppSelect
              value={form.category}
              disabled={isSubmitting}
              ariaLabel="Accessory category"
              onChange={(value) =>
                onChange((prev) => ({
                  ...prev,
                  category: value as WardrobeAccessoryCategory,
                }))
              }
              options={[
                { value: 'jewellery', label: 'Jewellery' },
                { value: 'accessory', label: 'Accessory' },
              ]}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <FormField label="Assigned Character" hint="Optional">
            <ActorAutocomplete
              value={form.assignedCharacter}
              disabled={isSubmitting}
              placeholder="Character name"
              suggestions={characterSuggestions}
              onChange={(val) => onChange((prev) => ({ ...prev, assignedCharacter: val }))}
            />
          </FormField>

          <FormField label="Custody Status" required>
            <AppSelect
              value={form.status}
              disabled={isSubmitting}
              ariaLabel="Custody status"
              onChange={(value) =>
                onChange((prev) => ({ ...prev, status: value as WardrobeAccessoryStatus }))
              }
              options={[
                { value: 'in_safe', label: 'In Safe' },
                { value: 'on_set', label: 'Checked Out to Set' },
                { value: 'in_use', label: 'In Use' },
                { value: 'missing', label: 'Missing' },
              ]}
            />
          </FormField>
        </div>
      </div>
    </AppModal>
  )
}

export function EditAccessoryModal({
  target,
  onChange,
  onSubmit,
  onClose,
  isSubmitting,
  errorMessage,
  characterSuggestions,
}: {
  target: WardrobeAccessoryItem | null
  onChange: (next: WardrobeAccessoryItem | null) => void
  onSubmit: () => void
  onClose: () => void
  isSubmitting: boolean
  errorMessage: string | null
  characterSuggestions: AutocompleteSuggestion[]
}) {
  return (
    <AppModal
      open={Boolean(target)}
      onClose={onClose}
      kicker="High-Value Accessories"
      title={target ? `Update ${target.itemName}` : 'Update Accessory'}
      subtitle="Change custody status or assigned character."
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
            <span>{isSubmitting ? 'Saving...' : 'Save Changes'}</span>
          </button>
        </>
      }
    >
      {target ? (
        <div className="space-y-4">
          <ModalErrorBanner message={errorMessage} />
          <FormField label="Custody Status" required>
            <AppSelect
              value={target.status}
              disabled={isSubmitting}
              ariaLabel="Custody status"
              onChange={(value) =>
                onChange({ ...target, status: value as WardrobeAccessoryStatus })
              }
              options={[
                { value: 'in_safe', label: 'In Safe' },
                { value: 'on_set', label: 'Checked Out to Set' },
                { value: 'in_use', label: 'In Use' },
                { value: 'missing', label: 'Missing' },
              ]}
            />
          </FormField>

          <FormField label="Assigned Character">
            <ActorAutocomplete
              value={target.assignedCharacter ?? ''}
              disabled={isSubmitting}
              placeholder="Character name"
              suggestions={characterSuggestions}
              onChange={(val) => onChange({ ...target, assignedCharacter: val || null })}
            />
          </FormField>
        </div>
      ) : null}
    </AppModal>
  )
}
