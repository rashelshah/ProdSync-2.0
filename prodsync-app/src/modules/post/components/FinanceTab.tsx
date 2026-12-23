import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'
import { AppDrawer, FormField } from '@/components/shared/AppModal'
import { AppSelect } from '@/components/shared/AppSelect'
import { DataTable } from '@/components/shared/DataTable'
import { FORM_BTN_PRIMARY, FORM_BTN_SECONDARY, FORM_INPUT_CLASS, FORM_TEXTAREA_CLASS } from '@/components/shared/formClasses'
import { StatusBadge } from '@/components/shared/StatusBadge'
import { EmptyState, ErrorState, LoadingState } from '@/components/system/SystemStates'
import { resolveErrorMessage } from '@/lib/toast'
import { ActionButtons, ChangedMeanwhile, DecisionForm, DocumentField, DocumentLink, Facts, FormModal, Heading, LogLine, MoneyField, SectionLabel, SMALL_BUTTON, Tiles, YourTurn } from '@/modules/post/components/parts'
import { DepartmentTag } from '@/modules/post/components/Tag'
import { changedFields, money, showDate, today, when } from '@/modules/post/format'
import { postQueries } from '@/modules/post/queries'
import { usePostAction } from '@/modules/post/usePostAction'
import { postService, type PostOverview } from '@/services/post.service'
import { postFinanceService, type Finance, type Invoice, type InvoiceAction, type InvoiceStatus, type Order, type OrderAction, type OrderFields, type OrderStatus } from '@/services/postFinance.service'

type Variant = 'idle' | 'requested' | 'pending' | 'approved' | 'flagged' | 'paid'
const ORDER_STATUS: Record<OrderStatus, { label: string; variant: Variant }> = {
  requested: { label: 'Waiting for quote', variant: 'requested' },
  quoted: { label: 'Quoted', variant: 'requested' },
  pending: { label: 'Waiting for approval', variant: 'pending' },
  approved: { label: 'PO issued', variant: 'approved' },
  cancelled: { label: 'Cancelled', variant: 'idle' },
}
const INVOICE_STATUS: Record<InvoiceStatus, { label: string; variant: Variant }> = {
  submitted: { label: 'To be checked', variant: 'requested' },
  verified: { label: 'Waiting for approval', variant: 'pending' },
  approved: { label: 'To be paid', variant: 'pending' },
  paid: { label: 'Paid', variant: 'paid' },
  rejected: { label: 'Rejected', variant: 'flagged' },
  withdrawn: { label: 'Withdrawn', variant: 'idle' },
}
const MINE = { value: 'mine', label: 'Waiting for you' }
const filtersOf = (statuses: Record<string, { label: string }>) => [{ value: '', label: 'Any status' }, MINE, ...Object.entries(statuses).map(([value, { label }]) => ({ value, label }))]
const matches = (item: { status: string; waitsForYou: boolean }, filter: string) => !filter || (filter === 'mine' ? item.waitsForYou : item.status === filter)
const SECTIONS = [['orders', 'Quotes & POs'], ['invoices', 'Invoices']] as const
type Section = (typeof SECTIONS)[number][0]
type Open = { type: 'order' | 'invoice'; id: string } | null

export function FinanceTab({ projectId, me }: { projectId: string; me: PostOverview['me'] }) {
  const [section, setSection] = useState<Section>('orders')
  const [filter, setFilter] = useState('')
  const [open, setOpen] = useState<Open>(null)
  const [adding, setAdding] = useState(false)
  const [changingLimit, setChangingLimit] = useState(false)
  const [editingCap, setEditingCap] = useState(false)
  const { run, busy } = usePostAction(projectId)
  const list = useQuery(postQueries.finance(projectId))
  if (list.isLoading) return <LoadingState message="Loading POs and invoices..." />
  if (!list.data) return <ErrorState message={resolveErrorMessage(list.error)} retry={() => void list.refetch()} />

  const { orders, invoices, summary, limit } = list.data
  const isVendor = me.tier === 'vendor'
  const canFlag = Boolean(me.areas.finance?.includes('flag'))
  const rows = section === 'orders' ? orders : invoices
  const waiting = (name: Section) => (name === 'orders' ? orders : invoices).filter(item => item.waitsForYou).length
  const pick = (next: Section) => { setSection(next); setFilter('') }

  return (
    <section className="space-y-6">
      <Heading title={isVendor ? 'Your quotes and invoices' : 'Vendor POs and invoices'} note={isVendor ? 'Quote for the work you are asked for, then invoice against the PO.' : 'Ask for a quote, approve the PO, then check and pay what is billed on it.'}>
        <div className="flex flex-wrap gap-2.5">
          {list.data.canExport ? <button type="button" className={FORM_BTN_SECONDARY} disabled={busy || rows.length === 0} onClick={() => run(() => postFinanceService.export(projectId, section))}><Download className="h-4 w-4" aria-hidden="true" />Export CSV</button> : null}
          {list.data.canRequest && list.data.vendors.length > 0 ? <button type="button" className={FORM_BTN_PRIMARY} onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Ask for a quote</button> : null}
        </div>
      </Heading>

      {summary ? (
        <Tiles tiles={[
          [
            'Post budget',
            <span className="inline-flex items-center gap-2">
              <span>{summary.budget === null ? 'Not set' : money(summary.budget)}</span>
              {list.data.canSetBudgetCap ? (
                <button
                  type="button"
                  aria-label="Edit Post budget cap"
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-[color:var(--app-muted)] transition-colors hover:bg-[color:var(--app-surface-muted)] hover:text-[color:var(--app-text)]"
                  onClick={() => setEditingCap(true)}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </span>,
          ],
          ['Still to be billed', money(summary.committed), 'On issued POs, before tax'],
          ['To be paid', money(summary.toPay), 'Approved invoices'],
          ['Paid', money(summary.paid)],
          ['Daily claims', money(summary.overheads), 'Locked'],
          ['Left', summary.left === null ? '-' : <span className={summary.left < 0 ? 'text-red-600 dark:text-red-400' : undefined}>{money(summary.left)}</span>],
        ]} />
      ) : null}
      {limit !== null ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-[color:var(--app-text-secondary)]">
          <p>{limit > 0 ? `Post admins can approve POs up to ${money(limit)}. Anything above needs the Executive Producer.` : 'Every PO needs the Executive Producer’s approval.'}</p>
          {list.data.canSetLimit ? <button type="button" className={SMALL_BUTTON} onClick={() => setChangingLimit(true)}>Change limit</button> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <ActionButtons actions={SECTIONS.map(([value, label]) => [value, waiting(value) > 0 ? `${label} (${waiting(value)} waiting)` : label])} active={section} onPick={value => pick(value ?? section)} />
        {rows.length > 0 ? <div className="w-full sm:w-52"><AppSelect ariaLabel="Status" value={filter} options={filtersOf(section === 'orders' ? ORDER_STATUS : INVOICE_STATUS)} onChange={setFilter} /></div> : null}
      </div>

      {section === 'orders'
        ? <Orders orders={orders.filter(item => matches(item, filter))} filtered={orders.length > 0} data={list.data} isVendor={isVendor} onOpen={id => setOpen({ type: 'order', id })} />
        : <Invoices invoices={invoices.filter(item => matches(item, filter))} filtered={invoices.length > 0} isVendor={isVendor} onOpen={id => setOpen({ type: 'invoice', id })} />}

      {open?.type === 'order' ? <OrderDrawer key={open.id} projectId={projectId} orderId={open.id} options={list.data} isVendor={isVendor} canFlag={canFlag} onInvoice={id => setOpen({ type: 'invoice', id })} onClose={() => setOpen(null)} /> : null}
      {open?.type === 'invoice' ? <InvoiceDrawer key={open.id} projectId={projectId} invoiceId={open.id} canFlag={canFlag} onOrder={id => setOpen({ type: 'order', id })} onClose={() => setOpen(null)} /> : null}
      {adding ? <RequestQuote projectId={projectId} options={list.data} onClose={() => setAdding(false)} /> : null}
      {changingLimit ? <LimitForm projectId={projectId} limit={limit ?? 0} onClose={() => setChangingLimit(false)} /> : null}
      {editingCap ? <BudgetCapForm projectId={projectId} cap={summary?.budget ?? null} onClose={() => setEditingCap(false)} /> : null}
    </section>
  )
}

function Orders({ orders, filtered, data, isVendor, onOpen }: { orders: Order[]; filtered: boolean; data: Finance; isVendor: boolean; onOpen: (id: string) => void }) {
  if (orders.length === 0) {
    return <EmptyState icon="request_quote" title={filtered ? 'Nothing matches' : 'Nothing here yet'} description={filtered ? 'Try another filter.' : isVendor ? 'Work appears here once the production asks you for a quote.' : data.canRequest ? (data.vendors.length > 0 ? 'Ask a vendor for a quote to start.' : 'Add a vendor for your department first.') : 'Post admins and department heads ask vendors for quotes.'} />
  }
  return (
    <DataTable
      className="[&_table]:min-w-[820px]"
      data={orders}
      getKey={item => item.id}
      onRowClick={item => onOpen(item.id)}
      columns={[
        {
          key: 'title', label: 'Work', className: 'w-[32%]', render: item => (
            <div className="min-w-0">
              <button type="button" className="max-w-full truncate font-semibold text-[color:var(--app-text)] hover:underline" onClick={event => { event.stopPropagation(); onOpen(item.id) }}>{item.title}</button>
              <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-[color:var(--app-muted)]"><DepartmentTag department={item.department} /><span className="truncate">{[item.poNumber, item.vendorName, item.unitLabel].filter(Boolean).join(', ') || 'Whole project'}</span></p>
            </div>
          ),
        },
        { key: 'status', label: 'Status', render: item => <div><StatusBadge {...ORDER_STATUS[item.status]} />{item.waitsForYou ? <YourTurn /> : null}</div> },
        { key: 'amount', label: 'Amount', render: item => <span className="tabular-nums">{item.amount === null ? '-' : money(item.amount)}</span> },
        { key: 'billed', label: 'Billed', render: item => <span className="tabular-nums">{item.poNumber ? money(item.billed) : '-'}</span> },
        { key: 'due', label: 'Due', render: item => (item.dueDate ? showDate(item.dueDate) : '-') },
      ]}
    />
  )
}

function Invoices({ invoices, filtered, isVendor, onOpen }: { invoices: Invoice[]; filtered: boolean; isVendor: boolean; onOpen: (id: string) => void }) {
  if (invoices.length === 0) return <EmptyState icon="receipt_long" title={filtered ? 'Nothing matches' : 'No invoices yet'} description={filtered ? 'Try another filter.' : isVendor ? 'Open an issued PO to add your invoice.' : 'Vendors send them once their PO is issued.'} />
  return (
    <DataTable
      className="[&_table]:min-w-[820px]"
      data={invoices}
      getKey={item => item.id}
      onRowClick={item => onOpen(item.id)}
      columns={[
        {
          key: 'number', label: 'Invoice', className: 'w-[32%]', render: item => (
            <div className="min-w-0">
              <button type="button" className="max-w-full truncate font-semibold text-[color:var(--app-text)] hover:underline" onClick={event => { event.stopPropagation(); onOpen(item.id) }}>{item.number}</button>
              <p className="truncate text-[12px] text-[color:var(--app-muted)]">{[item.poNumber, item.vendorName, item.orderTitle].filter(Boolean).join(', ')}</p>
            </div>
          ),
        },
        { key: 'status', label: 'Status', render: item => <div><StatusBadge {...INVOICE_STATUS[item.status]} />{item.waitsForYou ? <YourTurn /> : null}</div> },
        { key: 'total', label: 'Total with tax', render: item => <span className="tabular-nums">{money(item.total)}</span> },
        { key: 'date', label: 'Dated', render: item => showDate(item.invoiceDate) },
        { key: 'due', label: 'Due', render: item => (item.dueDate ? <span className={item.status !== 'paid' && INVOICE_STATUS[item.status].variant !== 'idle' && item.dueDate < today() ? 'font-medium text-red-600 dark:text-red-400' : undefined}>{showDate(item.dueDate)}</span> : '-') },
      ]}
    />
  )
}

function OrderInputs({ form, units, setForm }: { form: OrderFields; units: Finance['units']; setForm: (change: Partial<OrderFields>) => void }) {
  return (
    <>
      <FormField label="Work" required className="sm:col-span-2"><input aria-label="Work" required maxLength={200} placeholder="Grade and master the pilot" className={FORM_INPUT_CLASS} value={form.title} onChange={event => setForm({ title: event.target.value })} /></FormField>
      <FormField label="Episode or reel"><AppSelect ariaLabel="Episode or reel" value={form.unitId ?? ''} options={[{ value: '', label: 'Whole project' }, ...units.map(unit => ({ value: unit.id, label: unit.label }))]} onChange={value => setForm({ unitId: value || null })} /></FormField>
      <FormField label="Work due" hint="Optional"><input aria-label="Work due" type="date" className={FORM_INPUT_CLASS} value={form.dueDate ?? ''} onChange={event => setForm({ dueDate: event.target.value || null })} /></FormField>
      <FormField label="What is needed" hint="Optional. The vendor sees all of this" className="sm:col-span-2"><textarea aria-label="What is needed" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.brief} onChange={event => setForm({ brief: event.target.value })} /></FormField>
    </>
  )
}

function RequestQuote({ projectId, options, onClose }: { projectId: string; options: Finance; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState({ vendorId: options.vendors[0].id, unitId: null as string | null, title: '', brief: '', dueDate: null as string | null })
  return (
    <FormModal title="Ask for a quote" subtitle="To compare prices, ask each vendor separately. None of them sees the others." submitLabel="Ask" busy={busy} onSubmit={() => run(() => postFinanceService.request(projectId, form), 'The vendor can now quote.', onClose)} onClose={onClose}>
      <FormField label="Vendor" className="sm:col-span-2"><AppSelect ariaLabel="Vendor" value={form.vendorId} options={options.vendors.map(vendor => ({ value: vendor.id, label: vendor.name }))} onChange={vendorId => setForm({ ...form, vendorId })} /></FormField>
      <OrderInputs form={form} units={options.units} setForm={change => setForm({ ...form, ...change })} />
    </FormModal>
  )
}

function LimitForm({ projectId, limit, onClose }: { projectId: string; limit: number; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [value, setValue] = useState(String(limit))
  return (
    <FormModal title="PO approval limit" subtitle="Post admins can approve POs up to this amount, before tax. Set 0 to approve every PO yourself." busy={busy} onSubmit={() => run(() => postFinanceService.setLimit(projectId, value), 'Limit saved.', onClose)} onClose={onClose}>
      <MoneyField label="Limit" required value={value} onChange={setValue} />
    </FormModal>
  )
}

function BudgetCapForm({ projectId, cap, onClose }: { projectId: string; cap: number | null; onClose: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const queryClient = useQueryClient()
  const [value, setValue] = useState(cap !== null ? String(cap) : '')
  return (
    <FormModal
      title="Post Production budget cap"
      subtitle="Leave blank to fall back to the Post department allocation in the main project budget."
      busy={busy}
      onSubmit={() =>
        run(async () => {
          const next = value.trim() === '' ? null : value.trim()
          await postFinanceService.setBudgetCap(projectId, next)
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['project-planning', projectId] }),
            queryClient.invalidateQueries({ queryKey: ['reports-summary', projectId] }),
            queryClient.invalidateQueries({ queryKey: ['projects'] }),
          ])
        }, 'Post budget cap updated.', onClose)
      }
      onClose={onClose}
    >
      <MoneyField label="Post budget cap" hint="Optional" value={value} onChange={setValue} />
    </FormModal>
  )
}

/** Links to documents expire, so an open drawer fetches new ones before they do. */
const LINKS_LAST = 15 * 60_000

type OrderForm = 'edit' | 'quote' | 'invoice' | 'flag' | OrderAction
const ORDER_DECISIONS: Record<OrderAction, { label: string; noteLabel?: string; noteRequired?: boolean; hint?: string; done: string }> = {
  send: { label: 'Send for approval', done: 'sent for approval.' },
  approve: { label: 'Approve and issue PO', done: 'approved.' },
  send_back: { label: 'Ask for a new quote', noteLabel: 'What should change?', noteRequired: true, hint: 'The vendor sees this', done: 'is back with the vendor.' },
  cancel: { label: 'Cancel this order', noteLabel: 'Why?', noteRequired: true, hint: 'The vendor sees that it was cancelled, not why', done: 'cancelled.' },
}

function OrderDrawer({ projectId, orderId, options, isVendor, canFlag, onInvoice, onClose }: { projectId: string; orderId: string; options: Finance; isVendor: boolean; canFlag: boolean; onInvoice: (id: string) => void; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['post', projectId, 'order', orderId], queryFn: () => postFinanceService.order(projectId, orderId), refetchInterval: LINKS_LAST })
  const [action, setAction] = useState<OrderForm | null>(null)
  const { run, busy } = usePostAction(projectId)
  const done = () => setAction(null)
  if (!detail.data) return loadingDrawer('Order', detail, onClose)

  const { order, quotes, invoices } = detail.data
  const actions = ([
    ['quote', order.version > 0 ? 'New quote' : isVendor ? 'Quote' : 'Enter the quote', order.canQuote],
    ['approve', 'Approve', order.canApprove],
    ['send', 'Send for approval', order.canSend],
    ['send_back', 'Ask for a new quote', order.canSendBack],
    ['invoice', 'Add invoice', order.canInvoice],
    ['edit', 'Edit', order.canEdit],
    ['cancel', 'Cancel order', order.canCancel],
    ['flag', 'Flag a discrepancy', canFlag],
  ] as Array<[OrderForm, string, boolean]>).flatMap(([value, label, allowed]) => (allowed ? [[value, label] as [OrderForm, string]] : []))
  const active = actions.some(([value]) => value === action) ? action : null
  const decision = active && active in ORDER_DECISIONS ? active as OrderAction : null
  const seen = `${order.status} ${order.version}`
  const expired = Boolean(order.validUntil && order.validUntil < today() && ['quoted', 'pending'].includes(order.status))

  return (
    <AppDrawer open onClose={onClose} kicker={order.poNumber ?? 'Quote'} title={order.title} subtitle={order.unitLabel ?? 'Whole project'} isSubmitting={busy}>
      <div className="space-y-6">
        <StatusBadge {...ORDER_STATUS[order.status]} />
        {order.note ? <p className="whitespace-pre-wrap break-words border-l-2 border-[color:var(--app-border-strong)] pl-3 text-[13px] text-[color:var(--app-text)]">{order.note}</p> : null}
        <Facts facts={[
          ...(order.vendorName ? [['Vendor', order.vendorName] as [string, string]] : []),
          ['Amount before tax', order.amount === null ? 'Not quoted yet' : money(order.amount)],
          ...(order.poNumber ? [['Billed so far', money(order.billed)], ['Left to bill', money(order.left)]] as Array<[string, string]> : []),
          ...(order.validUntil && !order.poNumber ? [['Quote valid until', `${showDate(order.validUntil)}${order.validUntil < today() ? ' (expired)' : ''}`] as [string, string]] : []),
          ['Work due', showDate(order.dueDate)],
          ...(order.requestedBy ? [['Asked for by', order.requestedBy] as [string, string]] : []),
          ...(order.approvedAt ? [['Approved', `${order.approvedBy ? `${order.approvedBy}, ` : ''}${when(order.approvedAt)}`] as [string, string]] : []),
        ]} />
        {order.brief ? <section className="space-y-1.5"><SectionLabel>What is needed</SectionLabel><p className="whitespace-pre-wrap break-words text-[13.5px] text-[color:var(--app-text-secondary)]">{order.brief}</p></section> : null}
        {expired ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">This quote has expired, so it cannot be approved. A new quote is needed.</p> : null}
        {order.needsProducer && !order.canApprove && !order.ownWork && !expired ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">Only the Executive Producer can approve this one.</p> : null}
        {order.ownWork ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">You entered this quote or sent it for approval, so someone else has to approve it.</p> : null}

        {actions.length > 0 ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <ActionButtons actions={actions} active={active} onPick={setAction} />
            {active === 'edit' ? <EditOrder projectId={projectId} order={order} units={options.units} onDone={done} /> : null}
            {active === 'quote' ? <QuoteForm projectId={projectId} order={order} onDone={done} /> : null}
            {active === 'invoice' ? <InvoiceForm projectId={projectId} order={order} onDone={done} /> : null}
            {active === 'flag' ? <FlagForm projectId={projectId} about={order.poNumber ?? order.title} onDone={done} /> : null}
            {decision ? <DecisionForm key={decision} seen={seen} {...ORDER_DECISIONS[decision]} noteMax={2000} busy={busy} onDone={done} onSubmit={note => run(() => postFinanceService.decide(projectId, order, decision, note), `${order.title} ${ORDER_DECISIONS[decision].done}`, done)} /> : null}
          </div>
        ) : null}

        {order.poNumber ? (
          <section className="space-y-2">
            <SectionLabel>Invoices</SectionLabel>
            {invoices.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">Nothing billed yet.</p> : (
              <ul className="divide-y divide-[color:var(--app-hairline)]">
                {invoices.map(invoice => (
                  <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <button type="button" className="min-w-0 truncate text-[13.5px] font-medium text-[color:var(--app-text)] hover:underline" onClick={() => onInvoice(invoice.id)}>{invoice.number}</button>
                    <span className="flex items-center gap-3 text-[13px] tabular-nums text-[color:var(--app-text)]">{money(invoice.total)}<StatusBadge {...INVOICE_STATUS[invoice.status]} /></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        <section className="space-y-2">
          <SectionLabel>Quotes</SectionLabel>
          {quotes.length === 0 ? <p className="text-[13px] text-[color:var(--app-muted)]">None yet.</p> : (
            <ol className="space-y-3">
              {quotes.map(quote => (
                <LogLine key={quote.id} title={<span className="tabular-nums">Quote {quote.version}: {money(quote.amount)}</span>} note={`${quote.author}. ${when(quote.createdAt)}`}>
                  {quote.note ? <p className="whitespace-pre-wrap break-words text-[13px] text-[color:var(--app-text-secondary)]">{quote.note}</p> : null}
                  {quote.file ? <DocumentLink {...quote.file} /> : null}
                </LogLine>
              ))}
            </ol>
          )}
        </section>
      </div>
    </AppDrawer>
  )
}

/** Not a component of its own, so the panel that is sliding in stays the same one when its content arrives. */
function loadingDrawer(title: string, query: { isError: boolean; error: unknown; refetch: () => unknown }, onClose: () => void) {
  return <AppDrawer open onClose={onClose} title={title}>{query.isError ? <ErrorState message={resolveErrorMessage(query.error)} retry={() => void query.refetch()} /> : <p className="text-[13px] text-[color:var(--app-muted)]">Loading...</p>}</AppDrawer>
}

function FlagForm({ projectId, about, onDone }: { projectId: string; about: string; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  return <DecisionForm seen="flag" label="Raise flag" noteLabel="What looks wrong?" noteRequired noteMax={1998 - about.length} busy={busy} onDone={onDone} onSubmit={note => run(() => postService.raiseFlag(projectId, { area: 'finance', note: `${about}: ${note}` }), 'Flag raised for the Post admins.', onDone)} />
}

function EditOrder({ projectId, order, units, onDone }: { projectId: string; order: Order; units: Finance['units']; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [original] = useState<OrderFields>({ unitId: order.unitId, title: order.title, brief: order.brief, dueDate: order.dueDate })
  const [form, setForm] = useState(original)
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postFinanceService.update(projectId, order.id, changedFields(original, form)), `${form.title} saved.`, onDone) }}>
      <OrderInputs form={form} units={units} setForm={change => setForm({ ...form, ...change })} />
      <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button></div>
    </form>
  )
}

function QuoteForm({ projectId, order, onDone }: { projectId: string; order: Order; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [opened] = useState(order)
  const [form, setForm] = useState({ amount: '', validUntil: '', note: '' })
  const [file, setFile] = useState<File | null>(null)
  if (opened.updatedAt !== order.updatedAt && !busy) return <ChangedMeanwhile onDone={onDone} />
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postFinanceService.quote(projectId, opened, form, file), 'Quote added.', onDone) }}>
      <MoneyField label="Amount before tax" required value={form.amount} onChange={amount => setForm({ ...form, amount })} />
      <FormField label="Valid until" hint="Optional"><input aria-label="Valid until" type="date" min={today()} className={FORM_INPUT_CLASS} value={form.validUntil} onChange={event => setForm({ ...form, validUntil: event.target.value })} /></FormField>
      <DocumentField label="Quote document" hint="Optional. PDF or photo, up to 15 MB" className="sm:col-span-2" onPick={setFile} />
      <FormField label="Note" hint="Optional" className="sm:col-span-2"><textarea aria-label="Note" maxLength={4000} className={FORM_TEXTAREA_CLASS} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} /></FormField>
      <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Add quote'}</button></div>
    </form>
  )
}

function InvoiceForm({ projectId, order, onDone }: { projectId: string; order: Order; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const [form, setForm] = useState({ number: '', invoiceDate: today(), dueDate: '', amount: '', gst: '' })
  const [file, setFile] = useState<File | null>(null)
  const total = Number(form.amount || 0) + Number(form.gst || 0)
  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={event => { event.preventDefault(); run(() => postFinanceService.bill(projectId, order.id, form, file), `Invoice ${form.number} sent.`, onDone) }}>
      <FormField label="Invoice number" required className="sm:col-span-2"><input aria-label="Invoice number" required maxLength={60} className={FORM_INPUT_CLASS} value={form.number} onChange={event => setForm({ ...form, number: event.target.value })} /></FormField>
      <FormField label="Invoice date" required><input aria-label="Invoice date" type="date" required max={today()} className={FORM_INPUT_CLASS} value={form.invoiceDate} onChange={event => setForm({ ...form, invoiceDate: event.target.value })} /></FormField>
      <FormField label="Payment due" hint="Optional"><input aria-label="Payment due" type="date" min={form.invoiceDate} className={FORM_INPUT_CLASS} value={form.dueDate} onChange={event => setForm({ ...form, dueDate: event.target.value })} /></FormField>
      <MoneyField label="Amount before tax" required hint={`Up to ${money(order.left)}`} value={form.amount} onChange={amount => setForm({ ...form, amount })} />
      <MoneyField label="GST" hint={total > 0 ? `Total ${money(Math.round(total * 100) / 100)}` : 'If any'} value={form.gst} onChange={gst => setForm({ ...form, gst })} />
      <DocumentField label="Invoice document" required className="sm:col-span-2" onPick={setFile} />
      <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Sending...' : 'Send invoice'}</button></div>
    </form>
  )
}

type InvoiceFormKey = 'flag' | InvoiceAction
const INVOICE_DECISIONS: Record<Exclude<InvoiceAction, 'pay'>, { label: string; noteLabel?: string; noteRequired?: boolean; hint?: string; done: string }> = {
  verify: { label: 'The work and amount are right', done: 'checked.' },
  approve: { label: 'Approve', done: 'approved.' },
  reject: { label: 'Reject', noteLabel: 'What is wrong?', noteRequired: true, hint: 'The vendor sees this and can send a new one', done: 'rejected.' },
  withdraw: { label: 'Withdraw', done: 'withdrawn.' },
}

function InvoiceDrawer({ projectId, invoiceId, canFlag, onOrder, onClose }: { projectId: string; invoiceId: string; canFlag: boolean; onOrder: (id: string) => void; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['post', projectId, 'invoice', invoiceId], queryFn: () => postFinanceService.invoice(projectId, invoiceId), refetchInterval: LINKS_LAST })
  const [action, setAction] = useState<InvoiceFormKey | null>(null)
  const { run, busy } = usePostAction(projectId)
  const done = () => setAction(null)
  if (!detail.data) return loadingDrawer('Invoice', detail, onClose)

  const invoice = detail.data
  const actions = ([
    ['verify', 'Mark as checked', invoice.canVerify],
    ['approve', 'Approve', invoice.canApprove],
    ['pay', 'Record payment', invoice.canPay],
    ['reject', 'Reject', invoice.canReject],
    ['withdraw', 'Withdraw', invoice.canWithdraw],
    ['flag', 'Flag a discrepancy', canFlag],
  ] as Array<[InvoiceFormKey, string, boolean]>).flatMap(([value, label, allowed]) => (allowed ? [[value, label] as [InvoiceFormKey, string]] : []))
  const active = actions.some(([value]) => value === action) ? action : null
  const decision = active && active in INVOICE_DECISIONS ? active as keyof typeof INVOICE_DECISIONS : null

  return (
    <AppDrawer open onClose={onClose} kicker="Invoice" title={invoice.number} subtitle={[invoice.poNumber, invoice.orderTitle].filter(Boolean).join(', ')} isSubmitting={busy}>
      <div className="space-y-6">
        <StatusBadge {...INVOICE_STATUS[invoice.status]} />
        {invoice.note ? <p className="whitespace-pre-wrap break-words border-l-2 border-[color:var(--app-border-strong)] pl-3 text-[13px] text-[color:var(--app-text)]">{invoice.note}</p> : null}
        <Facts facts={[
          ['Total with tax', <strong className="tabular-nums">{money(invoice.total)}</strong>],
          ['Before tax, and GST', `${money(invoice.amount)} + ${money(invoice.gst)}`],
          ['Dated', showDate(invoice.invoiceDate)],
          ['Payment due', showDate(invoice.dueDate)],
          ...([
            ['Vendor', invoice.vendorName], ['Sent by', invoice.submittedBy], ['Checked by', invoice.verifiedBy], ['Approved by', invoice.approvedBy],
            ['Paid on', invoice.paidOn && showDate(invoice.paidOn)], ['Tax deducted (TDS)', invoice.tds > 0 && money(invoice.tds)], ['Paid to the vendor', invoice.tds > 0 && money(Math.round((invoice.total - invoice.tds) * 100) / 100)], ['Payment reference', invoice.paymentReference],
          ] as Array<[string, string | null | undefined | false]>).filter((fact): fact is [string, string] => Boolean(fact[1])),
        ]} />
        <section className="space-y-1.5"><SectionLabel>Document</SectionLabel><DocumentLink name={invoice.fileName} url={invoice.url} /></section>
        <button type="button" className={SMALL_BUTTON} onClick={() => onOrder(invoice.orderId)}>Open {invoice.poNumber ?? 'the order'}</button>
        {invoice.ownWork ? <p className="text-[13px] text-[color:var(--app-text-secondary)]">You sent or checked this invoice, so someone else has to do the next step.</p> : null}

        {actions.length > 0 ? (
          <div className="space-y-4 border-y border-[color:var(--app-border)] py-4">
            <ActionButtons actions={actions} active={active} onPick={setAction} />
            {active === 'flag' ? <FlagForm projectId={projectId} about={`Invoice ${invoice.number}`} onDone={done} /> : null}
            {active === 'pay' ? <PaymentForm projectId={projectId} invoice={invoice} onDone={done} /> : null}
            {decision ? (INVOICE_DECISIONS[decision].noteRequired
              ? <DecisionForm key={decision} seen={invoice.status} {...INVOICE_DECISIONS[decision]} noteMax={2000} busy={busy} onDone={done} onSubmit={note => run(() => postFinanceService.decideInvoice(projectId, invoice, decision, { note }), `Invoice ${invoice.number} ${INVOICE_DECISIONS[decision].done}`, done)} />
              : <button type="button" className={FORM_BTN_PRIMARY} disabled={busy} onClick={() => run(() => postFinanceService.decideInvoice(projectId, invoice, decision, {}), `Invoice ${invoice.number} ${INVOICE_DECISIONS[decision].done}`, done)}>{busy ? 'Saving...' : INVOICE_DECISIONS[decision].label}</button>) : null}
          </div>
        ) : null}
      </div>
    </AppDrawer>
  )
}

function PaymentForm({ projectId, invoice, onDone }: { projectId: string; invoice: Invoice; onDone: () => void }) {
  const { run, busy } = usePostAction(projectId)
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ paidOn: today(), tds: '', reference: '' })
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={event => {
        event.preventDefault()
        run(async () => {
          await postFinanceService.decideInvoice(projectId, invoice, 'pay', { ...form, tds: form.tds || '0' })
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['project-planning', projectId] }),
            queryClient.invalidateQueries({ queryKey: ['reports-summary', projectId] }),
            queryClient.invalidateQueries({ queryKey: ['projects'] }),
          ])
        }, `Invoice ${invoice.number} marked as paid and synced to main Budget.`, onDone)
      }}
    >
      <p className="text-[13px] text-[color:var(--app-text-secondary)] sm:col-span-2">This notes a payment you made elsewhere. ProdSync does not move any money, and it cannot be undone.</p>
      <FormField label="Paid on" required><input aria-label="Paid on" type="date" required max={today()} className={FORM_INPUT_CLASS} value={form.paidOn} onChange={event => setForm({ ...form, paidOn: event.target.value })} /></FormField>
      <MoneyField label="TDS deducted" hint="If any" value={form.tds} onChange={tds => setForm({ ...form, tds })} />
      <FormField label="Payment reference" hint="Optional. The vendor sees this" className="sm:col-span-2"><input aria-label="Payment reference" maxLength={120} placeholder="UTR or cheque number" className={FORM_INPUT_CLASS} value={form.reference} onChange={event => setForm({ ...form, reference: event.target.value })} /></FormField>
      <div className="sm:col-span-2"><button type="submit" className={FORM_BTN_PRIMARY} disabled={busy}>{busy ? 'Saving...' : 'Mark as paid'}</button></div>
    </form>
  )
}
