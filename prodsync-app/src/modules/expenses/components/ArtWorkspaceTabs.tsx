import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Eye,
  Hammer,
  Package,
  Plus,
  Receipt,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  BoundedCanvasRegion,
  CANVAS_ROW,
  CANVAS_SUBROW,
  CANVAS_TH,
  CANVAS_THEAD_ROW,
} from '@/components/shared/DepartmentCanvas'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import type {
  ArtAlert,
  ArtExpense,
  ArtExpenseApprovalStatus,
  ArtExpenseCategory,
  ArtProp,
  ArtPropStatus,
  ArtSet,
  ArtSetStatus,
} from '@/modules/expenses/types'
import type { ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate, formatTime } from '@/utils'

export type ArtTabId = 'expenses' | 'props' | 'sets' | 'alerts'

function formatDateTime(value: string) {
  return `${formatDate(value)} · ${formatTime(value)}`
}

function expenseCategoryLabel(category: ArtExpenseCategory) {
  return category.charAt(0).toUpperCase() + category.slice(1)
}

function expenseValidationBadge(expense: ArtExpense) {
  if (expense.status === 'anomaly') {
    return (
      <StatusBadge
        variant="mismatch"
        label={String(expense.ocrData.mismatchLabel ?? 'Mismatch')}
      />
    )
  }

  if (expense.status === 'verified') {
    return <StatusBadge variant="active" label="Matched" />
  }

  return (
    <StatusBadge
      variant="warning"
      label={expense.hasReceipt ? 'Pending Review' : 'Missing Receipt'}
    />
  )
}

function expenseApprovalBadge(status: ArtExpenseApprovalStatus) {
  if (status === 'approved') return <StatusBadge variant="approved" label="Approved" />
  if (status === 'denied') return <StatusBadge variant="rejected" label="Denied" />
  if (status === 'pending_art_director') {
    return <StatusBadge variant="pending" label="Pending Art Director" />
  }
  return <StatusBadge variant="pending" label="Pending Producer" />
}

function expenseApprovalText(status: ArtExpenseApprovalStatus) {
  if (status === 'approved') return 'Producer approved'
  if (status === 'denied') return 'Denied'
  if (status === 'pending_art_director') return 'Waiting for Art Director'
  return 'Art Director approved · Waiting for Producer'
}

function propStatusBadge(status: ArtPropStatus) {
  if (status === 'missing') return <StatusBadge variant="rejected" label="Missing" />
  if (status === 'returned') return <StatusBadge variant="completed" label="Returned" />
  if (status === 'in_use') return <StatusBadge variant="active" label="In Use" />
  return <StatusBadge variant="stable" label="In Storage" />
}

function setStatusBadge(status: ArtSetStatus) {
  if (status === 'completed') return <StatusBadge variant="completed" label="Completed" />
  if (status === 'in_progress') return <StatusBadge variant="active" label="In Progress" />
  return <StatusBadge variant="pending" label="Planned" />
}

function getDaysOverdue(returnDueDate: string | null): number {
  if (!returnDueDate) return 0
  const dueMs = new Date(returnDueDate).getTime()
  if (!Number.isFinite(dueMs)) return 0
  const diffDays = Math.floor((Date.now() - dueMs) / (1000 * 60 * 60 * 24))
  return diffDays > 0 ? diffDays : 0
}

function EmptyCanvasState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: typeof Receipt
  title: string
  description: string
  actionLabel?: string
  onAction?: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center px-4 py-14 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-100 text-zinc-500 dark:bg-white/[0.04] dark:text-neutral-400">
        <Icon className="h-5 w-5" strokeWidth={1.6} aria-hidden="true" />
      </div>
      <p className="mt-3 text-[14px] font-medium text-zinc-900 dark:text-neutral-100">{title}</p>
      <p className="mt-1 max-w-md text-[12.5px] text-zinc-500 dark:text-neutral-400">{description}</p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12.5px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          {actionLabel}
        </button>
      ) : null}
    </div>
  )
}

function ToolbarSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (next: string) => void
  placeholder: string
}) {
  return (
    <div className="relative w-full sm:w-64">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-neutral-500"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && value) {
            e.preventDefault()
            onChange('')
          }
        }}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-zinc-200 bg-white pl-8 pr-8 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:border-orange-500 focus:outline-none dark:border-white/[0.09] dark:bg-white/[0.03] dark:text-neutral-100 dark:placeholder:text-neutral-500"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 transition-colors hover:text-zinc-700 dark:text-neutral-500 dark:hover:text-neutral-200"
        >
          <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}

export function ArtExpensesTab({
  expenses,
  currency,
  canCreateExpenses,
  canRemoveExpenses,
  canApproveExpenseAsArtDirector,
  canApproveExpenseAsProducer,
  isApproving,
  onOpenExpenseModal,
  onPreviewReceipt,
  onApproveExpense,
  onDeleteExpense,
  highlightedExpenseId,
}: {
  expenses: ArtExpense[]
  currency: ProjectCurrency
  canCreateExpenses: boolean
  canRemoveExpenses: boolean
  canApproveExpenseAsArtDirector: boolean
  canApproveExpenseAsProducer: boolean
  isApproving: boolean
  onOpenExpenseModal: () => void
  onPreviewReceipt: (expense: ArtExpense) => void
  onApproveExpense: (expense: ArtExpense, decision: 'approved' | 'denied') => void
  onDeleteExpense: (expense: ArtExpense) => void
  highlightedExpenseId?: string | null
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'issues' | 'approved'>('all')
  const [expandedId, setExpandedId] = useState<string | null>(highlightedExpenseId ?? null)

  const filteredExpenses = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return expenses.filter((expense) => {
      if (statusFilter === 'pending') {
        const isPending =
          expense.approvalStatus === 'pending_art_director' ||
          expense.approvalStatus === 'pending_producer'
        if (!isPending) return false
      } else if (statusFilter === 'issues') {
        if (!expense.hasReceipt || expense.status === 'anomaly') {
          // keep
        } else {
          return false
        }
      } else if (statusFilter === 'approved') {
        if (expense.approvalStatus !== 'approved') return false
      }

      if (!query) return true
      return (
        expense.description.toLowerCase().includes(query) ||
        expense.category.toLowerCase().includes(query) ||
        (expense.createdByName ?? '').toLowerCase().includes(query) ||
        (expense.reviewedByName ?? '').toLowerCase().includes(query)
      )
    })
  }, [expenses, searchQuery, statusFilter])

  const effectiveExpandedId = expandedId ?? highlightedExpenseId ?? null

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search description, category, or reviewer..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'pending', label: 'Pending' },
                { id: 'issues', label: 'OCR / Missing' },
                { id: 'approved', label: 'Approved' },
              ] as const
            ).map((filter) => (
              <button
                key={filter.id}
                type="button"
                onClick={() => setStatusFilter(filter.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  statusFilter === filter.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {filter.label}
              </button>
            ))}
          </div>
        </div>

        {canCreateExpenses ? (
          <button
            type="button"
            onClick={onOpenExpenseModal}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Add Expense
          </button>
        ) : null}
      </div>

      {expenses.length === 0 ? (
        <EmptyCanvasState
          icon={Receipt}
          title="No art expenses logged"
          description="Petty cash purchases and receipt OCR verifications will appear here."
          actionLabel={canCreateExpenses ? 'Add Art Expense' : undefined}
          onAction={canCreateExpenses ? onOpenExpenseModal : undefined}
        />
      ) : filteredExpenses.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No expenses match your filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setStatusFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <table className="w-full min-w-[780px] border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Vendor &amp; Details</th>
                <th className={CANVAS_TH}>Category &amp; Qty</th>
                <th className={CANVAS_TH}>Approval Status</th>
                <th className={CANVAS_TH}>OCR Check</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Amount</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredExpenses.map((expense) => {
                const isExpanded = effectiveExpandedId === expense.id
                const canApproveStage =
                  Boolean(expense.approvalId) &&
                  ((canApproveExpenseAsArtDirector &&
                    expense.approvalStatus === 'pending_art_director') ||
                    (canApproveExpenseAsProducer &&
                      expense.approvalStatus === 'pending_producer'))

                return (
                  <ExpenseRowGroup
                    key={expense.id}
                    expense={expense}
                    currency={currency}
                    isExpanded={isExpanded}
                    onToggleExpand={() =>
                      setExpandedId((current) =>
                        current === expense.id ? null : expense.id,
                      )
                    }
                    canApproveStage={canApproveStage}
                    canRemoveExpenses={canRemoveExpenses}
                    isApproving={isApproving}
                    onPreviewReceipt={onPreviewReceipt}
                    onApproveExpense={onApproveExpense}
                    onDeleteExpense={onDeleteExpense}
                  />
                )
              })}
            </tbody>
          </table>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

function ExpenseRowGroup({
  expense,
  currency,
  isExpanded,
  onToggleExpand,
  canApproveStage,
  canRemoveExpenses,
  isApproving,
  onPreviewReceipt,
  onApproveExpense,
  onDeleteExpense,
}: {
  expense: ArtExpense
  currency: ProjectCurrency
  isExpanded: boolean
  onToggleExpand: () => void
  canApproveStage: boolean
  canRemoveExpenses: boolean
  isApproving: boolean
  onPreviewReceipt: (expense: ArtExpense) => void
  onApproveExpense: (expense: ArtExpense, decision: 'approved' | 'denied') => void
  onDeleteExpense: (expense: ArtExpense) => void
}) {
  const extractedQty =
    typeof expense.ocrData.extractedQuantity === 'number'
      ? Number(expense.ocrData.extractedQuantity)
      : null

  return (
    <>
      <tr
        onClick={onToggleExpand}
        className={cn(CANVAS_ROW, 'cursor-pointer')}
      >
        <td className="px-3 py-3.5 align-top">
          <div className="flex items-start gap-2">
            <span className="mt-0.5 text-zinc-400 dark:text-neutral-500">
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                {expense.description}
              </p>
              <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                {expense.createdByName ?? 'ProdSync User'} · {formatDateTime(expense.createdAt)}
              </p>
            </div>
          </div>
        </td>
        <td className="px-3 py-3.5 align-top">
          <p className="text-[13px] font-medium text-zinc-800 dark:text-neutral-200">
            {expenseCategoryLabel(expense.category)}
          </p>
          <p className="mt-0.5 text-[12px] tabular-nums text-zinc-500 dark:text-neutral-400">
            Qty {expense.quantity}
          </p>
        </td>
        <td className="px-3 py-3.5 align-top">
          <div className="flex flex-col items-start gap-1">
            {expenseApprovalBadge(expense.approvalStatus)}
            <span className="text-[11.5px] text-zinc-500 dark:text-neutral-400">
              {expense.reviewedByName
                ? `${expense.reviewedByName}`
                : expenseApprovalText(expense.approvalStatus)}
            </span>
          </div>
        </td>
        <td className="px-3 py-3.5 align-top">
          <div className="flex flex-col items-start gap-1">
            {expenseValidationBadge(expense)}
            {expense.hasReceipt ? (
              <span className="text-[11.5px] tabular-nums text-zinc-500 dark:text-neutral-400">
                OCR {formatCurrency(expense.extractedAmount, currency)}
              </span>
            ) : (
              <span className="text-[11.5px] text-amber-600 dark:text-amber-400">
                Receipt pending
              </span>
            )}
          </div>
        </td>
        <td className="px-3 py-3.5 text-right align-top">
          <span className="text-[13.5px] font-semibold tabular-nums text-zinc-900 dark:text-neutral-100">
            {formatCurrency(expense.manualAmount, currency)}
          </span>
        </td>
        <td
          className="px-3 py-3.5 text-right align-top"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
            {canApproveStage ? (
              <>
                <button
                  type="button"
                  disabled={isApproving}
                  onClick={() => onApproveExpense(expense, 'approved')}
                  className="inline-flex h-8 items-center rounded-lg bg-orange-500 px-2.5 text-[12px] font-medium text-black transition-colors hover:bg-orange-400 disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={isApproving}
                  onClick={() => onApproveExpense(expense, 'denied')}
                  className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-2.5 text-[12px] font-medium text-zinc-600 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:border-red-500/30 dark:hover:bg-red-500/10 dark:hover:text-red-400 disabled:opacity-50"
                >
                  Deny
                </button>
              </>
            ) : null}
            {expense.receiptUrl ? (
              <button
                type="button"
                onClick={() => onPreviewReceipt(expense)}
                title="Preview receipt"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-200 px-2.5 text-[12px] font-medium text-zinc-600 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
              >
                <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span className="hidden xl:inline">Receipt</span>
              </button>
            ) : null}
            {canRemoveExpenses ? (
              <button
                type="button"
                onClick={() => onDeleteExpense(expense)}
                title="Remove expense"
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent px-2 text-[12px] font-medium text-zinc-400 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                <span>Remove</span>
              </button>
            ) : null}
          </div>
        </td>
      </tr>
      {isExpanded ? (
        <tr className={CANVAS_SUBROW}>
          <td colSpan={6} className="px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-4 pl-5">
              <div className="grid flex-1 grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
                <div>
                  <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                    Entered Amount
                  </p>
                  <p className="mt-0.5 text-[13px] font-medium tabular-nums text-zinc-900 dark:text-neutral-100">
                    {formatCurrency(expense.manualAmount, currency)}
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                    Receipt Amount
                  </p>
                  <p
                    className={cn(
                      'mt-0.5 text-[13px] font-medium tabular-nums',
                      expense.status === 'anomaly'
                        ? 'text-red-500 dark:text-red-400'
                        : 'text-zinc-900 dark:text-neutral-100',
                    )}
                  >
                    {expense.hasReceipt
                      ? formatCurrency(expense.extractedAmount, currency)
                      : 'No receipt'}
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                    Quantity Check
                  </p>
                  <p className="mt-0.5 text-[13px] tabular-nums text-zinc-700 dark:text-neutral-300">
                    Entered {expense.quantity}
                    {extractedQty !== null ? ` · OCR ${extractedQty}` : ''}
                  </p>
                </div>
                <div>
                  <p className="text-[10.5px] font-medium uppercase tracking-wider text-zinc-500 dark:text-neutral-400">
                    Approval &amp; Notes
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-zinc-600 dark:text-neutral-300">
                    {expense.approvalNote ?? expenseApprovalText(expense.approvalStatus)}
                  </p>
                </div>
              </div>
              {expense.receiptUrl ? (
                <button
                  type="button"
                  onClick={() => onPreviewReceipt(expense)}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                >
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  Open Receipt
                </button>
              ) : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

export function ArtPropsTab({
  props,
  canManagePropsAccess,
  canRemoveProps,
  initialFilter = 'all',
  onOpenCreatePropModal,
  onOpenEditPropModal,
  onDeleteProp,
}: {
  props: ArtProp[]
  canManagePropsAccess: boolean
  canRemoveProps: boolean
  initialFilter?: 'all' | 'in_use' | 'in_storage' | 'overdue'
  onOpenCreatePropModal: () => void
  onOpenEditPropModal: (prop: ArtProp) => void
  onDeleteProp: (prop: ArtProp) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'in_use' | 'in_storage' | 'overdue'>(initialFilter)

  const filteredProps = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return props.filter((prop) => {
      if (filter === 'in_use' && prop.status !== 'in_use') return false
      if (filter === 'in_storage' && prop.status !== 'in_storage') return false
      if (filter === 'overdue' && !prop.isOverdue && prop.status !== 'missing') return false

      if (!query) return true
      return (
        prop.propName.toLowerCase().includes(query) ||
        prop.category.toLowerCase().includes(query) ||
        (prop.vendorName ?? '').toLowerCase().includes(query)
      )
    })
  }, [filter, props, searchQuery])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search prop, category, vendor..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'in_use', label: 'In Use' },
                { id: 'in_storage', label: 'In Storage' },
                { id: 'overdue', label: 'Overdue' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  filter === item.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {canManagePropsAccess ? (
          <button
            type="button"
            onClick={onOpenCreatePropModal}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Add Prop
          </button>
        ) : null}
      </div>

      {props.length === 0 ? (
        <EmptyCanvasState
          icon={Package}
          title="No props tracked yet"
          description="Sourced and hired props with return deadlines will appear here."
          actionLabel={canManagePropsAccess ? 'Add Prop' : undefined}
          onAction={canManagePropsAccess ? onOpenCreatePropModal : undefined}
        />
      ) : filteredProps.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No props match your search or status filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <BoundedCanvasRegion>
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className={CANVAS_THEAD_ROW}>
                <th className={CANVAS_TH}>Prop &amp; Category</th>
                <th className={CANVAS_TH}>Acquisition / Vendor</th>
                <th className={CANVAS_TH}>Status</th>
                <th className={CANVAS_TH}>Return Due</th>
                <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredProps.map((prop) => {
                const daysOverdue = getDaysOverdue(prop.returnDueDate)
                return (
                  <tr key={prop.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                        {prop.propName}
                      </p>
                      <p className="mt-0.5 text-[12px] capitalize text-zinc-500 dark:text-neutral-400">
                        {prop.category}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13px] capitalize text-zinc-800 dark:text-neutral-200">
                        {prop.sourcingType}
                      </p>
                      <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                        {prop.vendorName?.trim() || 'Internal / Unassigned'}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {propStatusBadge(prop.status)}
                        {prop.isOverdue ? <StatusBadge variant="warning" label="Overdue" /> : null}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      {prop.returnDueDate ? (
                        <div>
                          <p
                            className={cn(
                              'text-[13px] tabular-nums',
                              prop.isOverdue
                                ? 'font-medium text-red-500 dark:text-red-400'
                                : 'text-zinc-800 dark:text-neutral-200',
                            )}
                          >
                            {formatDate(prop.returnDueDate)}
                          </p>
                          <p className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-neutral-400">
                            {prop.isOverdue && daysOverdue > 0
                              ? `${daysOverdue}d overdue`
                              : `Added ${formatDate(prop.createdAt)}`}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[12px] text-zinc-500 dark:text-neutral-400">
                          No return date
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {canManagePropsAccess ? (
                          <button
                            type="button"
                            onClick={() => onOpenEditPropModal(prop)}
                            className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                          >
                            Update
                          </button>
                        ) : null}
                        {canRemoveProps ? (
                          <button
                            type="button"
                            onClick={() => onDeleteProp(prop)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-transparent px-2.5 text-[12px] font-medium text-zinc-400 transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </BoundedCanvasRegion>
      )}
    </div>
  )
}

export function ArtSetsTab({
  sets,
  currency,
  canManageSetsAccess,
  onOpenCreateSetModal,
  onOpenEditSetModal,
}: {
  sets: ArtSet[]
  currency: ProjectCurrency
  canManageSetsAccess: boolean
  onOpenCreateSetModal: () => void
  onOpenEditSetModal: (set: ArtSet) => void
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | ArtSetStatus>('all')

  const filteredSets = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return sets.filter((set) => {
      if (statusFilter !== 'all' && set.status !== statusFilter) return false
      if (!query) return true
      return set.setName.toLowerCase().includes(query)
    })
  }, [searchQuery, sets, statusFilter])

  const totals = useMemo(() => {
    return sets.reduce(
      (acc, set) => ({
        estimated: acc.estimated + set.estimatedCost,
        actual: acc.actual + set.actualCost,
      }),
      { estimated: 0, actual: 0 },
    )
  }, [sets])

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          <ToolbarSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search set build name..."
          />
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-zinc-200 p-0.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'planned', label: 'Planned' },
                { id: 'in_progress', label: 'In Progress' },
                { id: 'completed', label: 'Completed' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  statusFilter === item.id
                    ? 'bg-orange-500 text-black'
                    : 'text-zinc-500 hover:text-zinc-900 dark:text-neutral-400 dark:hover:text-neutral-100',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {canManageSetsAccess ? (
          <button
            type="button"
            onClick={onOpenCreateSetModal}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[13px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            Add Set
          </button>
        ) : null}
      </div>

      {sets.length === 0 ? (
        <EmptyCanvasState
          icon={Hammer}
          title="No set builds logged"
          description="Set construction estimates, actual spend, and build progress will appear here."
          actionLabel={canManageSetsAccess ? 'Add Set' : undefined}
          onAction={canManageSetsAccess ? onOpenCreateSetModal : undefined}
        />
      ) : filteredSets.length === 0 ? (
        <div className="py-12 text-center">
          <p className="text-[13.5px] font-medium text-zinc-700 dark:text-neutral-200">
            No set builds match your filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('')
              setStatusFilter('all')
            }}
            className="mt-2.5 text-[12.5px] font-medium text-orange-500 hover:text-orange-400"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <>
          <BoundedCanvasRegion>
            <table className="w-full min-w-[700px] border-collapse text-left">
              <thead>
                <tr className={CANVAS_THEAD_ROW}>
                  <th className={CANVAS_TH}>Set Name &amp; Last Updated</th>
                  <th className={CANVAS_TH}>Status</th>
                  <th className={CANVAS_TH}>Progress</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Estimated vs. Actual</th>
                  <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSets.map((set) => (
                  <tr key={set.id} className={CANVAS_ROW}>
                    <td className="px-3 py-3.5 align-middle">
                      <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                        {set.setName}
                      </p>
                      <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                        Updated {formatDateTime(set.updatedAt)}
                      </p>
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {setStatusBadge(set.status)}
                        {set.isOverBudget ? (
                          <StatusBadge variant="over" label="Over Budget" />
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-3.5 align-middle">
                      <div className="flex items-center gap-2.5">
                        <div className="h-1.5 w-28 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]">
                          <div
                            className="h-full rounded-full bg-orange-500 transition-all duration-300"
                            style={{ width: `${set.progressPercentage}%` }}
                          />
                        </div>
                        <span className="text-[12.5px] font-medium tabular-nums text-zinc-700 dark:text-neutral-300">
                          {set.progressPercentage}%
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      <div className="inline-flex flex-col items-end tabular-nums">
                        <span
                          className={cn(
                            'text-[13.5px] font-semibold',
                            set.isOverBudget
                              ? 'text-red-500 dark:text-red-400'
                              : 'text-zinc-900 dark:text-neutral-100',
                          )}
                        >
                          {formatCurrency(set.actualCost, currency)}
                        </span>
                        <span className="mt-0.5 text-[11.5px] text-zinc-500 dark:text-neutral-400">
                          Est {formatCurrency(set.estimatedCost, currency)}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-right align-middle">
                      {canManageSetsAccess ? (
                        <button
                          type="button"
                          onClick={() => onOpenEditSetModal(set)}
                          className="inline-flex h-8 items-center rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-white/[0.1] dark:text-neutral-200 dark:hover:bg-white/[0.05]"
                        >
                          Update
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </BoundedCanvasRegion>

          {sets.length > 1 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200/80 px-3 pt-3 text-[12.5px] tabular-nums dark:border-white/[0.08]">
              <span className="font-medium text-zinc-500 dark:text-neutral-400">
                Summary across {sets.length} set builds
              </span>
              <div className="flex flex-wrap items-center gap-5">
                <span className="text-zinc-600 dark:text-neutral-300">
                  Total Estimated:{' '}
                  <strong className="font-semibold text-zinc-900 dark:text-neutral-100">
                    {formatCurrency(totals.estimated, currency)}
                  </strong>
                </span>
                <span className="text-zinc-600 dark:text-neutral-300">
                  Total Actual:{' '}
                  <strong
                    className={cn(
                      'font-semibold',
                      totals.actual > totals.estimated
                        ? 'text-red-500 dark:text-red-400'
                        : 'text-zinc-900 dark:text-neutral-100',
                    )}
                  >
                    {formatCurrency(totals.actual, currency)}
                  </strong>
                </span>
              </div>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}

export function ArtAlertsTab({
  alerts,
  expenses,
  props,
  onInspectExpense,
  onOpenPropOrTab,
  onInspectSets,
}: {
  alerts: ArtAlert[]
  expenses: ArtExpense[]
  props: ArtProp[]
  onInspectExpense: (expenseId?: string) => void
  onOpenPropOrTab: (prop?: ArtProp) => void
  onInspectSets: () => void
}) {
  if (alerts.length === 0) {
    return (
      <EmptyCanvasState
        icon={AlertTriangle}
        title="No active operational alerts"
        description="Missing receipts, OCR mismatches, overdue prop returns, and set budget warnings will appear here."
      />
    )
  }

  return (
    <BoundedCanvasRegion>
      <div className="divide-y divide-zinc-200/70 dark:divide-white/[0.06]">
        <TaperedDivider className="opacity-60" />
        {alerts.map((alert, index) => {
          const msg = alert.message.toLowerCase()
          const isExpenseAlert =
            msg.includes('receipt') || msg.includes('expense') || msg.includes('ocr') || msg.includes('mismatch')
          const isSetAlert = msg.includes('set')
          const matchedProp = props.find((p) =>
            msg.includes(p.propName.toLowerCase()),
          )
          const matchedExpense = expenses.find((e) =>
            msg.includes(e.description.toLowerCase()),
          )

          return (
            <div
              key={`${alert.timestamp}-${index}`}
              className="flex flex-col justify-between gap-3 px-3 py-3.5 transition-colors hover:bg-zinc-50/80 dark:hover:bg-white/[0.03] sm:flex-row sm:items-center"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden="true"
                  className={cn(
                    'mt-1.5 h-2 w-2 shrink-0 rounded-full',
                    alert.type === 'critical' ? 'bg-red-500' : 'bg-amber-500',
                  )}
                />
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-zinc-900 dark:text-neutral-100">
                    {alert.message}
                  </p>
                  <p className="mt-0.5 text-[12px] text-zinc-500 dark:text-neutral-400">
                    {alert.type === 'critical' ? 'Critical' : 'Warning'} · {formatDateTime(alert.timestamp)}
                  </p>
                </div>
              </div>

              <div className="shrink-0 pl-5 sm:pl-0">
                {isExpenseAlert ? (
                  <button
                    type="button"
                    onClick={() => onInspectExpense(matchedExpense?.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                  >
                    <span>Inspect Expense</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                ) : isSetAlert ? (
                  <button
                    type="button"
                    onClick={onInspectSets}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                  >
                    <span>Inspect Sets</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenPropOrTab(matchedProp)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-3 text-[12px] font-medium text-orange-600 transition-colors hover:bg-orange-500/10 dark:border-white/[0.1] dark:text-orange-400"
                  >
                    <span>{matchedProp ? 'Update Prop' : 'Inspect Props'}</span>
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </BoundedCanvasRegion>
  )
}
