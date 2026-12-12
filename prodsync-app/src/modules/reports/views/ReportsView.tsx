import { useQuery } from '@tanstack/react-query'
import { Surface } from '@/components/shared/Surface'
import { PageLoader } from '@/components/system/SystemStates'
import { useResolvedProjectContext } from '@/features/projects/useResolvedProjectContext'
import { formatProjectPhase, useProjectWorkflow } from '@/features/workflow/projectWorkflow'
import { locationsService } from '@/services/locations.service'
import { formatCurrency } from '@/utils'
import { ReportsDashboard } from '../components/ReportsDashboard'

export function ReportsView() {
  const { activeProjectId, activeProject } = useResolvedProjectContext()
  const { phase, reportSections } = useProjectWorkflow()
  const showLocationReports = phase === 'pre_production' || phase === 'production'
  const locationsReportsQ = useQuery({
    queryKey: ['locations-reports', activeProjectId],
    queryFn: () => locationsService.getReports(activeProjectId!),
    enabled: Boolean(activeProjectId),
    staleTime: 30_000,
  })

  if (locationsReportsQ.isLoading && activeProjectId) {
    return <PageLoader open message="Loading reports..." />
  }

  return (
    <div className="space-y-6">
      <ReportsDashboard />

      <div className="mx-auto max-w-[1560px] space-y-6 px-5 pb-8 lg:px-7">
        <Surface variant="raised" padding="none" className="overflow-hidden">
          <div className="border-b border-zinc-200/80 px-5 py-3.5 dark:border-zinc-800">
            <p className="section-kicker">{formatProjectPhase(phase)} Reports</p>
            <h2 className="section-title mt-0.5">Relevant Report Sections</h2>
          </div>
          <div className="grid divide-y divide-zinc-200/70 md:grid-cols-2 md:divide-y-0 md:divide-x xl:grid-cols-3 dark:divide-zinc-800">
            {reportSections.map(section => (
              <div key={section.id} className="p-4">
                <p className="text-[13.5px] font-semibold text-zinc-900 dark:text-white">{section.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">{section.description}</p>
              </div>
            ))}
          </div>
        </Surface>

        {showLocationReports && locationsReportsQ.data && (
          <Surface variant="table" padding="none" className="overflow-hidden">
            <div className="border-b border-zinc-200/80 px-5 py-3.5 dark:border-zinc-800">
              <p className="section-kicker">Locations Reports</p>
              <h2 className="section-title mt-0.5">Compliance & Readiness</h2>
            </div>
            <div className="grid grid-cols-1 divide-y divide-zinc-200/70 sm:grid-cols-2 sm:divide-y-0 sm:divide-x xl:grid-cols-4 dark:divide-zinc-800">
              <div className="p-4 min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Permission Compliance</p>
                <p className="mt-1.5 text-lg font-semibold text-zinc-900 tabular-nums dark:text-white">
                  {locationsReportsQ.data.permissionCompliance.approved}/{locationsReportsQ.data.permissionCompliance.total}
                </p>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  {locationsReportsQ.data.permissionCompliance.expired} expired · {locationsReportsQ.data.permissionCompliance.submitted} submitted
                </p>
              </div>
              <div className="p-4 min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Location Spend</p>
                <p className="mt-1.5 text-lg font-semibold text-zinc-900 tabular-nums dark:text-white">{formatCurrency(locationsReportsQ.data.locationSpend.total, activeProject?.currency ?? 'INR')}</p>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">{locationsReportsQ.data.locationSpend.pendingApprovalCount} approvals pending</p>
              </div>
              <div className="p-4 min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Readiness Status</p>
                <p className="mt-1.5 text-[13.5px] font-semibold text-zinc-900 tabular-nums dark:text-white">
                  Ready {locationsReportsQ.data.readinessStatus.ready} · Almost {locationsReportsQ.data.readinessStatus.almostReady} · Pending {locationsReportsQ.data.readinessStatus.notReady}
                </p>
              </div>
              <div className="p-4 min-w-0">
                <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">Upload Activity</p>
                <p className="mt-1.5 text-[13.5px] font-semibold text-zinc-900 tabular-nums dark:text-white">
                  {locationsReportsQ.data.uploadActivity.mediaCount} media · {locationsReportsQ.data.uploadActivity.documentCount} docs
                </p>
              </div>
            </div>
          </Surface>
        )}
      </div>
    </div>
  )
}
