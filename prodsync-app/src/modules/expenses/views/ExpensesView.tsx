import { useMemo, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { AlertTriangle, Hammer, Package, Plus, Receipt } from 'lucide-react'
import { ActionFeedbackToast } from '@/components/shared/ActionFeedbackToast'
import { AppSelect } from '@/components/shared/AppSelect'
import {
  OpenKpiStrip,
  OperationalAlertBanner,
  type OpenKpiItem,
} from '@/components/shared/DepartmentCanvas'
import { ModuleTabs } from '@/components/shared/ModuleTabs'
import { PageHeader } from '@/components/shared/PageHeader'
import { SceneSelect } from '@/components/shared/SceneSelect'
import { ScreenplayFilterBanner } from '@/components/shared/ScreenplayFilterBanner'
import { Surface } from '@/components/shared/Surface'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { invalidateProjectData } from '@/context/project-sync'
import { useProjectUser } from '@/features/projects/useProjectUser'
import {
  canApproveArtExpense,
  canCreateArtExpense,
  canDeleteArtExpense,
  canDeleteArtProps,
  canManageArtProps,
  canManageArtSets,
  canViewArtBudget,
  isArtDirector,
} from '@/features/auth/role-capabilities'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { useDepartmentBudget } from '@/hooks/useDepartmentBudget'
import {
  ArtAlertsTab,
  ArtExpensesTab,
  ArtPropsTab,
  ArtSetsTab,
  type ArtTabId,
} from '@/modules/expenses/components/ArtWorkspaceTabs'
import { useArtData } from '@/modules/expenses/hooks/useArtData'
import type {
  ArtExpense,
  ArtExpenseCategory,
  ArtProp,
  ArtPropSourcingType,
  ArtPropStatus,
  ArtSet,
  ArtSetStatus,
} from '@/modules/expenses/types'
import { artService } from '@/services/art.service'
import { approvalsService } from '@/services/approvals.service'
import { formatCurrency } from '@/utils'

const emptyExpenseForm = {
  description: '',
  category: 'construction' as ArtExpenseCategory,
  quantity: '1',
  amount: '',
  sceneId: null as string | null,
  sceneLabel: '',
  receipt: null as File | null,
}

const emptyPropForm = {
  propName: '',
  category: '',
  sourcingType: 'sourced' as ArtPropSourcingType,
  status: 'in_storage' as ArtPropStatus,
  vendorName: '',
  returnDueDate: '',
}

const emptySetForm = {
  setName: '',
  estimatedCost: '',
  actualCost: '',
  status: 'planned' as ArtSetStatus,
  progressPercentage: '0',
  sceneId: null as string | null,
  sceneLabel: '',
}

function parseNonNegativeNumber(value: string, fieldLabel: string) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${fieldLabel} must be a valid non-negative number.`)
  }

  return parsed
}

function parsePositiveInteger(value: string, fieldLabel: string) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${fieldLabel} must be a whole number greater than 0.`)
  }

  return parsed
}

function parseProgress(value: string) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100) {
    throw new Error('Progress must be a whole number between 0 and 100.')
  }

  return parsed
}

function ModalShell({
  open,
  title,
  kicker,
  description,
  isSubmitting,
  onClose,
  children,
  primaryLabel,
  onSubmit,
}: {
  open: boolean
  title: string
  kicker: string
  description: string
  isSubmitting: boolean
  onClose: () => void
  children: ReactNode
  primaryLabel: string
  onSubmit: () => void
}) {
  if (!open) {
    return null
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-sm pt-safe">
      <Surface variant="table" padding="none" className="w-full max-w-lg rounded-xl border border-zinc-200 p-5 shadow-xl dark:border-zinc-800 flex flex-col max-h-[88vh]">
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200/80 pb-3 dark:border-zinc-800 shrink-0">
          <div>
            <p className="section-kicker">{kicker}</p>
            <h2 className="section-title mt-0.5">{title}</h2>
            <p className="mt-1 text-[13px] text-zinc-500 dark:text-zinc-400">{description}</p>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost h-8 px-2.5 text-xs">
            Close
          </button>
        </div>

        <div className="mt-4 flex-1 overflow-y-auto pr-1 break-words settings-scrollbar">{children}</div>

        <div className="mt-4 flex justify-end gap-2.5 border-t border-zinc-200/80 pt-3 dark:border-zinc-800 shrink-0">
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost">
            Cancel
          </button>
          <button onClick={onSubmit} disabled={isSubmitting} className="btn-primary disabled:opacity-60">
            {isSubmitting ? 'Saving...' : primaryLabel}
          </button>
        </div>
      </Surface>
    </div>
  )
}

function ModalField({
  label,
  children,
  className,
}: {
  label: string
  children: ReactNode
  className?: string
}) {
  return (
    <label className={className}>
      <span className="mb-2 block text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500 dark:text-zinc-400">
        {label}
      </span>
      {children}
    </label>
  )
}

function ModalTextInput({
  value,
  onChange,
  placeholder,
  disabled,
  inputMode,
  type = 'text',
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  disabled: boolean
  inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode']
  type?: InputHTMLAttributes<HTMLInputElement>['type']
}) {
  return (
    <div className="project-modal-input-shell">
      <input
        value={value}
        onChange={event => onChange(event.target.value)}
        className="project-modal-input"
        placeholder={placeholder}
        disabled={disabled}
        inputMode={inputMode}
        type={type}
      />
    </div>
  )
}

function ExpenseModal({
  open,
  projectId,
  form,
  isSubmitting,
  onClose,
  onSubmit,
  onTextChange,
  onSceneChange,
  onReceiptChange,
  onPreviewReceipt,
}: {
  open: boolean
  projectId: string | null
  form: typeof emptyExpenseForm
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onTextChange: (field: 'description' | 'category' | 'quantity' | 'amount', value: string) => void
  onSceneChange: (selection: { sceneId: string | null; sceneLabel: string }) => void
  onReceiptChange: (file: File | null) => void
  onPreviewReceipt: () => void
}) {
  return (
    <ModalShell
      open={open}
      kicker="Petty Cash"
      title="Add Expense"
      description="Capture a petty cash expense, upload the receipt, and store OCR validation output."
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel="Save Expense"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <ModalField label="Description" className="sm:col-span-2">
          <ModalTextInput
            value={form.description}
            onChange={value => onTextChange('description', value)}
            placeholder="Vendor or item name"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Category">
          <AppSelect
            value={form.category}
            onChange={value => onTextChange('category', value)}
            disabled={isSubmitting}
            ariaLabel="Expense category"
            options={[
              { value: 'construction', label: 'Construction' },
              { value: 'props', label: 'Props' },
              { value: 'materials', label: 'Materials' },
              { value: 'misc', label: 'Misc' },
            ]}
          />
        </ModalField>

        <ModalField label="Amount">
          <ModalTextInput
            value={form.amount}
            onChange={value => onTextChange('amount', value)}
            placeholder="0"
            disabled={isSubmitting}
            inputMode="decimal"
          />
        </ModalField>

        <ModalField label="Quantity">
          <ModalTextInput
            value={form.quantity}
            onChange={value => onTextChange('quantity', value)}
            placeholder="1"
            disabled={isSubmitting}
            inputMode="numeric"
          />
        </ModalField>

        <ModalField label="Linked Scene" className="sm:col-span-2">
          <SceneSelect
            projectId={projectId}
            value={form.sceneId}
            sceneLabel={form.sceneLabel}
            disabled={isSubmitting}
            placeholder="Select or type a scene..."
            onChange={(selection) =>
              onSceneChange({
                sceneId: selection.sceneId,
                sceneLabel: selection.sceneLabel || selection.sceneNumber,
              })
            }
          />
        </ModalField>

        <ModalField label="Receipt" className="sm:col-span-2">
          <div className="project-modal-input-shell">
            <input
              type="file"
              accept="image/*,.pdf"
              onChange={event => onReceiptChange(event.target.files?.[0] ?? null)}
              className="project-modal-input file:mr-3 file:border-0 file:bg-transparent file:text-[11px] file:font-semibold file:uppercase file:tracking-[0.14em]"
              disabled={isSubmitting}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {form.receipt ? `Selected: ${form.receipt.name}` : 'Optional, but missing receipts will appear in alerts.'}
            </p>
            {form.receipt && (
              <button type="button" onClick={onPreviewReceipt} className="text-[11px] font-semibold uppercase tracking-[0.12em] text-brand-600 hover:text-brand-500 dark:text-brand-400">
                Preview
              </button>
            )}
          </div>
        </ModalField>
      </div>
    </ModalShell>
  )
}

function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  isSubmitting,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  isSubmitting: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  if (!open) {
    return null
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 backdrop-blur-sm">
      <Surface variant="table" padding="lg" className="w-full max-w-md border border-zinc-200 shadow-2xl dark:border-zinc-800">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="section-kicker">Confirmation</p>
            <h2 className="section-title">{title}</h2>
            <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">{message}</p>
          </div>
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost px-3 py-2 text-[10px]">
            Close
          </button>
        </div>

        <div className="mt-6 flex justify-end gap-3">
          <button onClick={onClose} disabled={isSubmitting} className="btn-ghost">
            Cancel
          </button>
          <button onClick={onConfirm} disabled={isSubmitting} className="rounded-full bg-red-500 px-5 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white transition hover:bg-red-400 disabled:opacity-60">
            {isSubmitting ? 'Removing...' : confirmLabel}
          </button>
        </div>
      </Surface>
    </div>
  )
}

function ReceiptPreviewModal({
  open,
  title,
  previewUrl,
  fileName,
  onClose,
}: {
  open: boolean
  title: string
  previewUrl: string | null
  fileName: string | null
  onClose: () => void
}) {
  if (!open || !previewUrl) {
    return null
  }

  const isPdf = (fileName ?? previewUrl).toLowerCase().endsWith('.pdf')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-sm">
      <Surface variant="table" padding="lg" className="w-full max-w-4xl border border-zinc-200 shadow-2xl dark:border-zinc-800">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="section-kicker">Receipt Preview</p>
            <h2 className="section-title">{title}</h2>
            {fileName && <p className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">{fileName}</p>}
          </div>
          <button onClick={onClose} className="btn-ghost px-3 py-2 text-[10px]">
            Close
          </button>
        </div>

        <div className="mt-6 overflow-hidden rounded-3xl border border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950">
          {isPdf ? (
            <iframe src={previewUrl} title={title} className="h-[70vh] w-full" />
          ) : (
            <img src={previewUrl} alt={title} className="max-h-[70vh] w-full object-contain" />
          )}
        </div>
      </Surface>
    </div>
  )
}

function PropModal({
  open,
  mode,
  form,
  selectedProp,
  isSubmitting,
  onClose,
  onSubmit,
  onChange,
}: {
  open: boolean
  mode: 'create' | 'edit'
  form: typeof emptyPropForm
  selectedProp: ArtProp | null
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onChange: (field: keyof typeof emptyPropForm, value: string) => void
}) {
  return (
    <ModalShell
      open={open}
      kicker="Props"
      title={mode === 'edit' ? 'Update Prop' : 'Add Prop'}
      description="Track sourced and hired props through storage, on-set use, return, or missing status."
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel={mode === 'edit' ? 'Save Changes' : 'Add Prop'}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {mode === 'edit' && selectedProp ? (
          <div className="sm:col-span-2 rounded-3xl border border-zinc-200 bg-zinc-50 px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">{selectedProp.propName}</p>
            <p className="mt-1 text-xs uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
              {selectedProp.category} | {selectedProp.sourcingType}
            </p>
          </div>
        ) : (
          <>
            <ModalField label="Prop Name" className="sm:col-span-2">
              <ModalTextInput
                value={form.propName}
                onChange={value => onChange('propName', value)}
                placeholder="Dining table hero prop"
                disabled={isSubmitting}
              />
            </ModalField>

            <ModalField label="Category">
              <ModalTextInput
                value={form.category}
                onChange={value => onChange('category', value)}
                placeholder="Furniture"
                disabled={isSubmitting}
              />
            </ModalField>

            <ModalField label="Sourcing Type">
              <AppSelect
                value={form.sourcingType}
                onChange={value => onChange('sourcingType', value)}
                disabled={isSubmitting}
                ariaLabel="Sourcing Type"
                options={[
                  { value: 'sourced', label: 'Sourced' },
                  { value: 'hired', label: 'Hired' },
                ]}
              />
            </ModalField>
          </>
        )}

        <ModalField label="Status">
          <AppSelect
            value={form.status}
            onChange={value => onChange('status', value)}
            disabled={isSubmitting}
            ariaLabel="Prop status"
            options={[
              { value: 'in_storage', label: 'In Storage' },
              { value: 'in_use', label: 'In Use' },
              { value: 'returned', label: 'Returned' },
              { value: 'missing', label: 'Missing' },
            ]}
          />
        </ModalField>

        <ModalField label="Vendor">
          <ModalTextInput
            value={form.vendorName}
            onChange={value => onChange('vendorName', value)}
            placeholder="Optional vendor"
            disabled={isSubmitting}
          />
        </ModalField>

        <ModalField label="Return Due Date" className="sm:col-span-2">
          <ModalTextInput
            value={form.returnDueDate}
            onChange={value => onChange('returnDueDate', value)}
            placeholder=""
            disabled={isSubmitting}
            type="date"
          />
        </ModalField>
      </div>
    </ModalShell>
  )
}

function SetModal({
  open,
  projectId,
  mode,
  form,
  selectedSet,
  isSubmitting,
  onClose,
  onSubmit,
  onChange,
  onSceneChange,
}: {
  open: boolean
  projectId: string | null
  mode: 'create' | 'edit'
  form: typeof emptySetForm
  selectedSet: ArtSet | null
  isSubmitting: boolean
  onClose: () => void
  onSubmit: () => void
  onChange: (field: keyof typeof emptySetForm, value: string) => void
  onSceneChange: (selection: { sceneId: string | null; sceneLabel: string }) => void
}) {
  return (
    <ModalShell
      open={open}
      kicker="Set Builds"
      title={mode === 'edit' ? 'Update Set Construction' : 'Create Set Entry'}
      description="Track estimated cost, actual spend, and build progress for the art department."
      isSubmitting={isSubmitting}
      onClose={onClose}
      onSubmit={onSubmit}
      primaryLabel={mode === 'edit' ? 'Save Changes' : 'Create Set'}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {mode === 'edit' && selectedSet ? (
          <div className="sm:col-span-2 rounded-3xl border border-zinc-200 bg-zinc-50 px-4 py-4 dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">{selectedSet.setName}</p>
            <p className="mt-1 text-xs uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
              Current progress {selectedSet.progressPercentage}%
            </p>
          </div>
        ) : (
          <ModalField label="Set Name" className="sm:col-span-2">
            <ModalTextInput
              value={form.setName}
              onChange={value => onChange('setName', value)}
              placeholder="Living room build"
              disabled={isSubmitting}
            />
          </ModalField>
        )}

        <ModalField label="Estimated Cost">
          <ModalTextInput
            value={form.estimatedCost}
            onChange={value => onChange('estimatedCost', value)}
            placeholder="0"
            disabled={isSubmitting}
            inputMode="decimal"
          />
        </ModalField>

        <ModalField label="Actual Cost">
          <ModalTextInput
            value={form.actualCost}
            onChange={value => onChange('actualCost', value)}
            placeholder="0"
            disabled={isSubmitting}
            inputMode="decimal"
          />
        </ModalField>

        <ModalField label="Status">
          <AppSelect
            value={form.status}
            onChange={value => onChange('status', value)}
            disabled={isSubmitting}
            ariaLabel="Set status"
            options={[
              { value: 'planned', label: 'Planned' },
              { value: 'in_progress', label: 'In Progress' },
              { value: 'completed', label: 'Completed' },
            ]}
          />
        </ModalField>

        <ModalField label="Progress %">
          <ModalTextInput
            value={form.progressPercentage}
            onChange={value => onChange('progressPercentage', value)}
            placeholder="0"
            disabled={isSubmitting}
            inputMode="numeric"
          />
        </ModalField>

        <ModalField label="Linked Scene" className="sm:col-span-2">
          <SceneSelect
            projectId={projectId}
            value={form.sceneId}
            sceneLabel={form.sceneLabel}
            disabled={isSubmitting}
            placeholder="Select or type a scene..."
            onChange={(selection) =>
              onSceneChange({
                sceneId: selection.sceneId,
                sceneLabel: selection.sceneLabel || selection.sceneNumber,
              })
            }
          />
        </ModalField>
      </div>
    </ModalShell>
  )
}

export function ExpensesView() {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlSceneId = searchParams.get('scene')
  const fromScreenplay = searchParams.get('from') === 'screenplay'
  const rawTab = searchParams.get('tab')
  const activeTab: ArtTabId =
    rawTab === 'expenses' || rawTab === 'props' || rawTab === 'sets' || rawTab === 'alerts'
      ? rawTab
      : 'expenses'
  const [highlightedExpenseId, setHighlightedExpenseId] = useState<string | null>(null)
  const [propFilterKey, setPropFilterKey] = useState<'all' | 'in_use' | 'in_storage' | 'overdue'>('all')
  const queryClient = useQueryClient()
  const user = useProjectUser()
  const { activeProjectId, activeProject, isLoadingProjectContext } = useResolvedProjectContext()
  const canCreateExpenses = canCreateArtExpense(user)
  const canRemoveExpenses = canDeleteArtExpense(user)
  const canManagePropsAccess = canManageArtProps(user)
  const canRemoveProps = canDeleteArtProps(user)
  const canManageSetsAccess = canManageArtSets(user)
  const canViewBudgetAccess = canViewArtBudget(user)
  const canApproveExpenseAsProducer = canApproveArtExpense(user)
  const canApproveExpenseAsArtDirector = isArtDirector(user)
  const { expenses, props, sets, budget, alerts, isLoading, isError } = useArtData(activeProjectId, { includeBudget: canViewBudgetAccess })
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null)
  const [expenseModalOpen, setExpenseModalOpen] = useState(false)
  const [expenseForm, setExpenseForm] = useState(emptyExpenseForm)
  const [propModalOpen, setPropModalOpen] = useState(false)
  const [propModalMode, setPropModalMode] = useState<'create' | 'edit'>('create')
  const [selectedProp, setSelectedProp] = useState<ArtProp | null>(null)
  const [propForm, setPropForm] = useState(emptyPropForm)
  const [setModalOpen, setSetModalOpen] = useState(false)
  const [setModalMode, setSetModalMode] = useState<'create' | 'edit'>('create')
  const [selectedSet, setSelectedSet] = useState<ArtSet | null>(null)
  const [setForm, setSetForm] = useState(emptySetForm)
  const [receiptPreview, setReceiptPreview] = useState<{
    title: string
    previewUrl: string | null
    fileName: string | null
    objectUrl?: string | null
  } | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string
    message: string
    confirmLabel: string
    action: (() => Promise<void>) | null
  } | null>(null)

  const createExpenseMutation = useMutation({ mutationFn: artService.createExpense })
  const approveExpenseMutation = useMutation({
    mutationFn: ({ projectId, approvalId }: { projectId: string; approvalId: string }) => approvalsService.approveItem(projectId, approvalId),
  })
  const denyExpenseMutation = useMutation({
    mutationFn: ({ projectId, approvalId }: { projectId: string; approvalId: string }) => approvalsService.rejectItem(projectId, approvalId),
  })
  const deleteExpenseMutation = useMutation({
    mutationFn: ({ projectId, id }: { projectId: string; id: string }) => artService.deleteExpense(projectId, id),
  })
  const createPropMutation = useMutation({ mutationFn: artService.createProp })
  const updatePropMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof artService.updateProp>[1] }) => artService.updateProp(id, input),
  })
  const deletePropMutation = useMutation({
    mutationFn: ({ projectId, id }: { projectId: string; id: string }) => artService.deleteProp(projectId, id),
  })
  const createSetMutation = useMutation({ mutationFn: artService.createSet })
  const updateSetMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: Parameters<typeof artService.updateSet>[1] }) => artService.updateSet(id, input),
  })

  const activeSets = sets.filter(set => set.status === 'in_progress').length
  const filteredExpenses = useMemo(
    () => (urlSceneId ? expenses.filter(item => item.sceneId === urlSceneId) : expenses),
    [expenses, urlSceneId],
  )
  const filteredSets = useMemo(
    () => (urlSceneId ? sets.filter(item => item.sceneId === urlSceneId) : sets),
    [sets, urlSceneId],
  )
  const missingReceipts = expenses.filter(expense => !expense.hasReceipt).length
  const overdueProps = props.filter(prop => prop.isOverdue || prop.status === 'missing').length

  const liveArtSpend = useMemo(() => {
    const nonDeniedExpensesTotal = expenses
      .filter(expense => expense.approvalStatus !== 'denied')
      .reduce((sum, expense) => sum + Number(expense.manualAmount ?? expense.amount ?? 0), 0)
    const completedSetsTotal = sets
      .filter(set => set.status === 'completed')
      .reduce((sum, set) => sum + Number(set.actualCost ?? 0), 0)
    return Math.max(budget?.usedBudget ?? 0, nonDeniedExpensesTotal + completedSetsTotal)
  }, [budget?.usedBudget, expenses, sets])

  const departmentBudget = useDepartmentBudget(activeProjectId, 'art', {
    liveUsedBudget: liveArtSpend,
    fallbackAllocatedBudget: budget?.allocatedBudget ?? 0,
  })

  const currency = activeProject?.currency ?? 'INR'
  const kpiItems: OpenKpiItem[] = [
    ...(canViewBudgetAccess
      ? [
          {
            id: 'art-spend',
            label: 'Art Spend',
            value: formatCurrency(departmentBudget.usedBudget, currency),
            subtext: `${expenses.length} logged ${expenses.length === 1 ? 'expense' : 'expenses'} · ${departmentBudget.utilizationPercent}% used`,
            tone: (missingReceipts > 0 ? 'warning' : 'default') as OpenKpiItem['tone'],
            progress: {
              percent: departmentBudget.utilizationPercent,
              isExceeded: departmentBudget.isExceeded,
            },
          },
          {
            id: 'remaining-budget',
            label: 'Remaining Budget',
            value: formatCurrency(departmentBudget.remainingBudget, currency),
            subtext: `of ${formatCurrency(departmentBudget.allocatedBudget, currency)} allocated`,
            tone: (departmentBudget.isExceeded ? 'critical' : 'default') as OpenKpiItem['tone'],
          },
        ]
      : [
          {
            id: 'expenses-logged',
            label: 'Expenses Logged',
            value: String(expenses.length),
            subtext: `${missingReceipts} missing ${missingReceipts === 1 ? 'receipt' : 'receipts'}`,
            tone: (missingReceipts > 0 ? 'warning' : 'default') as OpenKpiItem['tone'],
          },
        ]),
    {
      id: 'props-tracked',
      label: 'Props Tracked',
      value: String(props.length),
      subtext:
        overdueProps > 0
          ? `${overdueProps} overdue ${overdueProps === 1 ? 'return' : 'returns'}`
          : 'All returns on schedule',
      tone: overdueProps > 0 ? 'warning' : 'default',
    },
    {
      id: 'set-builds',
      label: 'Set Builds',
      value: String(sets.length),
      subtext: `${activeSets} active construction`,
      tone: 'default',
    },
  ]

  const alertBreakdown: string[] = []
  if (missingReceipts > 0) {
    alertBreakdown.push(`${missingReceipts} missing ${missingReceipts === 1 ? 'receipt' : 'receipts'}`)
  }
  if (overdueProps > 0) {
    alertBreakdown.push(`${overdueProps} overdue ${overdueProps === 1 ? 'return' : 'returns'}`)
  }
  const alertBannerSummary =
    alertBreakdown.length > 0
      ? `${alerts.length} operational ${alerts.length === 1 ? 'alert' : 'alerts'} · ${alertBreakdown.join(', ')}`
      : `${alerts.length} operational ${alerts.length === 1 ? 'alert' : 'alerts'} active`

  const tabs = [
    { id: 'expenses' as const, label: 'Petty Cash & Receipts', icon: Receipt, badge: expenses.length },
    { id: 'props' as const, label: 'Props Lifecycle', icon: Package, badge: props.length },
    { id: 'sets' as const, label: 'Set Builds', icon: Hammer, badge: sets.length },
    { id: 'alerts' as const, label: 'Operational Alerts', icon: AlertTriangle, badge: alerts.length },
  ]

  function handleTabChange(tabId: ArtTabId) {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('tab', tabId)
    setSearchParams(nextParams, { replace: true })
  }

  async function refreshArtQueries() {
    await invalidateProjectData(queryClient, {
      projectId: activeProjectId,
      userId: user?.id,
    })
  }

  async function runArtAction(action: () => Promise<unknown>, successMessage: string) {
    setFeedback(null)

    try {
      await action()
      await refreshArtQueries()
      setFeedback({ type: 'success', message: successMessage })
      return true
    } catch (error) {
      await refreshArtQueries()
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Art module action failed.',
      })
      return false
    }
  }

  function resetExpenseModal() {
    setExpenseForm(emptyExpenseForm)
    setExpenseModalOpen(false)
  }

  function openExpenseModal() {
    if (!canCreateExpenses) {
      setFeedback({ type: 'error', message: 'This role cannot log art expenses.' })
      return
    }

    setFeedback(null)
    setExpenseForm(emptyExpenseForm)
    setExpenseModalOpen(true)
  }

  function closeReceiptPreview() {
    if (receiptPreview?.objectUrl) {
      URL.revokeObjectURL(receiptPreview.objectUrl)
    }

    setReceiptPreview(null)
  }

  function openDraftReceiptPreview() {
    if (!expenseForm.receipt) {
      return
    }

    const objectUrl = URL.createObjectURL(expenseForm.receipt)
    setReceiptPreview({
      title: 'Draft Receipt Preview',
      previewUrl: objectUrl,
      fileName: expenseForm.receipt.name,
      objectUrl,
    })
  }

  function openUploadedReceiptPreview(expense: ArtExpense) {
    if (!expense.receiptUrl) {
      return
    }

    setReceiptPreview({
      title: `${expense.description} Receipt`,
      previewUrl: expense.receiptUrl,
      fileName: expense.receiptFileName,
    })
  }

  function updateExpenseForm(field: 'description' | 'category' | 'quantity' | 'amount', value: string) {
    setExpenseForm(current => ({
      ...current,
      [field]: value,
    }))
  }

  async function handleCreateExpense() {
    if (!activeProjectId) {
      return
    }

    if (!canCreateExpenses) {
      setFeedback({ type: 'error', message: 'This role cannot log art expenses.' })
      return
    }

    try {
      const description = expenseForm.description.trim()
      if (!description) {
        setFeedback({ type: 'error', message: 'Expense description is required.' })
        return
      }

      const manualAmount = parseNonNegativeNumber(expenseForm.amount, 'Amount')
      const quantity = parsePositiveInteger(expenseForm.quantity, 'Quantity')
      setFeedback(null)

      const result = await createExpenseMutation.mutateAsync({
        projectId: activeProjectId,
        description,
        category: expenseForm.category,
        quantity,
        manualAmount,
        sceneId: expenseForm.sceneId ?? null,
        sceneLabel: expenseForm.sceneLabel.trim() || null,
        receipt: expenseForm.receipt,
      })

      await refreshArtQueries()
      resetExpenseModal()
      setFeedback({
        type: result.anomaly ? 'error' : 'success',
        message: result.message,
      })
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Please check the expense values.',
      })
    }
  }

  async function handleDeleteExpense(expense: ArtExpense) {
    if (!activeProjectId) {
      return
    }

    if (!canRemoveExpenses) {
      setFeedback({ type: 'error', message: 'Only the Art Director can remove expenses.' })
      return
    }

    setConfirmDialog({
      title: 'Remove Expense',
      message: `Remove "${expense.description}" from art expenses?`,
      confirmLabel: 'Remove Expense',
      action: async () => {
        const removed = await runArtAction(
          () => deleteExpenseMutation.mutateAsync({ projectId: activeProjectId, id: expense.id }),
          'Expense removed.',
        )

        if (removed) {
          setConfirmDialog(null)
        }
      },
    })
  }

  async function handleExpenseApproval(expense: ArtExpense, decision: 'approved' | 'denied') {
    const canApproveCurrentExpense = (
      (canApproveExpenseAsArtDirector && expense.approvalStatus === 'pending_art_director')
      || (canApproveExpenseAsProducer && expense.approvalStatus === 'pending_producer')
    )

    if (!canApproveCurrentExpense) {
      setFeedback({
        type: 'error',
        message: expense.approvalStatus === 'pending_art_director'
          ? 'Only the Art Director can approve or deny this expense at this stage.'
          : 'Only production leadership can approve or deny this expense at this stage.',
      })
      return
    }

    if (!activeProjectId || !expense.approvalId) {
      setFeedback({ type: 'error', message: 'This expense is missing an approval record.' })
      return
    }

    const mutation = decision === 'approved' ? approveExpenseMutation : denyExpenseMutation
    const message = decision === 'approved' ? 'Expense approved.' : 'Expense denied.'

    await runArtAction(
      () => mutation.mutateAsync({ projectId: activeProjectId, approvalId: expense.approvalId! }),
      message,
    )
  }

  function resetPropModal() {
    setPropModalMode('create')
    setSelectedProp(null)
    setPropForm(emptyPropForm)
    setPropModalOpen(false)
  }

  function openCreatePropModal() {
    if (!canManagePropsAccess) {
      setFeedback({ type: 'error', message: 'This role cannot manage props.' })
      return
    }

    setFeedback(null)
    setPropModalMode('create')
    setSelectedProp(null)
    setPropForm(emptyPropForm)
    setPropModalOpen(true)
  }

  function openEditPropModal(prop: ArtProp) {
    if (!canManagePropsAccess) {
      setFeedback({ type: 'error', message: 'This role cannot manage props.' })
      return
    }

    setFeedback(null)
    setPropModalMode('edit')
    setSelectedProp(prop)
    setPropForm({
      propName: prop.propName,
      category: prop.category,
      sourcingType: prop.sourcingType,
      status: prop.status,
      vendorName: prop.vendorName ?? '',
      returnDueDate: prop.returnDueDate ?? '',
    })
    setPropModalOpen(true)
  }

  function updatePropForm(field: keyof typeof emptyPropForm, value: string) {
    setPropForm(current => ({
      ...current,
      [field]: value,
    }))
  }

  async function handleSaveProp() {
    if (!activeProjectId) {
      return
    }

    if (!canManagePropsAccess) {
      setFeedback({ type: 'error', message: 'This role cannot manage props.' })
      return
    }

    const isEdit = propModalMode === 'edit' && selectedProp
    try {
      if (!isEdit) {
        const propName = propForm.propName.trim()
        const category = propForm.category.trim()
        if (!propName || !category) {
          setFeedback({ type: 'error', message: 'Prop name and category are required.' })
          return
        }

        const created = await runArtAction(
          () =>
            createPropMutation.mutateAsync({
              projectId: activeProjectId,
              propName,
              category,
              sourcingType: propForm.sourcingType,
              status: propForm.status,
              vendorName: propForm.vendorName.trim() || undefined,
              returnDueDate: propForm.returnDueDate || undefined,
            }),
          'Prop added to inventory.',
        )

        if (created) {
          resetPropModal()
        }

        return
      }

      const updated = await runArtAction(
        () =>
          updatePropMutation.mutateAsync({
            id: selectedProp.id,
            input: {
              projectId: activeProjectId,
              status: propForm.status,
              vendorName: propForm.vendorName.trim() || undefined,
              returnDueDate: propForm.returnDueDate || undefined,
            },
          }),
        'Prop status updated.',
      )

      if (updated) {
        resetPropModal()
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Unable to save the prop record.',
      })
    }
  }

  async function handleDeleteProp(prop: ArtProp) {
    if (!activeProjectId) {
      return
    }

    if (!canRemoveProps) {
      setFeedback({ type: 'error', message: 'Only the Art Director can remove props.' })
      return
    }

    setConfirmDialog({
      title: 'Remove Prop',
      message: `Remove "${prop.propName}" from props inventory?`,
      confirmLabel: 'Remove Prop',
      action: async () => {
        const removed = await runArtAction(
          () => deletePropMutation.mutateAsync({ projectId: activeProjectId, id: prop.id }),
          'Prop removed from inventory.',
        )

        if (removed) {
          setConfirmDialog(null)
        }
      },
    })
  }

  function resetSetModal() {
    setSetModalMode('create')
    setSelectedSet(null)
    setSetForm(emptySetForm)
    setSetModalOpen(false)
  }

  function openCreateSetModal() {
    if (!canManageSetsAccess) {
      setFeedback({ type: 'error', message: 'This role cannot manage set builds.' })
      return
    }

    setFeedback(null)
    setSetModalMode('create')
    setSelectedSet(null)
    setSetForm(emptySetForm)
    setSetModalOpen(true)
  }

  function openEditSetModal(set: ArtSet) {
    if (!canManageSetsAccess) {
      setFeedback({ type: 'error', message: 'This role cannot manage set builds.' })
      return
    }

    setFeedback(null)
    setSetModalMode('edit')
    setSelectedSet(set)
    setSetForm({
      setName: set.setName,
      estimatedCost: String(set.estimatedCost),
      actualCost: String(set.actualCost),
      status: set.status,
      progressPercentage: String(set.progressPercentage),
      sceneId: set.sceneId ?? null,
      sceneLabel: set.sceneLabel ?? '',
    })
    setSetModalOpen(true)
  }

  function updateSetForm(field: keyof typeof emptySetForm, value: string) {
    setSetForm(current => ({
      ...current,
      [field]: value,
    }))
  }

  async function handleSaveSet() {
    if (!activeProjectId) {
      return
    }

    if (!canManageSetsAccess) {
      setFeedback({ type: 'error', message: 'This role cannot manage set builds.' })
      return
    }

    try {
      const estimatedCost = parseNonNegativeNumber(setForm.estimatedCost || '0', 'Estimated cost')
      const actualCost = parseNonNegativeNumber(setForm.actualCost || '0', 'Actual cost')
      const progressPercentage = parseProgress(setForm.progressPercentage || '0')

      if (setModalMode === 'create') {
        const setName = setForm.setName.trim()
        if (!setName) {
          setFeedback({ type: 'error', message: 'Set name is required.' })
          return
        }

        const created = await runArtAction(
          () =>
            createSetMutation.mutateAsync({
              projectId: activeProjectId,
              setName,
              estimatedCost,
              actualCost,
              status: setForm.status,
              progressPercentage,
              sceneId: setForm.sceneId ?? null,
              sceneLabel: setForm.sceneLabel.trim() || null,
            }),
          'Set construction entry created.',
        )

        if (created) {
          resetSetModal()
        }

        return
      }

      if (!selectedSet) {
        return
      }

      const updated = await runArtAction(
        () =>
          updateSetMutation.mutateAsync({
            id: selectedSet.id,
            input: {
              projectId: activeProjectId,
              estimatedCost,
              actualCost,
              status: setForm.status,
              progressPercentage,
              sceneId: setForm.sceneId ?? null,
              sceneLabel: setForm.sceneLabel.trim() || null,
            },
          }),
        'Set construction updated.',
      )

      if (updated) {
        resetSetModal()
      }
    } catch (error) {
      setFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Unable to save the set record.',
      })
    }
  }

  if (isLoadingProjectContext) {
    return <PageLoader open message="Resolving project access..." />
  }

  if (!activeProjectId || !activeProject) {
    return (
      <div className="page-shell">
        <Surface variant="table" padding="lg">
          <EmptyState
            icon="workspaces"
            title="Select a project first"
            description="Art operations are project-scoped. Choose an active project before tracking expenses, props, or set builds."
          />
        </Surface>
      </div>
    )
  }

  if (isLoading) return <PageLoader open message="Loading art operations..." />
  if (isError || (canViewBudgetAccess && !budget)) return <ErrorState message="Failed to load art module data" />

  return (
    <div className="page-shell">
      <ActionFeedbackToast feedback={feedback} onDismiss={() => setFeedback(null)} />

      <ExpenseModal
        open={expenseModalOpen}
        projectId={activeProjectId}
        form={expenseForm}
        isSubmitting={createExpenseMutation.isPending}
        onClose={resetExpenseModal}
        onSubmit={handleCreateExpense}
        onTextChange={updateExpenseForm}
        onSceneChange={sel =>
          setExpenseForm(current => ({ ...current, sceneId: sel.sceneId, sceneLabel: sel.sceneLabel }))
        }
        onReceiptChange={file => setExpenseForm(current => ({ ...current, receipt: file }))}
        onPreviewReceipt={openDraftReceiptPreview}
      />

      <PropModal
        open={propModalOpen}
        mode={propModalMode}
        form={propForm}
        selectedProp={selectedProp}
        isSubmitting={createPropMutation.isPending || updatePropMutation.isPending}
        onClose={resetPropModal}
        onSubmit={handleSaveProp}
        onChange={updatePropForm}
      />

      <SetModal
        open={setModalOpen}
        projectId={activeProjectId}
        mode={setModalMode}
        form={setForm}
        selectedSet={selectedSet}
        isSubmitting={createSetMutation.isPending || updateSetMutation.isPending}
        onClose={resetSetModal}
        onSubmit={handleSaveSet}
        onChange={updateSetForm}
        onSceneChange={sel =>
          setSetForm(current => ({ ...current, sceneId: sel.sceneId, sceneLabel: sel.sceneLabel }))
        }
      />

      <ConfirmDialog
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title ?? 'Confirm Action'}
        message={confirmDialog?.message ?? ''}
        confirmLabel={confirmDialog?.confirmLabel ?? 'Confirm'}
        isSubmitting={deleteExpenseMutation.isPending || deletePropMutation.isPending}
        onClose={() => {
          if (!deleteExpenseMutation.isPending && !deletePropMutation.isPending) {
            setConfirmDialog(null)
          }
        }}
        onConfirm={() => {
          void confirmDialog?.action?.()
        }}
      />

      <ReceiptPreviewModal
        open={Boolean(receiptPreview?.previewUrl)}
        title={receiptPreview?.title ?? 'Receipt Preview'}
        previewUrl={receiptPreview?.previewUrl ?? null}
        fileName={receiptPreview?.fileName ?? null}
        onClose={closeReceiptPreview}
      />

      <div className="space-y-3">
        <PageHeader
          eyebrow="Art & Set Design"
          title="Art Department"
          subtitle="Manage petty cash, props lifecycle, and set construction."
          actions={
            <>
              {canManagePropsAccess ? (
                <button
                  type="button"
                  onClick={openCreatePropModal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Add Prop
                </button>
              ) : null}
              {canManageSetsAccess ? (
                <button
                  type="button"
                  onClick={openCreateSetModal}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Add Set
                </button>
              ) : null}
            </>
          }
        />

        <OpenKpiStrip items={kpiItems} />

        <ScreenplayFilterBanner
          projectId={activeProjectId}
          sceneId={urlSceneId}
          fromScreenplay={fromScreenplay}
          matchCount={filteredExpenses.length + filteredSets.length}
          entityLabel="art items"
          onClearSceneFilter={() => {
            const next = new URLSearchParams(searchParams)
            next.delete('scene')
            next.delete('from')
            setSearchParams(next, { replace: true })
          }}
        />

        <OperationalAlertBanner
          count={alerts.length}
          summary={alertBannerSummary}
          onViewAlerts={() => handleTabChange('alerts')}
        />

        <ModuleTabs
          tabs={tabs}
          activeTab={activeTab}
          onChange={handleTabChange}
          ariaLabel="Art department sections"
          idPrefix="art-tab"
        />

        <section
          role="tabpanel"
          id={`art-tab-panel-${activeTab}`}
          aria-labelledby={`art-tab-${activeTab}`}
          className="pt-0.5"
        >
          {activeTab === 'expenses' ? (
            <ArtExpensesTab
              expenses={filteredExpenses}
              currency={currency}
              canCreateExpenses={canCreateExpenses}
              canRemoveExpenses={canRemoveExpenses}
              canApproveExpenseAsArtDirector={canApproveExpenseAsArtDirector}
              canApproveExpenseAsProducer={canApproveExpenseAsProducer}
              isApproving={approveExpenseMutation.isPending || denyExpenseMutation.isPending}
              onOpenExpenseModal={openExpenseModal}
              onPreviewReceipt={openUploadedReceiptPreview}
              onApproveExpense={handleExpenseApproval}
              onDeleteExpense={handleDeleteExpense}
              highlightedExpenseId={highlightedExpenseId}
            />
          ) : null}

          {activeTab === 'props' ? (
            <ArtPropsTab
              key={propFilterKey}
              props={props}
              canManagePropsAccess={canManagePropsAccess}
              canRemoveProps={canRemoveProps}
              initialFilter={propFilterKey}
              onOpenCreatePropModal={openCreatePropModal}
              onOpenEditPropModal={openEditPropModal}
              onDeleteProp={handleDeleteProp}
            />
          ) : null}

          {activeTab === 'sets' ? (
            <ArtSetsTab
              sets={filteredSets}
              currency={currency}
              canManageSetsAccess={canManageSetsAccess}
              onOpenCreateSetModal={openCreateSetModal}
              onOpenEditSetModal={openEditSetModal}
            />
          ) : null}

          {activeTab === 'alerts' ? (
            <ArtAlertsTab
              alerts={alerts}
              expenses={expenses}
              props={props}
              onInspectExpense={(expenseId) => {
                setHighlightedExpenseId(expenseId ?? null)
                handleTabChange('expenses')
              }}
              onOpenPropOrTab={(prop) => {
                if (prop && canManagePropsAccess) {
                  openEditPropModal(prop)
                  return
                }
                setPropFilterKey('overdue')
                handleTabChange('props')
              }}
              onInspectSets={() => handleTabChange('sets')}
            />
          ) : null}
        </section>
      </div>
    </div>
  )
}
