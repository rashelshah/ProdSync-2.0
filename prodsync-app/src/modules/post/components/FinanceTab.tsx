import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Download, Plus, SlidersHorizontal } from 'lucide-react'
import { AppDrawer, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { AppTooltip } from '@/components/shared/AppTooltip'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { TaperedDivider } from '@/components/shared/TaperedDivider'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { useTheme } from '@/components/theme/ThemeProvider'
import { resolveErrorMessage } from '@/lib/toast'
import { changedFields, money, today } from '@/modules/post/format'
import { LINKS_LAST, postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import {
  AnimatedProgressBar,
  CompactMoney,
  FilterPill,
  ItemCodeBadge,
  QuietChip,
  RelativeTimestamp,
  StudioTable,
  TargetDateText,
  VersionPill,
} from '@/modules/post/components/StudioPrimitives'
import { useTablePagination } from '@/modules/post/studioHelpers'
import { ChangedMeanwhile, DocumentField, DocumentLink, Facts, FormModal, LogLine, MoneyField, SearchInput, SectionLabel, SMALL_BUTTON, WaitingDrawer } from '@/modules/post/components/parts'
import type { PostOverview } from '@/services/post.service'
import {
  postFinanceService,
  type Finance as FinanceOverview,
  type Invoice as PostInvoice,
  type InvoiceStatus,
  type Order as PostOrder,
  type OrderStatus,
} from '@/services/postFinance.service'
import { cn } from '@/utils'

const ORDER_BADGE: Record<OrderStatus, { label: string; variant: 'requested' | 'warning' | 'pending' | 'approved' | 'idle' }> = {
  requested: { label: 'Quote needed', variant: 'requested' },
  quoted: { label: 'Quoted', variant: 'warning' },
  pending: { label: 'Approval', variant: 'pending' },
  approved: { label: 'PO issued', variant: 'approved' },
  cancelled: { label: 'Cancelled', variant: 'idle' },
}

const INVOICE_BADGE: Record<InvoiceStatus, { label: string; variant: 'pending' | 'requested' | 'warning' | 'paid' | 'rejected' | 'idle' }> = {
  submitted: { label: 'To verify', variant: 'pending' },
  verified: { label: 'Verified', variant: 'requested' },
  approved: { label: 'Ready to pay', variant: 'warning' },
  paid: { label: 'Paid', variant: 'paid' },
  rejected: { label: 'Rejected', variant: 'rejected' },
  withdrawn: { label: 'Withdrawn', variant: 'idle' },
}

export function PostFinanceKpiStrip({
  projectId,
  data,
}: {
  projectId: string
  data: FinanceOverview | undefined
}) {
  const { run, busy } = usePostAction(projectId)
  const client = useQueryClient()
  const [editingCap, setEditingCap] = useState(false)
  const [capInput, setCapInput] = useState('')

  if (!data?.summary) return null
  const { summary, canSetBudgetCap } = data
  const totalOut = summary.committed + summary.toPay + summary.paid + summary.overheads
  const burnPct = summary.budget && summary.budget > 0 ? Math.round((totalOut / summary.budget) * 100) : 0
  const burnTone = burnPct > 100 ? 'rose' : burnPct >= 85 ? 'amber' : 'accent'

  const items = [
    {
      id: 'committed',
      label: 'Committed POs',
      node: <CompactMoney amount={summary.committed} />,
      sub: 'Open approved POs',
    },
    {
      id: 'toPay',
      label: 'To Be Paid',
      node: <CompactMoney amount={summary.toPay} />,
      sub: 'Approved invoices',
    },
    {
      id: 'paid',
      label: 'Paid',
      node: <CompactMoney amount={summary.paid} />,
      sub: 'Settled to date',
    },
    {
      id: 'claims',
      label: 'Daily Claims',
      node: <CompactMoney amount={summary.overheads} />,
      sub: 'Locked expenses',
    },
    {
      id: 'left',
      label: 'Remaining',
      node: summary.left !== null ? (
        <CompactMoney
          amount={summary.left}
          className={summary.left < 0 ? 'text-rose-600 dark:text-rose-400' : undefined}
        />
      ) : (
        <QuietChip label="No cap" />
      ),
      sub: summary.left !== null && summary.left < 0 ? 'Over Post budget' : 'Headroom remaining',
    },
  ]

  return (
    <section className="space-y-3">
      <TaperedDivider />
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
        {/* Post Budget Column with inline Set budget */}
        <div className="relative flex flex-col justify-between px-3.5 py-3">
          <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block" />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              Post Budget
            </span>
            {canSetBudgetCap ? (
              <button
                type="button"
                onClick={() => {
                  setCapInput(summary.budget !== null ? String(summary.budget) : '')
                  setEditingCap(true)
                }}
                className="cursor-pointer text-[11px] font-medium text-[color:var(--app-accent)] hover:underline"
              >
                {summary.budget !== null ? 'Edit' : 'Set budget'}
              </button>
            ) : null}
          </div>
          <div className="mt-1 text-[20px] font-semibold leading-tight tabular-nums text-[color:var(--app-text)]">
            {summary.budget !== null ? (
              <CompactMoney amount={summary.budget} />
            ) : (
              <QuietChip label="Not set" />
            )}
          </div>
          <AppTooltip content="Paid invoices and locked daily claims automatically sync to Project Budget">
            <span className="mt-1 inline-flex cursor-help items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3 w-3 shrink-0" />
              <span>Synced to Project Budget</span>
            </span>
          </AppTooltip>
        </div>

        {items.map((item, idx) => (
          <div key={item.id} className="relative flex flex-col justify-between px-3.5 py-3">
            {idx < items.length - 1 ? (
              <TaperedDivider orientation="vertical" className="pointer-events-none absolute inset-y-2 right-0 hidden lg:block" />
            ) : null}
            <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-[color:var(--app-muted)]">
              {item.label}
            </span>
            <div className="mt-1 text-[20px] font-semibold leading-tight tabular-nums text-[color:var(--app-text)]">
              {item.node}
            </div>
            <p className="mt-1 truncate text-[11.5px] text-[color:var(--app-muted)]">{item.sub}</p>
          </div>
        ))}
      </div>
      {summary.budget !== null && summary.budget > 0 ? (
        <div className="space-y-1 px-1">
          <AnimatedProgressBar percent={burnPct} tone={burnTone} heightClass="h-1.5" />
          <div className="flex justify-between text-[11px] tabular-nums text-[color:var(--app-muted)]">
            <span>{burnPct}% allocated against Post cap</span>
            <span>{money(totalOut)} committed and spent</span>
          </div>
        </div>
      ) : null}
      <TaperedDivider />

      {editingCap ? (
        <FormModal
          title="Post Production Budget Cap"
          subtitle="Set the spending cap tracked on this department overview."
          submitLabel="Save cap"
          busy={busy}
          onClose={() => setEditingCap(false)}
          onSubmit={() => {
            const trimmed = capInput.trim()
            run(
              async () => {
                await postFinanceService.setBudgetCap(projectId, trimmed === '' ? null : trimmed)
                await client.invalidateQueries({ queryKey: ['budget'] })
              },
              'Post budget cap updated.',
              () => setEditingCap(false),
            )
          }}
        >
          <MoneyField label="Budget cap (leave blank to clear)" value={capInput} onChange={setCapInput} />
        </FormModal>
      ) : null}
    </section>
  )
}

export function FinanceTab({
  projectId,
  me,
  section = 'orders',
}: {
  projectId: string
  me: PostOverview['me']
  section?: 'orders' | 'invoices'
}) {
  const financeQ = useQuery(postQueries.finance(projectId))
  if (financeQ.isLoading) return <LoadingState message="Loading Post Finance..." />
  if (!financeQ.data) return <ErrorState message={resolveErrorMessage(financeQ.error)} retry={() => void financeQ.refetch()} />

  return (
    <div className="space-y-6">
      <PostFinanceKpiStrip projectId={projectId} data={financeQ.data} />
      {section === 'orders' ? (
        <OrdersSection projectId={projectId} me={me} data={financeQ.data} />
      ) : (
        <InvoicesSection projectId={projectId} me={me} data={financeQ.data} />
      )}
    </div>
  )
}

function OrdersSection({ projectId, me, data }: { projectId: string; me: PostOverview['me']; data: FinanceOverview }) {
  const { run, busy } = usePostAction(projectId)
  const { reducedMotion } = useTheme()
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [requesting, setRequesting] = useState(false)
  const [settingLimit, setSettingLimit] = useState(false)
  const [limitValue, setLimitValue] = useState(data.limit !== null ? String(data.limit) : '')
  const [openOrderId, setOpenOrderId] = useState<string | null>(null)

  const filtered = useMemo(
    () =>
      data.orders.filter(o => {
        if (filter === 'waiting' && !o.waitsForYou) return false
        if (filter === 'quotes' && !['requested', 'quoted', 'pending'].includes(o.status)) return false
        if (filter === 'issued' && o.status !== 'approved') return false
        if (filter === 'cancelled' && o.status !== 'cancelled') return false
        if (search) {
          const t = search.toLowerCase()
          return [o.title, o.poNumber ?? '', o.vendorName ?? '', o.unitLabel ?? ''].some(v => v.toLowerCase().includes(t))
        }
        return true
      }),
    [data.orders, filter, search],
  )

  const pagination = useTablePagination(filtered, `post:finance:orders:${projectId}`, `${filter}:${search}`)
  const waitingCount = data.orders.filter(o => o.waitsForYou).length

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterPill active={filter === ''} label="All" count={data.orders.length} onClick={() => setFilter('')} />
          <FilterPill active={filter === 'waiting'} label="Waiting for You" count={waitingCount} onClick={() => setFilter('waiting')} />
          <FilterPill active={filter === 'quotes'} label="Open Quotes" count={data.orders.filter(o => ['requested', 'quoted', 'pending'].includes(o.status)).length} onClick={() => setFilter('quotes')} />
          <FilterPill active={filter === 'issued'} label="Issued POs" count={data.orders.filter(o => o.status === 'approved').length} onClick={() => setFilter('issued')} />
          <FilterPill active={filter === 'cancelled'} label="Cancelled" count={data.orders.filter(o => o.status === 'cancelled').length} onClick={() => setFilter('cancelled')} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search work, PO, vendor..." onSearch={setSearch} />
          {data.limit !== null ? (
            data.canSetLimit ? (
              <AppTooltip content="POs above this limit require Executive Producer sign-off">
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  onClick={() => {
                    setLimitValue(String(data.limit ?? 0))
                    setSettingLimit(true)
                  }}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  Limit: {money(data.limit)}
                </button>
              </AppTooltip>
            ) : (
              <QuietChip label={`PO limit: ${money(data.limit)}`} />
            )
          ) : null}
          {data.canExport ? (
            <button type="button" className={SMALL_BUTTON} disabled={busy || data.orders.length === 0} onClick={() => run(() => postFinanceService.export(projectId, 'orders'))}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          ) : null}
          {data.canRequest ? (
            <button
              type="button"
              className={cn(FORM_BTN_PRIMARY, 'cursor-pointer transition-all duration-150 ease-out', !reducedMotion && 'active:scale-[0.98]')}
              onClick={() => setRequesting(true)}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Request Quote
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="request_quote"
          title={data.orders.length > 0 ? 'Nothing matches filters' : 'No vendor quotes or POs yet'}
          description={me.tier === 'vendor' ? 'Quote requests sent to your studio appear here.' : 'Request a vendor quote to begin approval and PO tracking.'}
        />
      ) : (
        <>
          <StudioTable
            data={pagination.pagedItems}
            getKey={o => o.id}
            minWidthClass="min-w-[860px]"
            onRowClick={o => setOpenOrderId(o.id)}
            columns={[
              {
                key: 'work',
                label: 'Order & PO',
                className: 'w-[34%]',
                render: o => (
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {o.poNumber ? <ItemCodeBadge code={o.poNumber} /> : null}
                      <span className="font-semibold text-[color:var(--app-text)]">{o.title}</span>
                      {o.waitsForYou ? (
                        <span className="rounded-full bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[color:var(--app-accent-soft-text)]">
                          Waiting
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-[12px] text-[color:var(--app-muted)]">
                      {[o.vendorName, o.unitLabel].filter(Boolean).join(' · ') || 'Project scope'}
                    </p>
                  </div>
                ),
              },
              {
                key: 'status',
                label: 'Status',
                render: o => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge {...ORDER_BADGE[o.status]} />
                    {o.version > 0 ? <VersionPill version={o.version} /> : null}
                    {o.needsProducer ? <QuietChip label="Needs EP" /> : null}
                  </div>
                ),
              },
              {
                key: 'amount',
                label: 'PO Amount',
                align: 'right',
                render: o => o.amount !== null ? <span className="font-semibold text-[color:var(--app-text)]">{money(o.amount)}</span> : <QuietChip label="Awaiting quote" />,
              },
              {
                key: 'billed',
                label: 'Billed',
                align: 'right',
                render: o => o.billed > 0 ? <span>{money(o.billed)}</span> : '-',
              },
              {
                key: 'left',
                label: 'Remaining',
                align: 'right',
                render: o => o.status === 'approved' ? <span className="font-medium text-[color:var(--app-text)]">{money(o.left)}</span> : '-',
              },
              {
                key: 'due',
                label: 'Target',
                align: 'right',
                render: o => <TargetDateText date={o.dueDate} done={o.status === 'approved' || o.status === 'cancelled'} emptyLabel="No target" />,
              },
            ]}
          />
          <pagination.PaginationFooter itemLabel="orders" />
        </>
      )}

      {openOrderId ? (
        <OrderDrawer
          key={openOrderId}
          projectId={projectId}
          orderId={openOrderId}
          isVendor={me.tier === 'vendor'}
          units={data.units}
          onClose={() => setOpenOrderId(null)}
        />
      ) : null}

      {requesting ? (
        <RequestQuoteModal projectId={projectId} vendors={data.vendors} units={data.units} onClose={() => setRequesting(false)} />
      ) : null}

      {settingLimit ? (
        <FormModal
          title="PO Approval Limit"
          subtitle="Orders above this limit require Executive Producer sign-off."
          submitLabel="Save limit"
          busy={busy}
          onClose={() => setSettingLimit(false)}
          onSubmit={() => run(() => postFinanceService.setLimit(projectId, limitValue), 'PO approval limit updated.', () => setSettingLimit(false))}
        >
          <MoneyField label="Limit before tax" required value={limitValue} onChange={setLimitValue} />
        </FormModal>
      ) : null}
    </section>
  )
}

function InvoicesSection({ projectId, me, data }: { projectId: string; me: PostOverview['me']; data: FinanceOverview }) {
  const { run, busy } = usePostAction(projectId)
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [openInvoiceId, setOpenInvoiceId] = useState<string | null>(null)

  const filtered = useMemo(
    () =>
      data.invoices.filter(inv => {
        if (filter === 'waiting' && !inv.waitsForYou) return false
        if (filter === 'verify' && inv.status !== 'submitted' && inv.status !== 'verified') return false
        if (filter === 'pay' && inv.status !== 'approved') return false
        if (filter === 'paid' && inv.status !== 'paid') return false
        if (search) {
          const t = search.toLowerCase()
          return [inv.number, inv.orderTitle, inv.poNumber ?? '', inv.vendorName ?? ''].some(v => v.toLowerCase().includes(t))
        }
        return true
      }),
    [data.invoices, filter, search],
  )

  const pagination = useTablePagination(filtered, `post:finance:invoices:${projectId}`, `${filter}:${search}`)
  const waitingCount = data.invoices.filter(i => i.waitsForYou).length

  const groups: Array<{ key: string; label: string; border?: string; items: PostInvoice[] }> = [
    {
      key: 'verify',
      label: 'Needs Verification & Approval',
      border: 'border-amber-500/75',
      items: pagination.pagedItems.filter(i => i.status === 'submitted' || i.status === 'verified'),
    },
    {
      key: 'pay',
      label: 'Ready to Pay',
      border: 'border-[color:var(--app-accent)]',
      items: pagination.pagedItems.filter(i => i.status === 'approved'),
    },
    {
      key: 'settled',
      label: 'Paid & Closed',
      items: pagination.pagedItems.filter(i => ['paid', 'rejected', 'withdrawn'].includes(i.status)),
    },
  ]

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <FilterPill active={filter === ''} label="All" count={data.invoices.length} onClick={() => setFilter('')} />
          <FilterPill active={filter === 'waiting'} label="Waiting for You" count={waitingCount} onClick={() => setFilter('waiting')} />
          <FilterPill active={filter === 'verify'} label="Needs Verification" count={data.invoices.filter(i => i.status === 'submitted' || i.status === 'verified').length} onClick={() => setFilter('verify')} />
          <FilterPill active={filter === 'pay'} label="Ready to Pay" count={data.invoices.filter(i => i.status === 'approved').length} onClick={() => setFilter('pay')} />
          <FilterPill active={filter === 'paid'} label="Paid" count={data.invoices.filter(i => i.status === 'paid').length} onClick={() => setFilter('paid')} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput label="Search invoice #, PO, vendor..." onSearch={setSearch} />
          {data.canExport ? (
            <button type="button" className={SMALL_BUTTON} disabled={busy || data.invoices.length === 0} onClick={() => run(() => postFinanceService.export(projectId, 'invoices'))}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          ) : null}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon="receipt_long"
          title={data.invoices.length > 0 ? 'Nothing matches filters' : 'No vendor invoices yet'}
          description={me.tier === 'vendor' ? 'Open an approved PO under Quotes & POs to submit an invoice.' : 'Submitted bills against approved POs appear here.'}
        />
      ) : (
        <div className="space-y-6">
          {groups.map(group => {
            if (group.items.length === 0) return null
            return (
              <div key={group.key} className={cn('space-y-2', group.border && `border-l-2 pl-3 ${group.border}`)}>
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--app-muted)]">
                  {group.label} · {group.items.length}
                </h3>
                <StudioTable
                  data={group.items}
                  getKey={inv => inv.id}
                  minWidthClass="min-w-[840px]"
                  onRowClick={inv => setOpenInvoiceId(inv.id)}
                  columns={[
                    {
                      key: 'invoice',
                      label: 'Invoice & PO',
                      className: 'w-[32%]',
                      render: inv => (
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <ItemCodeBadge code={inv.number} />
                            {inv.poNumber ? <span className="font-mono text-[11px] text-[color:var(--app-muted)]">{inv.poNumber}</span> : null}
                            {inv.waitsForYou ? (
                              <span className="rounded-full bg-[color:var(--app-accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[color:var(--app-accent-soft-text)]">
                                Waiting
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate font-medium text-[color:var(--app-text)]">{inv.orderTitle}</p>
                          <p className="truncate text-[12px] text-[color:var(--app-muted)]">{inv.vendorName ?? ''}</p>
                        </div>
                      ),
                    },
                    {
                      key: 'status',
                      label: 'Status',
                      render: inv => <StatusBadge {...INVOICE_BADGE[inv.status]} />,
                    },
                    {
                      key: 'amount',
                      label: 'Subtotal',
                      align: 'right',
                      render: inv => money(inv.amount),
                    },
                    {
                      key: 'gst',
                      label: 'Tax',
                      align: 'right',
                      render: inv => inv.gst > 0 ? money(inv.gst) : '-',
                    },
                    {
                      key: 'total',
                      label: 'Total',
                      align: 'right',
                      render: inv => <span className="font-semibold text-[color:var(--app-text)]">{money(inv.total)}</span>,
                    },
                    {
                      key: 'due',
                      label: 'Due / Paid',
                      align: 'right',
                      render: inv =>
                        inv.paidOn ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-emerald-600 dark:text-emerald-400">
                            <span>Paid</span>
                            <TargetDateText date={inv.paidOn} done />
                          </span>
                        ) : (
                          <TargetDateText date={inv.dueDate} done={inv.status === 'paid'} emptyLabel="On receipt" />
                        ),
                    },
                  ]}
                />
              </div>
            )
          })}
          <pagination.PaginationFooter itemLabel="invoices" />
        </div>
      )}

      {openInvoiceId ? (
        <InvoiceDrawer key={openInvoiceId} projectId={projectId} invoiceId={openInvoiceId} onClose={() => setOpenInvoiceId(null)} />
      ) : null}
    </section>
  )
}

function RequestQuoteModal({
  projectId,
  vendors,
  units,
  onClose,
}: {
  projectId: string
  vendors: FinanceOverview['vendors']
  units: FinanceOverview['units']
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const [vendorId, setVendorId] = useState(vendors[0]?.id ?? '')
  const [unitId, setUnitId] = useState('')
  const [title, setTitle] = useState('')
  const [brief, setBrief] = useState('')
  const [dueDate, setDueDate] = useState('')

  return (
    <FormModal
      title="Request Vendor Quote"
      submitLabel="Send request"
      busy={busy}
      onClose={onClose}
      onSubmit={() => run(() => postFinanceService.request(projectId, { vendorId, unitId: unitId || null, title, brief, dueDate: dueDate || null }), 'Quote requested.', onClose)}
    >
      <FormField label="Vendor" required>
        <AppSelect ariaLabel="Vendor" value={vendorId} options={vendors.map(v => ({ value: v.id, label: v.name }))} onChange={setVendorId} />
      </FormField>
      <FormField label="Unit" hint="Optional">
        <AppSelect ariaLabel="Unit" value={unitId} options={[{ value: '', label: 'Whole project' }, ...units.map(u => ({ value: u.id, label: u.label }))]} onChange={setUnitId} />
      </FormField>
      <FormField label="Scope / Work title" required className="sm:col-span-2">
        <input aria-label="Scope / Work title" required maxLength={200} placeholder="DI color grade for Episode 1 to 3" className={FORM_INPUT_CLASS} value={title} onChange={e => setTitle(e.target.value)} />
      </FormField>
      <FormField label="Target date" hint="Optional">
        <input aria-label="Target date" type="date" className={FORM_INPUT_CLASS} value={dueDate} onChange={e => setDueDate(e.target.value)} />
      </FormField>
      <FormField label="Brief" hint="Optional" className="sm:col-span-2">
        <textarea aria-label="Brief" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={brief} onChange={e => setBrief(e.target.value)} />
      </FormField>
    </FormModal>
  )
}

const ORDER_DONE = { send: 'Sent for approval.', approve: 'Approved. The PO is issued.', send_back: 'Sent back for a new quote.', cancel: 'Order cancelled.' }

function OrderDrawer({
  projectId,
  orderId,
  isVendor,
  units,
  onClose,
}: {
  projectId: string
  orderId: string
  isVendor: boolean
  units: FinanceOverview['units']
  onClose: () => void
}) {
  const { run, busy } = usePostAction(projectId)
  const detailQ = useQuery({ queryKey: ['post', projectId, 'order', orderId], queryFn: () => postFinanceService.order(projectId, orderId), refetchInterval: LINKS_LAST })
  const [action, setAction] = useState<'quote' | 'bill' | 'edit' | 'send' | 'approve' | 'send_back' | 'cancel' | null>(null)
  const [quoteAmt, setQuoteAmt] = useState('')
  const [quoteValid, setQuoteValid] = useState('')
  const [quoteNote, setQuoteNote] = useState('')
  const [quoteFile, setQuoteFile] = useState<File | null>(null)
  const [decNote, setDecNote] = useState('')
  const [seen, setSeen] = useState('')
  const [invForm, setInvForm] = useState({ number: '', invoiceDate: today(), dueDate: '', amount: '', gst: '' })
  const [invFile, setInvFile] = useState<File | null>(null)

  if (!detailQ.data) return <WaitingDrawer title="Order" query={detailQ} onClose={onClose} />

  const { order, quotes, invoices } = detailQ.data
  const now = `${order.status} ${order.version}`
  const pick = (next: typeof action) => { setAction(next); setDecNote(''); setSeen(now) }
  // Nobody quotes on or decides about something that changed after the form opened.
  const changed = !busy && seen !== now && action !== null && action !== 'edit' && action !== 'bill'
  const actions: Array<[NonNullable<typeof action>, string]> = [
    ...(order.canQuote ? [['quote', order.version > 0 ? 'Update quote' : 'Submit quote'] as [NonNullable<typeof action>, string]] : []),
    ...(order.canSend ? [['send', 'Send for approval'] as [NonNullable<typeof action>, string]] : []),
    ...(order.canApprove ? [['approve', 'Approve & issue PO'] as [NonNullable<typeof action>, string]] : []),
    ...(order.canSendBack ? [['send_back', 'Ask for new quote'] as [NonNullable<typeof action>, string]] : []),
    ...(order.canInvoice ? [['bill', 'Submit invoice'] as [NonNullable<typeof action>, string]] : []),
    ...(order.canEdit ? [['edit', 'Edit details'] as [NonNullable<typeof action>, string]] : []),
    ...(order.canCancel ? [['cancel', 'Cancel order'] as [NonNullable<typeof action>, string]] : []),
  ]

  const drawerFooter = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {actions.map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => pick(action === k ? null : k)}
            className={cn(
              k === 'approve' ? FORM_BTN_PRIMARY : SMALL_BUTTON,
              action === k && k !== 'approve' && '!border-[color:var(--app-accent)] !text-[color:var(--app-accent)]',
              k === 'cancel' && '!text-rose-600 dark:!text-rose-400',
            )}
          >
            {lbl}
          </button>
        ))}
      </div>
      <button type="button" className={FORM_BTN_SECONDARY} onClick={onClose}>
        Close
      </button>
    </div>
  )

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker={order.poNumber ?? 'Vendor Quote'}
      title={order.title}
      subtitle={[order.vendorName, order.unitLabel].filter(Boolean).join(' · ') || undefined}
      headerMeta={
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge {...ORDER_BADGE[order.status]} />
          <VersionPill version={order.version} />
        </div>
      }
      footer={drawerFooter}
    >
      <div className="space-y-6">
        <Facts
          facts={[
            ['Amount', order.amount !== null ? <span className="font-semibold">{money(order.amount)}</span> : <QuietChip label="Awaiting quote" />],
            ['Billed / Left', order.status === 'approved' ? `${money(order.billed)} / ${money(order.left)}` : <QuietChip label="Not issued" />],
            ['Quote valid until', <TargetDateText date={order.validUntil} emptyLabel="Open ended" />],
            ['Target date', <TargetDateText date={order.dueDate} done={order.status === 'approved'} emptyLabel="No target" />],
          ]}
        />

        {order.brief ? (
          <section className="space-y-1">
            <SectionLabel>Brief</SectionLabel>
            <p className="whitespace-pre-wrap text-[13px] text-[color:var(--app-text-secondary)]">{order.brief}</p>
          </section>
        ) : null}

        {action ? (
          <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>{actions.find(([k]) => k === action)?.[1] ?? 'Action'}</SectionLabel>
              <button type="button" className={SMALL_BUTTON} onClick={() => setAction(null)}>
                Cancel
              </button>
            </div>

            {changed ? <ChangedMeanwhile onDone={() => setAction(null)} /> : action === 'quote' ? (
              <form
                className="space-y-3 pt-1"
                onSubmit={e => {
                  e.preventDefault()
                  run(() => postFinanceService.quote(projectId, order, { amount: quoteAmt, validUntil: quoteValid, note: quoteNote }, quoteFile), 'Quote submitted.', () => setAction(null))
                }}
              >
                <MoneyField label="Quote amount before tax" required value={quoteAmt} onChange={setQuoteAmt} />
                <FormField label="Valid until" hint="Optional"><input aria-label="Valid until" type="date" className={FORM_INPUT_CLASS} value={quoteValid} onChange={e => setQuoteValid(e.target.value)} /></FormField>
                <DocumentField label="Quote document" hint="Optional PDF or photo" onPick={setQuoteFile} />
                <FormField label="Note" hint="Optional"><textarea aria-label="Note" className={FORM_TEXTAREA_CLASS} value={quoteNote} onChange={e => setQuoteNote(e.target.value)} /></FormField>
                <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Submitting...' : 'Submit quote'}</button>
              </form>
            ) : null}

            {action === 'bill' ? (
              <form
                className="grid gap-3 pt-1 sm:grid-cols-2"
                onSubmit={e => {
                  e.preventDefault()
                  if (!invFile) return
                  run(
                    () => postFinanceService.bill(projectId, order.id, { number: invForm.number, invoiceDate: invForm.invoiceDate, dueDate: invForm.dueDate, amount: invForm.amount, gst: invForm.gst || '0' }, invFile),
                    'Invoice submitted.',
                    () => setAction(null),
                  )
                }}
              >
                <FormField label="Invoice number" required><input aria-label="Invoice number" required className={FORM_INPUT_CLASS} value={invForm.number} onChange={e => setInvForm({ ...invForm, number: e.target.value })} /></FormField>
                <FormField label="Invoice date" required><input aria-label="Invoice date" type="date" required className={FORM_INPUT_CLASS} value={invForm.invoiceDate} onChange={e => setInvForm({ ...invForm, invoiceDate: e.target.value })} /></FormField>
                <MoneyField label="Amount before tax" required value={invForm.amount} onChange={amount => setInvForm({ ...invForm, amount })} />
                <MoneyField label="Tax (GST)" value={invForm.gst} onChange={gst => setInvForm({ ...invForm, gst })} />
                <FormField label="Due date" hint="Optional"><input aria-label="Due date" type="date" className={FORM_INPUT_CLASS} value={invForm.dueDate} onChange={e => setInvForm({ ...invForm, dueDate: e.target.value })} /></FormField>
                <DocumentField label="Invoice file" required onPick={setInvFile} />
                <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy || !invFile}>Submit invoice</button></div>
              </form>
            ) : null}

            {!changed && (action === 'send' || action === 'approve' || action === 'send_back' || action === 'cancel') ? (
              <form
                className="space-y-3 pt-1"
                onSubmit={e => {
                  e.preventDefault()
                  run(() => postFinanceService.decide(projectId, order, action, decNote), ORDER_DONE[action], () => {
                    setDecNote('')
                    setAction(null)
                  })
                }}
              >
                <FormField label={action === 'cancel' ? 'Reason for cancelling' : action === 'send_back' ? 'What should change?' : 'Note'} required={action === 'cancel' || action === 'send_back'}>
                  <textarea aria-label="Note" required={action === 'cancel' || action === 'send_back'} maxLength={4000} className={FORM_TEXTAREA_CLASS} value={decNote} onChange={e => setDecNote(e.target.value)} />
                </FormField>
                <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>
                  {action === 'approve' ? 'Approve & Issue PO' : action === 'send' ? 'Send for approval' : action === 'cancel' ? 'Confirm cancel' : 'Send back'}
                </button>
              </form>
            ) : null}

            {action === 'edit' ? (
              <EditOrderInline projectId={projectId} order={order} units={units} onDone={() => setAction(null)} />
            ) : null}
          </div>
        ) : null}

        {quotes.length > 0 ? (
          <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>Quote History ({quotes.length})</SectionLabel>
            <ol>
              {quotes.map((q, idx) => (
                <LogLine
                  key={q.id}
                  tone={idx === 0 ? 'accent' : 'default'}
                  title={
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold tabular-nums text-[color:var(--app-text)]">v{q.version} · {money(q.amount)}</span>
                      <RelativeTimestamp value={q.createdAt} className="text-[11.5px] font-normal text-[color:var(--app-muted)]" />
                    </span>
                  }
                  note={q.note || undefined}
                >
                  <p className="text-[12px] text-[color:var(--app-muted)]">{q.author}</p>
                  {q.file ? <div className="mt-1"><DocumentLink name={q.file.name} url={q.file.url} /></div> : null}
                </LogLine>
              ))}
            </ol>
          </section>
        ) : null}

        {invoices.length > 0 && !isVendor ? (
          <section className="space-y-2 border-t border-[color:var(--app-hairline)] pt-4">
            <SectionLabel>Invoices ({invoices.length})</SectionLabel>
            <ul className="divide-y divide-[color:var(--app-hairline)]">
              {invoices.map(i => (
                <li key={i.id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                  <span className="font-mono font-medium text-[color:var(--app-text)]">{i.number}</span>
                  <div className="flex items-center gap-2">
                    <span className="tabular-nums font-medium">{money(i.total)}</span>
                    <StatusBadge {...INVOICE_BADGE[i.status]} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </AppDrawer>
  )
}

function EditOrderInline({ projectId, order, units, onDone }: { projectId: string; order: PostOrder; units: FinanceOverview['units']; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [original] = useState({ unitId: order.unitId, title: order.title, brief: order.brief, dueDate: order.dueDate })
  const [form, setForm] = useState(original)
  return (
    <form className="space-y-3 pt-1" onSubmit={e => { e.preventDefault(); run(() => postFinanceService.update(projectId, order.id, changedFields(original, form)), 'Saved.', onDone) }}>
      <FormField label="Work title"><input aria-label="Work title" className={FORM_INPUT_CLASS} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></FormField>
      <FormField label="Unit"><AppSelect ariaLabel="Unit" value={form.unitId ?? ''} options={[{ value: '', label: 'Whole project' }, ...units.map(u => ({ value: u.id, label: u.label }))]} onChange={v => setForm({ ...form, unitId: v || null })} /></FormField>
      <FormField label="Target date"><input aria-label="Target date" type="date" className={FORM_INPUT_CLASS} value={form.dueDate ?? ''} onChange={e => setForm({ ...form, dueDate: e.target.value || null })} /></FormField>
      <FormField label="Brief"><textarea aria-label="Brief" className={FORM_TEXTAREA_CLASS} value={form.brief} onChange={e => setForm({ ...form, brief: e.target.value })} /></FormField>
      <div className="flex gap-2">
        <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Save</button>
        <button type="button" className={FORM_BTN_SECONDARY} onClick={onDone}>Cancel</button>
      </div>
    </form>
  )
}

const INVOICE_DONE = { verify: 'Invoice verified.', approve: 'Invoice approved.', reject: 'Invoice rejected.', withdraw: 'Invoice withdrawn.' }

function InvoiceDrawer({ projectId, invoiceId, onClose }: { projectId: string; invoiceId: string; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const client = useQueryClient()
  const detailQ = useQuery({ queryKey: ['post', projectId, 'invoice', invoiceId], queryFn: () => postFinanceService.invoice(projectId, invoiceId), refetchInterval: LINKS_LAST })
  const [action, setAction] = useState<'verify' | 'approve' | 'reject' | 'withdraw' | 'pay' | null>(null)
  const [note, setNote] = useState('')
  const [seen, setSeen] = useState('')
  const [payForm, setPayForm] = useState({ paidOn: today(), tds: '', reference: '' })

  if (!detailQ.data) return <WaitingDrawer title="Invoice" query={detailQ} onClose={onClose} />

  const inv = detailQ.data
  const actions: Array<[NonNullable<typeof action>, string]> = [
    ...(inv.canVerify ? [['verify', 'Verify'] as [NonNullable<typeof action>, string]] : []),
    ...(inv.canApprove ? [['approve', 'Approve'] as [NonNullable<typeof action>, string]] : []),
    ...(inv.canPay ? [['pay', 'Record payment'] as [NonNullable<typeof action>, string]] : []),
    ...(inv.canReject ? [['reject', 'Reject'] as [NonNullable<typeof action>, string]] : []),
    ...(inv.canWithdraw ? [['withdraw', 'Withdraw'] as [NonNullable<typeof action>, string]] : []),
  ]

  const drawerFooter = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {actions.map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => { setAction(action === k ? null : k); setNote(''); setSeen(inv.status) }}
            className={cn(
              k === 'pay' || k === 'approve' ? FORM_BTN_PRIMARY : SMALL_BUTTON,
              action === k && k !== 'pay' && k !== 'approve' && '!border-[color:var(--app-accent)] !text-[color:var(--app-accent)]',
              (k === 'reject' || k === 'withdraw') && '!text-rose-600 dark:!text-rose-400',
            )}
          >
            {lbl}
          </button>
        ))}
      </div>
      <button type="button" className={FORM_BTN_SECONDARY} onClick={onClose}>
        Close
      </button>
    </div>
  )

  return (
    <AppDrawer
      open
      onClose={onClose}
      kicker={inv.poNumber ?? 'Invoice'}
      title={`Invoice ${inv.number}`}
      subtitle={`${inv.orderTitle}${inv.vendorName ? ` · ${inv.vendorName}` : ''}`}
      headerMeta={<StatusBadge {...INVOICE_BADGE[inv.status]} />}
      footer={drawerFooter}
    >
      <div className="space-y-6">
        <Facts
          facts={[
            ['Total', <span className="font-semibold tabular-nums">{money(inv.total)}</span>],
            ['Subtotal / Tax', <span className="tabular-nums">{money(inv.amount)} / {money(inv.gst)}</span>],
            ['Invoice date', <TargetDateText date={inv.invoiceDate} done />],
            ['Due date', <TargetDateText date={inv.dueDate} done={inv.status === 'paid'} emptyLabel="On receipt" />],
          ]}
        />
        <div className="space-y-1">
          <SectionLabel>Invoice document</SectionLabel>
          <DocumentLink name={inv.fileName} url={inv.url} />
        </div>

        {action ? (
          <div className="space-y-3 border-t border-[color:var(--app-hairline)] pt-4">
            <div className="flex items-center justify-between gap-2">
              <SectionLabel>{actions.find(([k]) => k === action)?.[1] ?? 'Action'}</SectionLabel>
              <button type="button" className={SMALL_BUTTON} onClick={() => setAction(null)}>
                Cancel
              </button>
            </div>

            {!busy && seen !== inv.status ? <ChangedMeanwhile onDone={() => setAction(null)} /> : action === 'pay' ? (
              <form
                className="space-y-3 pt-1"
                onSubmit={e => {
                  e.preventDefault()
                  run(
                    async () => {
                      await postFinanceService.decideInvoice(projectId, inv, 'pay', { paidOn: payForm.paidOn, tds: payForm.tds || '0', reference: payForm.reference, note })
                      await client.invalidateQueries({ queryKey: ['budget'] })
                    },
                    `Payment recorded for ${inv.number}. Synced to Project Budget.`,
                    onClose,
                  )
                }}
              >
                <FormField label="Paid on" required><input aria-label="Paid on" type="date" required max={today()} className={FORM_INPUT_CLASS} value={payForm.paidOn} onChange={e => setPayForm({ ...payForm, paidOn: e.target.value })} /></FormField>
                <MoneyField label="Tax deducted (TDS)" value={payForm.tds} onChange={tds => setPayForm({ ...payForm, tds })} />
                <FormField label="Reference / UTR" required><input aria-label="Reference / UTR" required maxLength={120} className={`${FORM_INPUT_CLASS} font-mono`} value={payForm.reference} onChange={e => setPayForm({ ...payForm, reference: e.target.value })} /></FormField>
                <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Record payment</button>
              </form>
            ) : (
              <form
                className="space-y-3 pt-1"
                onSubmit={e => {
                  e.preventDefault()
                  run(() => postFinanceService.decideInvoice(projectId, inv, action, { note }), INVOICE_DONE[action], onClose)
                }}
              >
                <FormField label="Note" required={action === 'reject'}>
                  <textarea aria-label="Note" required={action === 'reject'} maxLength={4000} className={FORM_TEXTAREA_CLASS} value={note} onChange={e => setNote(e.target.value)} />
                </FormField>
                <button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>Confirm</button>
              </form>
            )}
          </div>
        ) : null}
      </div>
    </AppDrawer>
  )
}
