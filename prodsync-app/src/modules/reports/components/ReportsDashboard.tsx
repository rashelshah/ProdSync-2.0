import { useMutation } from '@tanstack/react-query'
import { KpiCard } from '@/components/shared/KpiCard'
import { PageHeader } from '@/components/shared/PageHeader'
import { Surface } from '@/components/shared/Surface'
import { EmptyState, ErrorState, PageLoader } from '@/components/system/SystemStates'
import { showError, showLoading, showSuccess } from '@/lib/toast'
import { reportsService } from '@/services/reports.service'
import { formatCurrency, formatDate, formatTime } from '@/utils'
import { useReportsData } from '../hooks/useReportsData'
import { AlertsPanel } from './AlertsPanel'
import { BudgetComparison } from './BudgetComparison'
import { BurnChart } from './BurnChart'
import { DepartmentBreakdown } from './DepartmentBreakdown'

function healthLabel(value: 'green' | 'yellow' | 'red') {
  if (value === 'red') return 'Critical'
  if (value === 'yellow') return 'Watchlist'
  return 'Stable'
}

export function ReportsDashboard() {
  const {
    activeProjectId,
    activeProject,
    summary,
    burnChart,
    departments,
    alerts,
    isLoading,
    isError,
  } = useReportsData()

  const exportMutation = useMutation({
    mutationFn: async (type: 'pdf' | 'csv' | 'xlsx') => {
      if (!activeProjectId) {
        throw new Error('Select a project before exporting reports.')
      }

      await reportsService.exportReport(activeProjectId, type)
    },
  })

  async function handleExport(type: 'pdf' | 'csv') {
    const toastId = `reports-export-${type}`
    showLoading(`Preparing ${type.toUpperCase()} export...`, { id: toastId })

    try {
      await exportMutation.mutateAsync(type)
      showSuccess(`${type.toUpperCase()} export downloaded.`, { id: toastId })
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Export failed.', { id: toastId })
    }
  }

  async function handleBudgetSheetExport() {
    const toastId = 'reports-export-xlsx'
    showLoading('Preparing budget workbook...', { id: toastId })

    try {
      await exportMutation.mutateAsync('xlsx')
      showSuccess('Budget workbook downloaded.', { id: toastId })
    } catch (error) {
      showError(error instanceof Error ? error.message : 'Export failed.', { id: toastId })
    }
  }

  if (isLoading) return <PageLoader open message="Loading reports and insights..." />
  if (isError || !summary) return <ErrorState message="Failed to load reports" />

  const hasData = burnChart.length > 0 || departments.some(row => row.spent > 0 || row.pendingApprovals > 0 || row.overtimeLiability > 0)

  return (
    <div className="page-shell space-y-6 md:space-y-0 pb-safe">
      <div className="md:hidden mt-2 px-1 pb-16">
        <div className="px-3">
          <PageHeader
            eyebrow="Financial Engine"
            title="Reports & Insights"
            subtitle={`Reporting for ${activeProject?.name ?? 'the active project'}.`}
          />
        </div>

        <div className="animate-in fade-in slide-in-from-bottom-2 duration-300 space-y-6 px-3 pt-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button className="btn-soft justify-center" onClick={() => handleExport('csv')} disabled={exportMutation.isPending}>
              <span className="material-symbols-outlined text-[16px]">table_view</span>
              Export CSV
            </button>
            <button className="btn-soft justify-center" onClick={() => void handleBudgetSheetExport()} disabled={exportMutation.isPending}>
              <span className="material-symbols-outlined text-[16px]">grid_on</span>
              Budget Sheet
            </button>
            <button className="btn-primary justify-center" onClick={() => handleExport('pdf')} disabled={exportMutation.isPending}>
              <span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>
              Export PDF
            </button>
            <button className="flex-1 flex justify-center items-center gap-2 rounded-[20px] bg-white dark:bg-zinc-900 border border-orange-200 dark:border-orange-500/30 px-4 py-3 text-[11px] font-bold uppercase tracking-widest text-orange-600 dark:text-orange-300 shadow-sm" onClick={() => void handleBudgetSheetExport()} disabled={exportMutation.isPending}>
              <span className="material-symbols-outlined text-[16px]">grid_on</span>
              Budget Sheet
            </button>
          </div>

          <section className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-lg font-bold tracking-tight text-zinc-900 dark:text-white">Statistics</h2>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[
                { label: 'Total Spend', value: formatCurrency(summary.totalSpend) },
                { label: 'Budget', value: formatCurrency(summary.budget) },
                { label: 'Variance', value: formatCurrency(summary.variance) },
                { label: 'Cash Flow', value: formatCurrency(summary.cashFlow) },
                { label: 'Predicted Total', value: formatCurrency(summary.predictedTotal) },
                { label: 'OT Liability', value: formatCurrency(summary.overtimeLiability) },
              ].map(card => (
                <div
                  key={card.label}
                  className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-4 rounded-xl min-w-0 flex flex-col justify-between gap-1"
                >
                  <span title={card.label} className="truncate text-zinc-500 text-[11px] font-medium uppercase tracking-wider">{card.label}</span>
                  <div className="text-lg font-semibold tabular-nums text-zinc-900 dark:text-white truncate">{card.value}</div>
                </div>
              ))}
            </div>
          </section>

          {!hasData ? (
            <Surface variant="table" padding="md">
              <EmptyState
                icon="analytics"
                title="No reporting activity yet"
                description="Financial and attendance metrics will appear here once entries are logged."
              />
            </Surface>
          ) : (
            <div className="flex flex-col gap-6">
              <BurnChart data={burnChart} />
              <AlertsPanel alerts={alerts} />
              <DepartmentBreakdown departments={departments} />
              <BudgetComparison departments={departments} variant="mobile" />
            </div>
          )}
        </div>
      </div>

      <div className="hidden md:block space-y-6">
        <PageHeader
          eyebrow="Financial Engine"
          title="Reports & Insights"
          subtitle={`Financial and operational visibility for ${activeProject?.name ?? 'the active project'}.`}
          actions={
            <>
              <button className="btn-soft" onClick={() => handleExport('csv')} disabled={exportMutation.isPending}>
                <span className="material-symbols-outlined text-[16px]">table_view</span>
                Export CSV
              </button>
              <button className="btn-soft" onClick={() => void handleBudgetSheetExport()} disabled={exportMutation.isPending}>
                <span className="material-symbols-outlined text-[16px]">grid_on</span>
                Budget Sheet
              </button>
              <button className="btn-primary" onClick={() => handleExport('pdf')} disabled={exportMutation.isPending}>
                <span className="material-symbols-outlined text-[16px]">picture_as_pdf</span>
                Export PDF
              </button>
            </>
          }
        />

        <Surface variant="inverse" padding="md" className="overflow-hidden">
          <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr] lg:items-center">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-white/60 dark:text-zinc-500">Summary Posture</p>
              <h2 className="mt-1.5 text-xl font-semibold tracking-tight text-white dark:text-zinc-950 sm:text-2xl">
                {healthLabel(summary.health)} reporting posture
              </h2>
              <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/75 dark:text-zinc-600">
                Spend is at {summary.budget > 0 ? `${Math.round((summary.totalSpend / summary.budget) * 100)}%` : '0%'} of tracked budget with{' '}
                {alerts.length} active signals and {summary.activeCrewCount} crew influencing OT liability.
              </p>
            </div>

            <div className="grid grid-cols-2 divide-x divide-white/15 dark:divide-zinc-900/15">
              <div className="pr-4">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-white/60 dark:text-zinc-500">Scope</p>
                <p className="mt-1 text-sm font-semibold text-white dark:text-zinc-950">{summary.scope.label}</p>
                <p className="mt-0.5 text-xs text-white/70 dark:text-zinc-600">{activeProject?.location || 'Location pending'}</p>
              </div>
              <div className="pl-4">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-white/60 dark:text-zinc-500">Snapshot</p>
                <p className="mt-1 text-sm font-semibold text-white dark:text-zinc-950 tabular-nums">{formatDate(summary.lastUpdated)}</p>
                <p className="mt-0.5 text-xs text-white/70 dark:text-zinc-600 tabular-nums">{formatTime(summary.lastUpdated)} IST</p>
              </div>
            </div>
          </div>
        </Surface>

        {!hasData ? (
          <Surface variant="table" padding="md">
            <EmptyState
              icon="analytics"
              title="No reporting activity yet"
              description="Financial and attendance insights will appear here once activity is recorded."
            />
          </Surface>
        ) : (
          <>
            <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-6">
              <KpiCard label="Total Spend" value={formatCurrency(summary.totalSpend)} subLabel={summary.scope.label} />
              <KpiCard label="Budget" value={formatCurrency(summary.budget)} subLabel={`${healthLabel(summary.health)} posture`} />
              <KpiCard label="Variance" value={formatCurrency(summary.variance)} subLabel={summary.variance > 0 ? 'Over allocation' : 'Within guardrails'} subType={summary.variance > 0 ? 'critical' : 'success'} />
              <KpiCard label="Cash Flow" value={formatCurrency(summary.cashFlow)} subLabel="Budget remaining after commitments" />
              <KpiCard label="Predicted Total" value={formatCurrency(summary.predictedTotal)} subLabel="Run-rate projection" accentColor="#18181b" />
              <KpiCard label="OT Liability" value={formatCurrency(summary.overtimeLiability)} subLabel={`${summary.activeCrewCount} crew active`} subType={summary.overtimeLiability > 0 ? 'warning' : 'default'} />
            </section>

            <div className="grid gap-6 xl:grid-cols-[1.35fr_0.95fr]">
              <BurnChart data={burnChart} />
              <AlertsPanel alerts={alerts} />
            </div>

            <div className="grid gap-6 xl:grid-cols-2">
              <DepartmentBreakdown departments={departments} />
              <BudgetComparison departments={departments} />
            </div>
          </>
        )}
      </div>
    </div>
  )
}
