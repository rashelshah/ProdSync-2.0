import { ArrowRight, Check, Eye, ShieldAlert } from 'lucide-react'
import { ActionMenu } from '@/components/shared/ActionMenu'
import { CANVAS_ROW, CANVAS_TH, CANVAS_THEAD_ROW } from '@/components/shared/DepartmentCanvas'
import { formatPriorityLabel } from '@/modules/approvals/utils/formatPriorityLabel'
import type { ApprovalRequest, ProjectCurrency } from '@/types'
import { cn, formatCurrency, timeAgo } from '@/utils'

function buildStageChain(item: ApprovalRequest) {
  const ws = item.workflowStatus ?? 'pending'
  if (ws === 'pending_art_director') {
    return {
      firstLabel: 'Art Director',
      firstState: 'waiting' as const,
      secondLabel: 'Executive Producer',
      secondState: 'upcoming' as const,
      tooltip: 'Awaiting Art Director review before Executive Producer sign-off unlocks.',
    }
  }
  if (ws === 'pending_dop') {
    return {
      firstLabel: 'DOP',
      firstState: 'waiting' as const,
      secondLabel: 'Executive Producer',
      secondState: 'upcoming' as const,
      tooltip: 'Awaiting DOP sign-off before Executive Producer approval unlocks.',
    }
  }
  if (ws === 'pending_producer') {
    const firstStage = item.sourceModule === 'camera' ? 'DOP' : 'HOD'
    return {
      firstLabel: firstStage,
      firstState: 'done' as const,
      secondLabel: 'Executive Producer',
      secondState: 'ready' as const,
      tooltip: `${firstStage} cleared. Ready for Executive Producer sign-off.`,
    }
  }
  return {
    firstLabel: 'Department',
    firstState: 'done' as const,
    secondLabel: 'Executive Producer',
    secondState: 'ready' as const,
    tooltip: 'Ready for Executive Producer / Line Producer decision.',
  }
}

export function StageChainIndicator({ item }: { item: ApprovalRequest }) {
  const chain = buildStageChain(item)
  return (
    <div
      title={chain.tooltip}
      className="inline-flex flex-wrap items-center gap-1.5 text-[12px] text-[color:var(--app-text-secondary)]"
    >
      <span className="inline-flex items-center gap-1">
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            chain.firstState === 'done'
              ? 'bg-emerald-500'
              : 'bg-[color:var(--app-accent)]',
          )}
          aria-hidden="true"
        />
        <span className={chain.firstState === 'waiting' ? 'font-medium text-[color:var(--app-text)]' : ''}>
          {chain.firstLabel}
          {chain.firstState === 'waiting' ? ' (Waiting)' : ''}
        </span>
      </span>
      <ArrowRight className="h-3 w-3 shrink-0 text-[color:var(--app-muted)]" aria-hidden="true" />
      <span className="inline-flex items-center gap-1">
        <span
          className={cn(
            'h-1.5 w-1.5 rounded-full',
            chain.secondState === 'ready'
              ? 'bg-[color:var(--app-accent)]'
              : 'border border-[color:var(--app-muted)] bg-transparent',
          )}
          aria-hidden="true"
        />
        <span className={chain.secondState === 'ready' ? 'font-medium text-[color:var(--app-text)]' : 'text-[color:var(--app-muted)]'}>
          {chain.secondLabel}
          {chain.secondState === 'ready' ? ' (Ready)' : ''}
        </span>
      </span>
    </div>
  )
}

/** Props only, so the landing page can show the same table on sample data. */
export function PendingApprovalsTable({
  items, currency, canDecide, canOverrideAll, activeAction, selectedIds,
  onToggleAll, onToggle, onInspect, onApprove, onDeny, onOverride,
}: {
  items: ApprovalRequest[]
  currency: ProjectCurrency
  canDecide: boolean
  canOverrideAll: boolean
  activeAction: string | null
  selectedIds: Set<string>
  onToggleAll: () => void
  onToggle: (id: string) => void
  onInspect: (item: ApprovalRequest) => void
  onApprove: (item: ApprovalRequest) => void
  onDeny: (item: ApprovalRequest) => void
  onOverride: (item: ApprovalRequest) => void
}) {
  const actionableIds = items.filter(item => item.canAct !== false).map(item => item.id)
  const allSelected = actionableIds.length > 0 && actionableIds.every(id => selectedIds.has(id))

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[780px] border-collapse text-left">
        <thead>
          <tr className={CANVAS_THEAD_ROW}>
            <th className={cn(CANVAS_TH, 'w-10')}>
              {canDecide ? (
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={actionableIds.length === 0}
                  onChange={onToggleAll}
                  aria-label="Select all actionable requests on page"
                  className="h-4 w-4 rounded border-[color:var(--app-border-strong)] accent-[color:var(--app-accent)] disabled:opacity-40"
                />
              ) : null}
            </th>
            <th className={CANVAS_TH}>Request &amp; Department</th>
            <th className={cn(CANVAS_TH, 'text-right')}>Amount &amp; Summary</th>
            <th className={CANVAS_TH}>Approval Stage</th>
            <th className={cn(CANVAS_TH, 'text-right')}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {items.map(item => {
            const actionable = item.canAct !== false
            const allowOverride = Boolean(item.canOverride ?? canOverrideAll) && !actionable
            const isBusy =
              activeAction === `approve-${item.id}` ||
              activeAction === `reject-${item.id}` ||
              activeAction === `override-${item.id}`

            return (
              <tr
                key={item.id}
                onClick={() => onInspect(item)}
                className={cn(CANVAS_ROW, 'cursor-pointer')}
              >
                <td
                  className="px-3 py-3 align-middle"
                  onClick={e => e.stopPropagation()}
                >
                  {canDecide ? (
                    <input
                      type="checkbox"
                      checked={selectedIds.has(item.id)}
                      disabled={!actionable || activeAction !== null}
                      onChange={() => onToggle(item.id)}
                      aria-label={`Select ${item.type}`}
                      className="h-4 w-4 rounded border-[color:var(--app-border-strong)] accent-[color:var(--app-accent)] disabled:opacity-35"
                    />
                  ) : null}
                </td>

                <td className="max-w-[290px] px-3 py-3 align-middle">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[13.5px] font-medium text-[color:var(--app-text)]">
                      {item.type}
                    </span>
                    <span className="rounded-md bg-[color:var(--app-surface-recessed)] px-1.5 py-0.5 text-[10.5px] font-medium uppercase tracking-wider text-[color:var(--app-text-secondary)]">
                      {(item.sourceModule || item.department || 'Production').replace(/_/g, ' ')}
                    </span>
                    {(item.priority === 'emergency' || item.priority === 'high') && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-[color:var(--app-accent-soft-border)] bg-[color:var(--app-accent-soft)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[color:var(--app-accent-soft-text)]">
                        {formatPriorityLabel(item.priority)}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-[12px] text-[color:var(--app-muted)]">
                    {item.requestedBy} · {timeAgo(item.timestamp)}
                  </p>
                </td>

                <td className="max-w-[220px] px-3 py-3 text-right align-middle">
                  <p className="text-[13.5px] font-semibold tabular-nums text-[color:var(--app-text)]">
                    {formatCurrency(item.amountINR, currency)}
                  </p>
                  <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--app-muted)]">
                    {item.ocrStatus === 'missing'
                      ? 'Missing receipt'
                      : item.description || item.notes || 'Ready for review'}
                  </p>
                </td>

                <td className="px-3 py-3 align-middle">
                  <StageChainIndicator item={item} />
                </td>

                <td
                  className="px-3 py-3 text-right align-middle"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="inline-flex items-center justify-end gap-1.5">
                    {actionable && canDecide ? (
                      <>
                        <button
                          type="button"
                          disabled={activeAction !== null}
                          onClick={() => onApprove(item)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/[0.08] px-2.5 text-[12px] font-medium text-emerald-700 transition-colors hover:bg-emerald-500/15 disabled:opacity-50 dark:text-emerald-300"
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>{isBusy && activeAction === `approve-${item.id}` ? 'Saving...' : 'Approve'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={activeAction !== null}
                          onClick={() => onDeny(item)}
                          className="inline-flex h-8 items-center rounded-lg border border-red-500/25 px-2.5 text-[12px] font-medium text-red-600 transition-colors hover:border-red-500/45 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                        >
                          Deny
                        </button>
                      </>
                    ) : null}

                    <button
                      type="button"
                      onClick={() => onInspect(item)}
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-[color:var(--app-border)] px-2.5 text-[12px] font-medium text-[color:var(--app-text-secondary)] transition-colors hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]"
                    >
                      <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Inspect</span>
                    </button>

                    {allowOverride ? (
                      <ActionMenu
                        triggerLabel={`More actions for ${item.type}`}
                        triggerClassName="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[color:var(--app-border)] text-[color:var(--app-muted)] transition-colors hover:border-[color:var(--app-border-strong)] hover:text-[color:var(--app-text)]"
                        items={[
                          {
                            id: 'ep-override',
                            label: 'EP Escalation Override',
                            icon: <ShieldAlert className="h-3.5 w-3.5" strokeWidth={1.75} />,
                            onSelect: () => onOverride(item),
                          },
                        ]}
                      />
                    ) : null}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
