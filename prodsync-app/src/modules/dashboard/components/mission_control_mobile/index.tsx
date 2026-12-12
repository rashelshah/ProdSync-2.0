import { formatCurrency, formatTime } from '@/utils'
import { PageHeader } from '@/components/shared/PageHeader'
import { Surface } from '@/components/shared/Surface'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import type {
  AlertItem,
  ActivityEvent,
  ApprovalRequest,
  DashboardKpis,
  DepartmentSnapshot,
  ProjectRecord,
} from '@/types'

export interface MissionControlMobileProps {
  kpis: DashboardKpis
  deptSnapshots: DepartmentSnapshot[]
  pendingApprovals: ApprovalRequest[]
  alerts: AlertItem[]
  events: ActivityEvent[]
  activeProject: ProjectRecord | null
  canSeeBudget: boolean
}

export function MissionControlMobile({
  kpis,
  pendingApprovals,
  alerts,
  events,
  activeProject,
  canSeeBudget,
}: MissionControlMobileProps) {
  const currency = activeProject?.currency ?? 'INR'
  const totalBudget = kpis?.budgetTotalUSD || activeProject?.budgetUSD || 0
  const actualSpent = kpis?.budgetActualUSD || activeProject?.spentAmount || 0

  return (
    <div className="flex min-h-screen flex-col gap-5 pb-6 md:hidden">
      <PageHeader
        eyebrow={activeProject?.status ?? 'Production'}
        title={activeProject?.name ?? 'Production Overview'}
        subtitle={`${activeProject?.location?.trim() || 'Location pending'} · ${alerts.length} alerts`}
      />

      <TaperedDivider />

      <div className="grid grid-cols-2 gap-4">
        {canSeeBudget && (
          <>
            <div className="flex min-w-0 flex-col justify-between gap-1">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                Total Budget
              </span>
              <span className="truncate text-lg font-semibold text-zinc-900 tabular-nums dark:text-white">
                {formatCurrency(totalBudget, currency)}
              </span>
            </div>
            <div className="flex min-w-0 flex-col justify-between gap-1">
              <span className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
                Actual Spent
              </span>
              <span className="truncate text-lg font-semibold text-zinc-900 tabular-nums dark:text-white">
                {formatCurrency(actualSpent, currency)}
              </span>
            </div>
          </>
        )}
        <div className="flex min-w-0 flex-col justify-between gap-1">
          <span className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
            Active Crew
          </span>
          <span className="truncate text-lg font-semibold text-zinc-900 tabular-nums dark:text-white">
            {kpis?.activeCrew ?? 0}
          </span>
        </div>
        <div className="flex min-w-0 flex-col justify-between gap-1">
          <span className="truncate text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
            Pending Approvals
          </span>
          <span className="truncate text-lg font-semibold text-zinc-900 tabular-nums dark:text-white">
            {pendingApprovals.length}
          </span>
        </div>
      </div>

      <Surface variant="raised" padding="none" className="overflow-hidden">
        <div className="border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">Priority Alerts ({alerts.length})</h3>
        </div>
        <div className="max-h-72 divide-y divide-zinc-200/70 overflow-y-auto px-4 settings-scrollbar dark:divide-zinc-800">
          {alerts.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">No active alerts.</p>
          ) : (
            alerts.slice(0, 6).map(alert => (
              <div key={alert.id} className="py-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-white">{alert.title}</p>
                  <span className={alert.severity === 'critical' ? 'text-[10.5px] font-semibold uppercase text-red-500' : 'text-[10.5px] font-semibold uppercase text-orange-500'}>
                    {alert.severity}
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-xs text-zinc-500 dark:text-zinc-400">{alert.message}</p>
              </div>
            ))
          )}
        </div>
      </Surface>

      <Surface variant="raised" padding="none" className="overflow-hidden">
        <div className="border-b border-zinc-200/80 px-4 py-3 dark:border-zinc-800">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">Recent Activity ({events.length})</h3>
        </div>
        <div className="max-h-72 divide-y divide-zinc-200/70 overflow-y-auto px-4 settings-scrollbar dark:divide-zinc-800">
          {events.length === 0 ? (
            <p className="py-6 text-center text-[13px] text-zinc-500 dark:text-zinc-400">No activity recorded yet.</p>
          ) : (
            events.slice(0, 6).map(event => (
              <div key={event.id} className="py-3">
                <p className="truncate text-[13px] font-medium text-zinc-900 dark:text-white">{event.title}</p>
                <p className="mt-0.5 text-[11px] uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  {event.module} · {formatTime(String(event.timestamp))}
                </p>
              </div>
            ))
          )}
        </div>
      </Surface>
    </div>
  )
}
