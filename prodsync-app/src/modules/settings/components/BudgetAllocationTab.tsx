import { AlertTriangle, Loader2, Lock, Pencil } from 'lucide-react'
import { Surface } from '@/components/shared/Surface'
import { cn, formatCurrency } from '@/utils'
import type { BudgetAllocationDepartment, ProjectCurrency } from '@/types'
import {
  ALLOCATION_DEPARTMENTS,
  formatGroupedNumber,
  getCurrencySymbol,
  PROJECT_CURRENCIES,
  type AllocationRowState,
} from '../types'
import { CurrencyInput, PercentageInput, SettingsField, SettingsSelect } from './SettingsControls'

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
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
      <div className="space-y-6 lg:col-span-8">
        {/* Budget Setup Card */}
        <Surface variant="table" padding="lg">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h2 className="section-title">Budget Setup</h2>
            {!canEditProject && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-100 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                <Lock className="h-3 w-3 text-zinc-400" aria-hidden="true" />
                EP Access Only
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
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
                  className="h-9 w-full rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] px-3 text-[13px] text-[color:var(--app-text)] placeholder:text-[color:var(--app-muted)] outline-none transition-colors focus:border-[color:var(--app-accent)] focus:ring-2 focus:ring-[color:var(--app-accent)]/20"
                />
              </SettingsField>
            </div>
          )}

          {/* Allocation Progress Bar */}
          <div className="mt-6 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-4 dark:border-zinc-800/80 dark:bg-zinc-900/50">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
              <span className="text-zinc-700 tabular-nums dark:text-zinc-200">
                Allocated: {formatCurrency(allocationTotalAmount, currency)} ({displayPercent}%)
              </span>
              <span
                className={cn(
                  'tabular-nums',
                  isOverAllocated
                    ? 'font-semibold text-red-600 dark:text-red-400'
                    : 'text-zinc-500 dark:text-zinc-400',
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
              className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800"
            >
              <div
                className={cn(
                  'h-full rounded-full transition-[width,background-color] duration-200',
                  isOverAllocated ? 'bg-red-500' : 'bg-orange-500',
                )}
                style={{ width: `${barWidth}%` }}
              />
            </div>

            {isOverAllocated && (
              <p className="mt-2.5 flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Total allocation exceeds 100% of the project budget.
              </p>
            )}
          </div>
        </Surface>

        {/* Department Allocation Card (View Mode / Edit Mode) */}
        <Surface variant="table" padding="lg">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="section-title">Department Allocation</h3>
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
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
                  className="rounded-lg border border-zinc-200 bg-transparent px-3.5 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!isAllocationDirty || isSavingAllocations || isOverAllocated}
                  onClick={onSaveAllocations}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-orange-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-orange-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:bg-zinc-200 disabled:text-zinc-500 dark:disabled:bg-zinc-800 dark:disabled:text-zinc-400"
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
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs font-semibold text-zinc-700 transition-colors hover:border-zinc-300 hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500/40 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-white"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Edit</span>
              </button>
            )}
          </div>

          {isEditingAllocations && isOverAllocated && (
            <div
              role="alert"
              className="mb-4 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-700 dark:text-amber-300"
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
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300"
            >
              <span>{allocationSaveError}</span>
              <button
                type="button"
                disabled={isSavingAllocations || isOverAllocated}
                onClick={onSaveAllocations}
                className="rounded-md border border-red-300 px-2.5 py-1 text-xs font-semibold hover:bg-red-100 disabled:opacity-50 dark:border-red-500/30 dark:hover:bg-red-500/20"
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
                className="h-9 w-full rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface-strong)] px-3 text-[13px] text-[color:var(--app-text)] placeholder:text-[color:var(--app-muted)] outline-none transition-colors focus:border-[color:var(--app-accent)] focus:ring-2 focus:ring-[color:var(--app-accent)]/20 disabled:opacity-60"
              />
            </div>
          )}

          {isAllocationsLoading && (
            <p className="py-4 text-sm text-zinc-500 dark:text-zinc-400">
              Loading department allocations...
            </p>
          )}

          {isAllocationsError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">
              <span>Could not load department allocations.</span>
              <button
                type="button"
                onClick={onRetryAllocations}
                className="rounded-md border border-red-300 px-3 py-1 text-xs font-semibold hover:bg-red-100 dark:border-red-500/30 dark:hover:bg-red-500/20"
              >
                Retry
              </button>
            </div>
          )}

          {!isAllocationsLoading && !isAllocationsError && (
            <>
              {/* Tablet / Desktop 3-column table */}
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full table-fixed border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-zinc-200 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                      <th className="w-[34%] pb-3 pr-3 font-semibold">Department</th>
                      <th className="w-[40%] pb-3 px-2 text-right font-semibold">Amount</th>
                      <th className="w-[26%] pb-3 pl-2 text-right font-semibold">Percentage (%)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80">
                    {ALLOCATION_DEPARTMENTS.map(item => {
                      const row = allocationRows.find(entry => entry.department === item.id) ?? {
                        department: item.id,
                        allocatedAmount: '',
                        allocatedPercentage: '',
                      }
                      const formattedReadOnlyAmount = `${currencySymbol} ${formatGroupedNumber(row.allocatedAmount || '0', currency)}`

                      return (
                        <tr
                          key={item.id}
                          className="transition-colors hover:bg-zinc-50/70 dark:hover:bg-zinc-900/35"
                        >
                          <td className="py-3 pr-3 font-medium text-zinc-900 dark:text-zinc-100">
                            {item.label}
                          </td>
                          <td className="py-2.5 px-2 text-right">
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
                              <span className="inline-block py-1.5 text-sm font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                                {formattedReadOnlyAmount}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pl-2 text-right">
                            {isEditingAllocations ? (
                              <PercentageInput
                                value={row.allocatedPercentage}
                                onChange={value => onAllocationPercentageChange(item.id, value)}
                                disabled={!canEditProject || isSavingAllocations}
                                ariaLabel={`${item.label} percentage`}
                              />
                            ) : (
                              <span className="inline-block py-1.5 text-sm font-medium tabular-nums text-zinc-500 dark:text-zinc-400">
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

              {/* Mobile compact rows (zero horizontal overflow at 375px) */}
              <div className="divide-y divide-zinc-200/80 sm:hidden dark:divide-zinc-800/80">
                {ALLOCATION_DEPARTMENTS.map(item => {
                  const row = allocationRows.find(entry => entry.department === item.id) ?? {
                    department: item.id,
                    allocatedAmount: '',
                    allocatedPercentage: '',
                  }
                  const formattedReadOnlyAmount = `${currencySymbol} ${formatGroupedNumber(row.allocatedAmount || '0', currency)}`

                  return isEditingAllocations ? (
                    <div key={item.id} className="space-y-2.5 py-3.5 first:pt-1 last:pb-1">
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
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
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                    >
                      <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {item.label}
                      </span>
                      <div className="text-right tabular-nums">
                        <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                          {formattedReadOnlyAmount}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          {formatReadOnlyPercentage(row.allocatedPercentage)}
                        </p>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </Surface>
      </div>

      {/* Right Column: Sticky Financial Summary */}
      <Surface variant="table" padding="md" className="lg:sticky lg:top-28 lg:col-span-4">
        <h2 className="section-title">Financial Summary</h2>

        <div className="mt-4 grid grid-cols-2 gap-3">
          {summaryMetrics.map(metric => (
            <div
              key={metric.label}
              className="min-w-0 rounded-xl border border-zinc-200/80 bg-zinc-50/80 p-3.5 dark:border-zinc-800/80 dark:bg-zinc-900/60"
            >
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-500 dark:text-zinc-400">
                {metric.label}
              </p>
              <p
                title={metric.value}
                className="mt-1.5 truncate text-base font-semibold tabular-nums tracking-tight text-zinc-900 xl:text-lg dark:text-white"
              >
                {metric.value}
              </p>
            </div>
          ))}
        </div>
      </Surface>
    </div>
  )
}
