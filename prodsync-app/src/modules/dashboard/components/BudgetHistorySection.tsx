import { Fragment, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, ExternalLink, History } from 'lucide-react'
import { AppModal } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { TablePagination } from '@/components/shared/TablePagination'
import { FORM_BTN_SECONDARY } from '@/components/shared/formClasses'
import { projectsService } from '@/services/projects.service'
import type { ProjectBudgetHistoryItem, ProjectCurrency } from '@/types'
import { cn, formatCurrency, formatDate } from '@/utils'

type EventFilter = 'all' | 'total_budget_updated' | 'dept_allocation_updated' | 'expenses'

const EVENT_FILTER_PILLS: Array<{ id: EventFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'total_budget_updated', label: 'Budget' },
  { id: 'dept_allocation_updated', label: 'Allocations' },
  { id: 'expenses', label: 'Expenses' },
]

const DEPARTMENT_FILTER_OPTIONS = [
  { value: 'all', label: 'All Departments' },
  { value: 'production', label: 'Production' },
  { value: 'camera', label: 'Camera' },
  { value: 'art', label: 'Art' },
  { value: 'crew', label: 'Crew' },
  { value: 'transport', label: 'Transport' },
  { value: 'wardrobe', label: 'Wardrobe' },
  { value: 'post', label: 'Post' },
] as const

function formatEventLabel(item: ProjectBudgetHistoryItem): string {
  switch (item.eventType) {
    case 'total_budget_updated':
      return 'Total Budget Updated'
    case 'dept_allocation_updated':
      return item.department ? `${labelizeDepartment(item.department)} Cap Updated` : 'Allocation Updated'
    case 'expense_logged':
      return item.department ? `${labelizeDepartment(item.department)} Expense Logged` : 'Expense Logged'
    case 'expense_approved':
      return item.department ? `${labelizeDepartment(item.department)} Expense Approved` : 'Expense Approved'
    case 'expense_removed':
      return item.department ? `${labelizeDepartment(item.department)} Expense Removed` : 'Expense Removed'
    default:
      return 'Budget Change'
  }
}

function labelizeDepartment(dept: string): string {
  return dept.charAt(0).toUpperCase() + dept.slice(1)
}

function formatDeltaBadge(item: ProjectBudgetHistoryItem, fallbackCurrency: ProjectCurrency) {
  const currency = (item.currency || fallbackCurrency) as ProjectCurrency
  const delta = item.deltaAmount
  const abs = Math.abs(delta)
  if (abs < 0.01) {
    return formatCurrency(item.newAmount, currency)
  }
  const sign = delta > 0 ? '+' : '−'
  return `${sign}${formatCurrency(abs, currency)}`
}

export function BudgetHistoryTable({
  projectId,
  currency,
  defaultPageSize = 5,
  onOpenFullAudit,
}: {
  projectId?: string | null
  currency: ProjectCurrency
  defaultPageSize?: number
  onOpenFullAudit?: () => void
}) {
  const [eventFilter, setEventFilter] = useState<EventFilter>('all')
  const [departmentFilter, setDepartmentFilter] = useState<string>('all')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(defaultPageSize)
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const historyQ = useQuery({
    queryKey: ['budget-history', projectId, page, pageSize, eventFilter, departmentFilter],
    queryFn: () =>
      projectsService.getBudgetHistory(projectId!, {
        page,
        pageSize,
        eventType: eventFilter,
        department: departmentFilter,
      }),
    enabled: Boolean(projectId),
    staleTime: 15_000,
  })

  const items = historyQ.data?.items ?? []
  const total = historyQ.data?.total ?? 0

  return (
    <div className="space-y-3">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] p-0.5">
          {EVENT_FILTER_PILLS.map((pill) => {
            const active = eventFilter === pill.id
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => {
                  setEventFilter(pill.id)
                  setPage(1)
                  setExpandedId(null)
                }}
                className={cn(
                  'h-7 rounded-md px-2.5 text-[11.5px] font-medium transition-colors',
                  active
                    ? 'bg-[color:var(--app-accent-soft)] text-[color:var(--app-accent-soft-text)]'
                    : 'text-[color:var(--app-muted)] hover:text-[color:var(--app-text)]',
                )}
              >
                {pill.label}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-2">
          <AppSelect
            size="sm"
            value={departmentFilter}
            onChange={(next) => {
              setDepartmentFilter(next)
              setPage(1)
              setExpandedId(null)
            }}
            ariaLabel="Filter budget history by department"
            className="w-40"
            options={DEPARTMENT_FILTER_OPTIONS}
          />

          {onOpenFullAudit ? (
            <button
              type="button"
              onClick={onOpenFullAudit}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[color:var(--app-border)] bg-transparent px-2.5 text-[11.5px] font-medium text-[color:var(--app-text)] transition-colors hover:bg-[color:var(--app-surface-muted)]"
            >
              <span>View Full Audit</span>
              <ExternalLink className="h-3 w-3 text-[color:var(--app-muted)]" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Tier-2 Hairline Table */}
      {historyQ.isLoading ? (
        <div className="space-y-2 py-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div
              key={idx}
              className="h-11 animate-pulse rounded-lg bg-[color:var(--app-surface-recessed)]"
            />
          ))}
        </div>
      ) : historyQ.isError ? (
        <div className="border-l-2 border-red-500/70 bg-[color:var(--app-danger-soft)] px-3.5 py-2.5 text-[12.5px] text-red-500 dark:text-red-400">
          Could not load budget revision history.
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-9 text-center">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[color:var(--app-border)] bg-[color:var(--app-surface)] text-[color:var(--app-muted)]">
            <History className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-[13px] font-medium text-[color:var(--app-text)]">
            No budget revisions recorded
          </p>
          <p className="mt-0.5 max-w-xs text-[12px] text-[color:var(--app-muted)]">
            Changes to total budget, department allocations, and approved expenses appear here.
          </p>
        </div>
      ) : (
        <div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] border-collapse text-left">
              <thead>
                <tr className="border-y border-[color:var(--app-border)] bg-[color:var(--app-surface-recessed)]">
                  <th className="px-3 py-2 text-[10.5px] font-medium uppercase tracking-wider text-[color:var(--app-muted)]">
                    Date &amp; Actor
                  </th>
                  <th className="px-3 py-2 text-[10.5px] font-medium uppercase tracking-wider text-[color:var(--app-muted)]">
                    Event
                  </th>
                  <th className="px-3 py-2 text-right text-[10.5px] font-medium uppercase tracking-wider text-[color:var(--app-muted)]">
                    Delta / Amount
                  </th>
                  <th className="w-8 px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const isExpanded = expandedId === item.id
                  const itemCurrency = (item.currency || currency) as ProjectCurrency
                  const isReduction =
                    item.eventType === 'expense_removed' || item.deltaAmount < 0

                  return (
                    <Fragment key={item.id}>
                      <tr
                        onClick={() => setExpandedId(curr => (curr === item.id ? null : item.id))}
                        className="cursor-pointer border-b border-[color:var(--app-hairline)] transition-colors hover:bg-[color:var(--app-surface-recessed)]"
                      >
                        <td className="px-3 py-2.5 align-middle">
                          <p className="truncate text-[12.5px] font-medium text-[color:var(--app-text)]">
                            {item.changedByName}
                          </p>
                          <p className="truncate text-[11px] text-[color:var(--app-muted)]">
                            {formatDate(item.createdAt)}
                            {item.changedByRole ? ` · ${item.changedByRole}` : ''}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <p className="truncate text-[12.5px] text-[color:var(--app-text)]">
                            {formatEventLabel(item)}
                          </p>
                          {item.reason ? (
                            <p className="max-w-[240px] truncate text-[11px] text-[color:var(--app-muted)]">
                              {item.reason}
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 text-right align-middle tabular-nums">
                          <span
                            className={cn(
                              'text-[12.5px] font-semibold',
                              item.eventType === 'expense_removed'
                                ? 'text-red-500 dark:text-red-400'
                                : isReduction
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : item.eventType === 'total_budget_updated' ||
                                      item.eventType === 'dept_allocation_updated'
                                    ? 'text-[color:var(--app-accent-soft-text)]'
                                    : 'text-[color:var(--app-text)]',
                            )}
                          >
                            {formatDeltaBadge(item, itemCurrency)}
                          </span>
                          <p className="text-[11px] text-[color:var(--app-muted)]">
                            {formatCurrency(item.newAmount, itemCurrency)}
                          </p>
                        </td>
                        <td className="px-2 py-2.5 text-right align-middle text-[color:var(--app-muted)]">
                          {isExpanded ? (
                            <ChevronDown className="inline h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="inline h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </td>
                      </tr>

                      {isExpanded ? (
                        <tr className="border-b border-[color:var(--app-hairline)] bg-[color:var(--app-surface-recessed)]">
                          <td colSpan={4} className="border-l-2 border-[color:var(--app-accent)] px-4 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                              <div className="flex flex-wrap items-center gap-4 tabular-nums">
                                <span className="text-[color:var(--app-muted)]">
                                  Previous:{' '}
                                  <strong className="font-medium text-[color:var(--app-text)]">
                                    {formatCurrency(item.previousAmount, itemCurrency)}
                                  </strong>
                                </span>
                                <span className="text-[color:var(--app-muted)]">
                                  New:{' '}
                                  <strong className="font-medium text-[color:var(--app-text)]">
                                    {formatCurrency(item.newAmount, itemCurrency)}
                                  </strong>
                                </span>
                              </div>
                              <span className="text-[11px] text-[color:var(--app-muted)]">
                                Logged {new Date(item.createdAt).toLocaleString()}
                              </span>
                            </div>
                            <p className="mt-1.5 text-[12px] text-[color:var(--app-text-secondary)]">
                              <span className="font-medium text-[color:var(--app-muted)]">Reason / Note: </span>
                              {item.reason?.trim() || 'No change note provided.'}
                            </p>
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>

          <TablePagination
            page={page}
            pageSize={pageSize}
            totalItems={total}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize)
              setPage(1)
            }}
            itemLabel="revisions"
          />
        </div>
      )}
    </div>
  )
}

export function BudgetAuditModal({
  open,
  onClose,
  projectId,
  projectName,
  currency,
}: {
  open: boolean
  onClose: () => void
  projectId?: string | null
  projectName?: string
  currency: ProjectCurrency
}) {
  return (
    <AppModal
      open={open}
      onClose={onClose}
      kicker="FINANCIAL AUDIT LOG"
      title={projectName ? `${projectName} — Budget History` : 'Budget Revision Audit'}
      subtitle="Chronological trail of budget cap revisions, department allocations, and expense milestones."
      maxWidthClassName="max-w-4xl"
      footer={
        <button type="button" onClick={onClose} className={FORM_BTN_SECONDARY}>
          Close
        </button>
      }
    >
      <BudgetHistoryTable projectId={projectId} currency={currency} defaultPageSize={10} />
    </AppModal>
  )
}
