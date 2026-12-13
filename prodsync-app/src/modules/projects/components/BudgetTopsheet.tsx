import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, DollarSign, Euro, FileText, Hash, IdCard, IndianRupee, Table2 } from 'lucide-react'
import { useProjectUser } from '@/features/projects/useProjectUser'
import { SheetHeadCell } from '@/modules/projects/components/BudgetSheet'
import { buildTopsheet, type TopsheetStep } from '@/modules/projects/utils/budgetSheetGrid'
import { reportsService } from '@/services/reports.service'
import { cn, formatCurrency } from '@/utils'
import type { ProjectCurrency } from '@/types'

/** Share of the estimate already spent: green while there is room, orange close to the limit, red past it. */
function VarianceBar({ estimate, actual }: { estimate: number; actual: number | null }) {
  if (actual === null || (estimate <= 0 && actual <= 0)) return <span className="opacity-40">—</span>
  const percent = estimate > 0 ? Math.round((actual / estimate) * 100) : 100
  const over = actual > estimate
  return (
    <span className="flex items-center gap-3" title={over ? 'Over the estimate' : 'Spent so far'}>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-current/15">
        <span className={cn('block h-full rounded-full', over ? 'bg-red-500' : percent >= 90 ? 'bg-orange-500' : 'bg-emerald-500')} style={{ width: `${Math.min(percent, 100)}%` }} />
      </span>
      <span className="w-11 text-right text-[12px]">{estimate > 0 ? `${percent}%` : 'Over'}</span>
    </span>
  )
}

export function BudgetTopsheet({ projectId, crew, cast, expense, currency, onOpen }: {
  projectId: string
  crew: Parameters<typeof buildTopsheet>[0]['crew']
  cast: Parameters<typeof buildTopsheet>[0]['cast']
  expense: Parameters<typeof buildTopsheet>[0]['expense']
  currency: ProjectCurrency
  onOpen: (step: TopsheetStep) => void
}) {
  const canViewReports = Boolean(useProjectUser()?.modules.includes('reports'))
  const spendQ = useQuery({
    queryKey: ['reports-departments', projectId],
    queryFn: () => reportsService.getDepartments(projectId),
    enabled: canViewReports,
    staleTime: 30_000,
  })
  const spend = spendQ.data ? Object.fromEntries(spendQ.data.map(row => [row.department, row.spent])) : null
  const sections = buildTopsheet({ crew, cast, expense, spend })
  const estimate = sections.reduce((sum, section) => sum + section.estimate, 0)
  const actual = spend ? sections.reduce((sum, section) => sum + (section.actual ?? 0), 0) : null

  const money = (amount: number | null) => amount === null ? '—' : formatCurrency(amount, currency, 2)
  const zero = (amount: number | null) => !amount && 'is-zero'
  const CurrencyIcon = { INR: IndianRupee, USD: DollarSign, EUR: Euro }[currency] ?? IndianRupee

  return (
    <div className="sheet-body">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-b border-[color:var(--app-border)] px-3 py-2">
        <span className="inline-flex h-8 items-center gap-2 text-[13px] font-semibold text-[color:var(--app-text)]">
          <Table2 className="h-4 w-4 text-emerald-500" strokeWidth={1.75} aria-hidden="true" />
          Topsheet
        </span>
        <span className="text-[12px] text-[color:var(--app-muted)]">
          {!canViewReports ? 'Actuals need access to Reports.' : spendQ.isError ? 'Actuals could not be loaded.' : spendQ.isLoading ? 'Loading actuals…' : 'Actuals come from Reports. Crew wages are tracked as one total.'}
        </span>
      </div>
      <div className="sheet-scroll">
        <table className="sheet-table" style={{ minWidth: 'calc(var(--sheet-acct) + var(--sheet-name) + 600px)' }} aria-label="Topsheet">
          <colgroup>
            <col style={{ width: 'var(--sheet-acct)' }} /><col /><col style={{ width: 90 }} /><col style={{ width: 160 }} /><col style={{ width: 160 }} /><col style={{ width: 190 }} />
          </colgroup>
          <thead>
            <tr>
              <SheetHeadCell icon={IdCard} className="sheet-pin-1 sheet-num">Acct</SheetHeadCell>
              <SheetHeadCell icon={FileText} className="sheet-pin-2">Description</SheetHeadCell>
              <SheetHeadCell icon={Hash} className="sheet-num">Lines</SheetHeadCell>
              <SheetHeadCell icon={CurrencyIcon} className="sheet-num tone-estimate">Estimate</SheetHeadCell>
              <SheetHeadCell icon={CurrencyIcon} className="sheet-num tone-actual">Actuals</SheetHeadCell>
              <SheetHeadCell icon={CurrencyIcon}>Variance</SheetHeadCell>
            </tr>
          </thead>
          <tbody>
            {sections.map(section => (
              <Fragment key={section.step}>
                {section.rows.map((row, index) => (
                  <tr key={`${row.acct}-${index}`} className="group">
                    <td className="sheet-pin-1 sheet-num text-[color:var(--app-text-secondary)]">{row.acct}</td>
                    <td className="sheet-pin-2 font-semibold">
                      <button type="button" onClick={() => onOpen(section.step)} title={`Open ${section.name}`} className="flex h-full w-full items-center justify-between gap-2 text-left font-semibold outline-none focus-visible:underline">
                        <span className="truncate">{row.name}</span>
                        <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100" aria-hidden="true" />
                      </button>
                    </td>
                    <td className={cn('sheet-num', zero(row.lines))}>{row.lines || '—'}</td>
                    <td className={cn('sheet-num tone-estimate', zero(row.estimate))}>{money(row.estimate)}</td>
                    <td className={cn('sheet-num tone-actual', zero(row.actual))}>{money(row.actual)}</td>
                    <td><VarianceBar estimate={row.estimate} actual={row.actual} /></td>
                  </tr>
                ))}
                <tr className="sheet-total">
                  <td className="sheet-pin-1" />
                  <td className="sheet-pin-2 uppercase">{section.name} total</td>
                  <td className="sheet-num">{section.rows.reduce((sum, row) => sum + row.lines, 0)}</td>
                  <td className="sheet-num">{money(section.estimate)}</td>
                  <td className="sheet-num">{money(section.actual)}</td>
                  <td><VarianceBar estimate={section.estimate} actual={section.actual} /></td>
                </tr>
              </Fragment>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="sheet-pin-1" />
              <td className="sheet-pin-2">Grand Total</td>
              <td className="sheet-num">{sections.reduce((sum, section) => sum + section.rows.reduce((count, row) => count + row.lines, 0), 0)}</td>
              <td className="sheet-num tone-estimate">{money(estimate)}</td>
              <td className="sheet-num tone-actual">{money(actual)}</td>
              <td className={actual !== null && actual > estimate ? 'text-red-600 dark:text-red-400' : undefined}>{actual === null ? '—' : money(estimate - actual)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}
