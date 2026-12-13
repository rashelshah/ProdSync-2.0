import { AlertTriangle, Loader2, Lock, Pencil } from 'lucide-react'
import { CANVAS_ROW, CANVAS_TH, CANVAS_THEAD_ROW } from '@/components/shared/DepartmentCanvas'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { cn, formatCurrency } from '@/utils'
import type { BudgetAllocationDepartment, ProjectCurrency } from '@/types'
import {
  ALLOCATION_DEPARTMENTS,
  formatGroupedNumber,
  getCurrencySymbol,
  PROJECT_CURRENCIES,
  type AllocationRowState,
} from '../types'
import {
  CurrencyInput,
  PercentageInput,
  SETTINGS_INPUT_CLASS,
  SettingsField,
  SettingsSelect,
} from './SettingsControls'

interface BudgetAllocationTabProps {
  currency: ProjectCurrency
  budget: string
  budgetValue: number
  budgetChangeReason: string
  spentAmount: number
  progressPercent: number
  allocationRows: AllocationRowState[]
  allocationReason: string
  allocationTotalAmount: number
  allocationTotalPercentage: number
  allocationRemaining: number
  isOverAllocated: boolean
  isAllocationsLoading: boolean
  isAllocationsError: boolean
  isEditingAllocations: boolean
  isAllocationDirty: boolean
  isSavingAllocations: boolean
  allocationSaveError: string | null
  canEditProject: boolean
  onCurrencyChange: (currency: ProjectCurrency) => void
  onBudgetChange: (budget: string) => void
  onBudgetReasonChange: (reason: string) => void
  onAllocationReasonChange: (reason: string) => void
  onAllocationAmountChange: (department: BudgetAllocationDepartment, value: string) => void
  onAllocationPercentageChange: (department: BudgetAllocationDepartment, value: string) => void
  onRetryAllocations: () => void
  onStartEditAllocations: () => void
  onCancelEditAllocations: () => void
  onSaveAllocations: () => void
}

function formatReadOnlyPercentage(raw: string): string {
  const num = Number(raw)
  if (!raw.trim() || !Number.isFinite(num) || num === 0) return '0%'
  return `${Number(num.toFixed(2))}%`
}

export function BudgetAllocationTab({
  currency,
  budget,
  budgetValue,
  budgetChangeReason,
  spentAmount,
  progressPercent,
  allocationRows,
  allocationReason,
  allocationTotalAmount,
  allocationTotalPercentage,
  allocationRemaining,
  isOverAllocated,
  isAllocationsLoading,
  isAllocationsError,
  isEditingAllocations,
  isAllocationDirty,
  isSavingAllocations,
  allocationSaveError,
  canEditProject,
  onCurrencyChange,
  onBudgetChange,
  onBudgetReasonChange,
  onAllocationReasonChange,
  onAllocationAmountChange,
  onAllocationPercentageChange,
  onRetryAllocations,
  onStartEditAllocations,
  onCancelEditAllocations,
  onSaveAllocations,
}: BudgetAllocationTabProps) {
  const computedBarPercent =
    budgetValue > 0 ? (allocationTotalAmount / budgetValue) * 100 : allocationTotalPercentage
  const barWidth = Math.min(Math.max(computedBarPercent, 0), 100)
  const displayPercent = Number.isFinite(allocationTotalPercentage)
    ? allocationTotalPercentage.toFixed(1).replace(/\.0$/, '')
    : '0'
  const currencySymbol = getCurrencySymbol(currency)

  const summaryMetrics = [
    { label: 'Total Budget', value: formatCurrency(budgetValue, currency) },
    { label: 'Allocated', value: formatCurrency(allocationTotalAmount, currency) },
    { label: 'Spent', value: formatCurrency(spentAmount, currency) },
    { label: 'Progress (%)', value: `${progressPercent}%` },
  ]

  return (
    <div className="relative grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="relative min-w-0 space-y-5 lg:col-span-8 lg:pr-5">
        {/* Budget Setup Section (Boxless) */}
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="section-title">Budget Setup</h2>
            {!canEditProject && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)] px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.12em] text-[color:var(--app-muted)]">
                <Lock className="h-3 w-3" aria-hidden="true" />
                EP Access Only
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SettingsField label="Currency" htmlFor="settings-currency">
              <SettingsSelect
                id="settings-currency"
                value={currency}
                disabled={!canEditProject}
                onChange={event => onCurrencyChange(event.target.value as ProjectCurrency)}
              >
                {PROJECT_CURRENCIES.map(item => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </SettingsSelect>
            </SettingsField>

            <SettingsField label="Total Budget" htmlFor="settings-total-budget">
              <CurrencyInput
                id="settings-total-budget"
                value={budget}
                onChange={onBudgetChange}
                currency={currency}
                disabled={!canEditProject}
                ariaLabel="Total Budget"
              />
            </SettingsField>
          </div>

          {canEditProject && (
            <div className="mt-4">
              <SettingsField label="Change Note / Reason (Optional)" htmlFor="settings-budget-reason">
                <input
                  id="settings-budget-reason"
                  type="text"
                  value={budgetChangeReason}
                  onChange={event => onBudgetReasonChange(event.target.value)}
                  placeholder="e.g., Added 2 night shoot days for Art"
                  maxLength={500}
                  className={SETTINGS_INPUT_CLASS}
                />
              </SettingsField>
            </div>
          )}

          {/* Tier-3 Allocation Progress Strip */}
          <div
            className={cn(
              'mt-4 border-l-2 bg-[color:var(--app-surface-recessed)] px-4 py-3',
              isOverAllocated ? 'border-red-500' : 'border-[color:var(--app-accent)]',
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
              <span className="text-[color:var(--app-text)] tabular-nums">
                Allocated: {formatCurrency(allocationTotalAmount, currency)} ({displayPercent}%)
              </span>
              <span
                className={cn(
                  'tabular-nums',
                  isOverAllocated ? 'font-semibold text-red-500' : 'text-[color:var(--app-muted)]',
                )}
              >
                {isOverAllocated
                  ? `Over-allocated · Remaining: ${formatCurrency(0, currency)}`
                  : `Remaining: ${formatCurrency(allocationRemaining, currency)}`}
              </span>
            </div>

            <div
              role="progressbar"
              aria-label="Budget allocation progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(barWidth)}
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[color:var(--app-hairline)]"
            >
              <div
                className={cn(
                  'h-full rounded-full transition-[width,background-color] duration-200',
                  isOverAllocated ? 'bg-red-500' : 'bg-[color:var(--app-accent)]',
                )}
                style={{ width: `${barWidth}%` }}
              />
            </div>

            {isOverAllocated && (
              <p className="mt-2 flex items-center gap-1.5 text-xs font-medium text-red-500">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Total allocation exceeds 100% of the project budget.
              </p>
            )}
          </div>
        </div>

        <TaperedDivider />

        {/* Department Allocation Ledger (View Mode / Edit Mode) */}
        <div>
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="section-title">Department Allocation</h3>
              <p className="mt-0.5 text-[13px] text-[color:var(--app-muted)]">
                {isEditingAllocations
                  ? 'Enter an amount or percentage—the other updates automatically.'
                  : 'Budget distribution across active production departments.'}
              </p>
            </div>

            {isEditingAllocations ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isSavingAllocations}
                  onClick={onCancelEditAllocations}
                  className="btn-soft h-8 px-3 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!isAllocationDirty || isSavingAllocations || isOverAllocated}
                  onClick={onSaveAllocations}
                  className="btn-primary h-8 px-3 text-xs"
                >
                  {isSavingAllocations && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  )}
                  <span>{isSavingAllocations ? 'Saving...' : 'Save Allocation'}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canEditProject || isAllocationsLoading || isAllocationsError}
                onClick={onStartEditAllocations}
                title={
                  !canEditProject
                    ? 'Only Executive Producers can edit department allocations.'
                    : 'Edit department allocations'
                }
                className="btn-soft h-8 px-3 text-xs"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>

          {isEditingAllocations && isOverAllocated && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 border-l-2 border-amber-500 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs font-medium text-amber-600 dark:text-amber-300"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Total allocation exceeds 100% of the budget. Adjust amounts or percentages to save.
              </span>
            </div>
          )}

          {isEditingAllocations && allocationSaveError && (
            <div
              role="alert"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 border-l-2 border-red-500 bg-red-500/[0.08] px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300"
            >
              <span>{allocationSaveError}</span>
              <button
                type="button"
                disabled={isSavingAllocations || isOverAllocated}
                onClick={onSaveAllocations}
                className="rounded-md border border-red-500/40 px-2.5 py-1 text-xs font-semibold hover:bg-red-500/15 disabled:opacity-50"
              >
                Retry
              </button>
            </div>
          )}

          {isEditingAllocations && (
            <div className="mb-4">
              <label
                htmlFor="settings-allocation-reason"
                className="mb-1.5 block text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]"
              >
                Allocation Change Reason (Optional)
              </label>
              <input
                id="settings-allocation-reason"
                type="text"
                value={allocationReason}
                onChange={event => onAllocationReasonChange(event.target.value)}
                disabled={isSavingAllocations}
                maxLength={500}
                placeholder="e.g., Adjusted camera & art cap for schedule change"
                className={SETTINGS_INPUT_CLASS}
              />
            </div>
          )}

          {isAllocationsLoading && (
            <p className="py-4 text-[13px] text-[color:var(--app-muted)]">
              Loading department allocations...
            </p>
          )}

          {isAllocationsError && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-l-2 border-red-500 bg-red-500/[0.08] px-4 py-3 text-[13px] text-red-600 dark:text-red-300">
              <span>Could not load department allocations.</span>
              <button
                type="button"
                onClick={onRetryAllocations}
                className="rounded-md border border-red-500/40 px-3 py-1 text-xs font-semibold hover:bg-red-500/15"
              >
                Retry
              </button>
            </div>
          )}

          {!isAllocationsLoading && !isAllocationsError && (
            <>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full table-fixed border-collapse text-left text-sm">
                  <thead>
                    <tr className={CANVAS_THEAD_ROW}>
                      <th className={cn(CANVAS_TH, 'w-[34%]')}>Department</th>
                      <th className={cn(CANVAS_TH, 'w-[40%] text-right')}>Amount</th>
                      <th className={cn(CANVAS_TH, 'w-[26%] text-right')}>Percentage (%)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ALLOCATION_DEPARTMENTS.map(item => {
                      const row = allocationRows.find(entry => entry.department === item.id) ?? {
                        department: item.id,
                        allocatedAmount: '',
                        allocatedPercentage: '',
                      }
                      const formattedReadOnlyAmount = `${currencySymbol} ${formatGroupedNumber(row.allocatedAmount || '0', currency)}`

                      return (
                        <tr key={item.id} className={CANVAS_ROW}>
                          <td className="px-3 py-3 text-[13.5px] font-medium text-[color:var(--app-text)]">
                            {item.label}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {isEditingAllocations ? (
                              <CurrencyInput
                                value={row.allocatedAmount}
                                onChange={value => onAllocationAmountChange(item.id, value)}
                                currency={currency}
                                disabled={!canEditProject || isSavingAllocations}
                                align="right"
                                ariaLabel={`${item.label} amount`}
                              />
                            ) : (
                              <span className="inline-block py-1 text-[13.5px] font-medium tabular-nums text-[color:var(--app-text)]">
                                {formattedReadOnlyAmount}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            {isEditingAllocations ? (
                              <PercentageInput
                                value={row.allocatedPercentage}
                                onChange={value => onAllocationPercentageChange(item.id, value)}
                                disabled={!canEditProject || isSavingAllocations}
                                ariaLabel={`${item.label} percentage`}
                              />
                            ) : (
                              <span className="inline-block py-1 text-[13.5px] font-medium tabular-nums text-[color:var(--app-muted)]">
                                {formatReadOnlyPercentage(row.allocatedPercentage)}
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              <div className="divide-y divide-[color:var(--app-hairline)] sm:hidden">
                {ALLOCATION_DEPARTMENTS.map(item => {
                  const row = allocationRows.find(entry => entry.department === item.id) ?? {
                    department: item.id,
                    allocatedAmount: '',
                    allocatedPercentage: '',
                  }
                  const formattedReadOnlyAmount = `${currencySymbol} ${formatGroupedNumber(row.allocatedAmount || '0', currency)}`

                  return isEditingAllocations ? (
                    <div key={item.id} className="space-y-2.5 py-3">
                      <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {item.label}
                      </p>
                      <div className="flex items-center gap-2.5">
                        <div className="min-w-0 flex-1">
                          <CurrencyInput
                            value={row.allocatedAmount}
                            onChange={value => onAllocationAmountChange(item.id, value)}
                            currency={currency}
                            disabled={!canEditProject || isSavingAllocations}
                            align="right"
                            ariaLabel={`${item.label} amount`}
                          />
                        </div>
                        <div className="w-24 shrink-0">
                          <PercentageInput
                            value={row.allocatedPercentage}
                            onChange={value => onAllocationPercentageChange(item.id, value)}
                            disabled={!canEditProject || isSavingAllocations}
                            ariaLabel={`${item.label} percentage`}
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                      <span className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                        {item.label}
                      </span>
                      <div className="text-right tabular-nums">
                        <p className="text-[13.5px] font-medium text-[color:var(--app-text)]">
                          {formattedReadOnlyAmount}
                        </p>
                        <p className="text-xs text-[color:var(--app-muted)]">
                          {formatReadOnlyPercentage(row.allocatedPercentage)}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>

        <TaperedDivider
          orientation="vertical"
          className="pointer-events-none absolute bottom-0 right-0 top-0 hidden lg:block"
        />
      </div>

      {/* Right Column: Boxless Sticky Financial Summary Rail */}
      <aside className="min-w-0 lg:sticky lg:top-24 lg:col-span-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
          Overview
        </p>
        <h2 className="mt-0.5 text-[15px] font-semibold text-[color:var(--app-text)]">
          Financial Summary
        </h2>

        <div className="mt-3 grid grid-cols-2 border-y border-[color:var(--app-border)]">
          {summaryMetrics.map((metric, index) => (
            <div
              key={metric.label}
              className={cn(
                'min-w-0 p-3.5',
                index < 2 && 'border-b border-[color:var(--app-hairline)]',
                index % 2 === 1 && 'border-l border-[color:var(--app-hairline)]',
              )}
            >
              <p className="text-[10.5px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
                {metric.label}
              </p>
              <p
                title={metric.value}
                className="mt-1 truncate text-base font-semibold tabular-nums tracking-tight text-[color:var(--app-text)] xl:text-lg"
              >
                {metric.value}
              </p>
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}
