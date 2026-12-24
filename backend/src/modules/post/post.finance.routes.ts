import { Router, type Request } from 'express'
import { z } from 'zod'
import { adminClient } from '../../config/supabaseClient'
import { requireIdempotency } from '../../middleware/idempotency.middleware'
import { listBudgetAllocations } from '../../services/budgetAllocation.service'
import { asyncHandler } from '../../utils/asyncHandler'
import { withExportGuard } from '../../utils/exportGuard'
import { removeFile, signedFileUrls, storeFile } from '../../utils/fileStorage'
import { HttpError } from '../../utils/httpError'
import { subtractMoney, sumMoney } from '../../utils/money'
import { isExpired } from '../../utils/postDelivery'
import { invoiceRights, lapsed, isProducer, LIVE_INVOICES, orderRights, poNumber, seesPostBudget, type InvoiceStatus, type OrderStatus } from '../../utils/postFinance'
import { getPostRole, isVendorTitle, type PostAccess } from '../../utils/postRoles'
import { actorOf, audit, canHire, dateSchema, documentUpload, fetchAll, invalidateBudgetAndReportCaches, isPostSchemaError, loadAllUnits, loadUnits, loadVendors, moneySchema, optionalDateSchema, requirePost, sentDocument, syncPostExpenseToMainBudget, throwConflict, toCsv } from './post.shared'

// Vendor quotes, purchase orders and invoices: /api/projects/:projectId/post/finance
// Recording a payment here moves no money: it notes one made elsewhere.
export const financeRouter = Router({ mergeParams: true })
financeRouter.use(requirePost('finance', 'read'))

const id = z.string().uuid()
const text = (max: number) => z.string().trim().max(max)
const orderFields = {
  unitId: id.nullable(),
  title: text(200).min(1, 'Enter what the work is.'),
  brief: text(4000),
  dueDate: dateSchema,
}
const createOrderSchema = z.object({ ...orderFields, vendorId: id, unitId: orderFields.unitId.default(null), brief: orderFields.brief.default(''), dueDate: dateSchema.default(null) })
const updateOrderSchema = z.object(orderFields).partial()
/** seen is the order's updatedAt: a quote answers the work as it was described when the vendor read it. */
const quoteSchema = z.object({ version: z.coerce.number().int().min(0), seen: z.string(), amount: moneySchema, validUntil: optionalDateSchema, note: text(4000).default('') })
const orderDecisionSchema = z.object({
  action: z.enum(['send', 'approve', 'send_back', 'cancel']),
  status: z.string(), version: z.number().int().min(0), note: text(2000).default(''),
})
const invoiceSchema = z.object({
  number: text(60).min(1, 'Enter the invoice number.'),
  invoiceDate: dateSchema.refine((value: string | null) => value !== null, 'Enter the invoice date.'),
  dueDate: optionalDateSchema,
  amount: moneySchema,
  gst: moneySchema.default(0),
})
const invoiceDecisionSchema = z.object({
  action: z.enum(['verify', 'approve', 'reject', 'withdraw', 'pay']),
  status: z.string(), note: text(2000).default(''),
  paidOn: dateSchema.default(null), tds: moneySchema.default(0), reference: text(120).default(''),
})
const limitSchema = z.object({ limit: moneySchema })
const budgetCapSchema = z.object({ cap: moneySchema.nullable() })

interface OrderRow {
  id: string
  vendor_id: string
  department: string | null
  unit_id: string | null
  title: string
  brief: string
  due_date: string | null
  status: OrderStatus
  version: number
  amount: number | null
  valid_until: string | null
  po_number: number | null
  requested_by_name: string
  quoted_by: string | null
  sent_by: string | null
  approved_by_name: string | null
  approved_at: string | null
  note: string
  created_at: string
  updated_at: string
}
interface QuoteRow {
  id: string
  version: number
  amount: number
  valid_until: string | null
  note: string
  file_name: string | null
  file_path: string | null
  author_name: string
  author_role: string
  created_at: string
}
interface InvoiceRow {
  id: string
  order_id: string
  vendor_id: string
  number: string
  invoice_date: string
  due_date: string | null
  amount: number
  gst: number
  file_name: string
  file_path: string
  status: InvoiceStatus
  submitted_by: string | null
  submitted_by_name: string
  verified_by: string | null
  verified_by_name: string | null
  approved_by_name: string | null
  approved_at: string | null
  paid_on: string | null
  tds: number
  payment_reference: string | null
  note: string
  created_at: string
}

const ORDER_COLUMNS = 'id, vendor_id, department, unit_id, title, brief, due_date, status, version, amount, valid_until, po_number, requested_by_name, quoted_by, sent_by, approved_by_name, approved_at, note, created_at, updated_at'
const QUOTE_COLUMNS = 'id, version, amount, valid_until, note, file_name, file_path, author_name, author_role, created_at'
const INVOICE_COLUMNS = 'id, order_id, vendor_id, number, invoice_date, due_date, amount, gst, file_name, file_path, status, submitted_by, submitted_by_name, verified_by, verified_by_name, approved_by_name, approved_at, paid_on, tds, payment_reference, note, created_at'
const FIELD_COLUMNS = { unitId: 'unit_id', title: 'title', brief: 'brief', dueDate: 'due_date' } as const
const CHANGED = 'Someone else just changed this. Reload and try again.'
const STALE = 'This changed while you had it open. Look at it again, then decide.'
const NOT_ALLOWED = 'Your Post Production role does not allow this.'

type Actor = ReturnType<typeof actorOf>

/** Vendors see their own orders, department heads their department's, everyone else who gets this far all of them. */
const mayRead = (post: PostAccess, order: Pick<OrderRow, 'vendor_id' | 'department'>) =>
  post.tier === 'vendor' ? order.vendor_id === post.vendorId : post.tier !== 'dept_head' || order.department === post.department

const loadOrders = (projectId: string, post: PostAccess) => fetchAll<OrderRow>((from, to) => {
  let query = adminClient.from('post_orders').select(ORDER_COLUMNS).eq('project_id', projectId)
  if (post.tier === 'vendor') query = query.eq('vendor_id', post.vendorId)
  if (post.tier === 'dept_head') query = query.eq('department', post.department)
  return query.order('created_at', { ascending: false }).order('id').range(from, to)
})

const loadInvoices = (projectId: string, post: PostAccess) => fetchAll<InvoiceRow>((from, to) => {
  const query = adminClient.from('post_invoices').select(INVOICE_COLUMNS).eq('project_id', projectId)
  return (post.tier === 'vendor' ? query.eq('vendor_id', post.vendorId) : query).order('created_at', { ascending: false }).order('id').range(from, to)
})

async function loadOrder(projectId: string, post: PostAccess, orderId: unknown) {
  const { data, error } = await adminClient.from('post_orders').select(ORDER_COLUMNS).eq('project_id', projectId).eq('id', id.parse(orderId)).maybeSingle()
  if (error) throw error
  if (!data || !mayRead(post, data as OrderRow)) throw new HttpError(404, 'That order was not found.')
  return data as OrderRow
}

async function loadInvoice(projectId: string, post: PostAccess, invoiceId: unknown) {
  const { data, error } = await adminClient.from('post_invoices').select(INVOICE_COLUMNS).eq('project_id', projectId).eq('id', id.parse(invoiceId)).maybeSingle()
  if (error) throw error
  if (!data) throw new HttpError(404, 'That invoice was not found.')
  const invoice = data as InvoiceRow
  const order = await loadOrder(projectId, post, invoice.order_id).catch(reason => {
    throw reason instanceof HttpError ? new HttpError(404, 'That invoice was not found.') : reason
  })
  return { invoice, order }
}

async function loadBills(projectId: string, orderId: string) {
  return fetchAll<InvoiceRow>((from, to) => adminClient.from('post_invoices').select(INVOICE_COLUMNS)
    .eq('project_id', projectId).eq('order_id', orderId).order('created_at', { ascending: false }).order('id').range(from, to))
}

async function loadProject(projectId: string) {
  let res = await adminClient.from('projects').select('post_po_limit, post_budget_cap, currency_code').eq('id', projectId).maybeSingle()
  if (res.error && isPostSchemaError(res.error)) {
    res = await adminClient.from('projects').select('post_po_limit, currency_code').eq('id', projectId).maybeSingle()
  }
  if (res.error) throw res.error
  const project = res.data as { post_po_limit?: number | string | null; post_budget_cap?: number | string | null; currency_code?: string | null } | null
  const rawCap = project?.post_budget_cap
  return {
    limit: Number(project?.post_po_limit ?? 0),
    postBudgetCap: rawCap === undefined || rawCap === null ? null : Number(rawCap),
    currency: project?.currency_code ?? 'INR',
  }
}

const live = (invoices: InvoiceRow[]) => invoices.filter(invoice => LIVE_INVOICES.includes(invoice.status))
const leftToBill = (order: OrderRow, bills: InvoiceRow[]) => (order.status === 'approved' ? subtractMoney(order.amount, sumMoney(live(bills).map(bill => bill.amount))) : 0)

/** What a row looks like to this person. Vendors never learn who inside the production decided, or what is needed to approve. */
async function presenter(projectId: string, post: PostAccess, userId: string) {
  const [allUnits, vendors, projectMeta] = await Promise.all([loadAllUnits(projectId), post.tier === 'vendor' ? [] : loadVendors(projectId), loadProject(projectId)])
  const { limit, postBudgetCap } = projectMeta
  const unitLabels = new Map(allUnits.map(unit => [unit.id, unit.label] as const))
  const vendorNames = new Map(vendors.map(vendor => [vendor.id, vendor.name] as const))
  const inside = post.tier !== 'vendor'
  const vendorOf = (vendorId: string) => (inside ? { vendorName: vendorNames.get(vendorId) ?? 'Former vendor' } : {})

  const order = (row: OrderRow, bills: InvoiceRow[]) => {
    const { ownWork, canInvoice, ...rights } = orderRights(post, userId, limit, row)
    const left = leftToBill(row, bills)
    return {
      id: row.id,
      title: row.title,
      brief: row.brief,
      unitId: row.unit_id,
      unitLabel: row.unit_id ? unitLabels.get(row.unit_id) ?? null : null,
      dueDate: row.due_date,
      status: row.status,
      version: row.version,
      amount: row.amount === null ? null : Number(row.amount),
      validUntil: row.valid_until,
      poNumber: row.po_number ? poNumber(row.po_number) : null,
      billed: sumMoney(live(bills).map(bill => bill.amount)),
      left,
      note: row.note,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      approvedAt: row.approved_at,
      ...vendorOf(row.vendor_id),
      ...(inside && { department: row.department, requestedBy: row.requested_by_name, approvedBy: row.approved_by_name, needsProducer: row.status === 'pending' && Number(row.amount) > limit }),
      ...rights,
      canInvoice: canInvoice && left > 0,
      // The database keeps a PO open for as long as something is billed on it.
      canCancel: rights.canCancel && live(bills).length === 0,
      ownWork,
      // An expired quote can only go back to the vendor, and somebody has to do that.
      waitsForYou: rights.canApprove || rights.canSend || (rights.canSendBack && lapsed(row)) || (post.tier === 'vendor' && row.status === 'requested'),
    }
  }
  const invoice = (row: InvoiceRow, parent: OrderRow) => {
    const rights = invoiceRights(post, userId, { ...row, department: parent.department })
    return {
      id: row.id,
      orderId: row.order_id,
      orderTitle: parent.title,
      poNumber: parent.po_number ? poNumber(parent.po_number) : null,
      number: row.number,
      invoiceDate: row.invoice_date,
      dueDate: row.due_date,
      amount: Number(row.amount),
      gst: Number(row.gst),
      total: sumMoney([row.amount, row.gst]),
      status: row.status,
      note: row.note,
      paidOn: row.paid_on,
      tds: Number(row.tds),
      paymentReference: row.payment_reference,
      fileName: row.file_name,
      createdAt: row.created_at,
      ...vendorOf(row.vendor_id),
      ...(inside && { submittedBy: row.submitted_by_name, verifiedBy: row.verified_by_name, approvedBy: row.approved_by_name }),
      ...rights,
      waitsForYou: rights.canVerify || rights.canApprove || rights.canPay,
    }
  }
  return { order, invoice, limit, postBudgetCap, units: allUnits.flatMap(({ id: unitId, label, removed }) => (removed ? [] : [{ id: unitId, label }])), vendors }
}

financeRouter.get('/', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  // ponytail: reads everything and the page filters. A series has a few hundred orders and invoices.
  const [orders, invoices, present, spending] = await Promise.all([
    loadOrders(projectId, post), loadInvoices(projectId, post), presenter(projectId, post, userId), seesPostBudget(post) ? loadSpending(projectId) : null,
  ])
  const parents = new Map(orders.map(order => [order.id, order] as const))
  const bills = new Map<string, InvoiceRow[]>()
  for (const invoice of invoices) bills.set(invoice.order_id, [...(bills.get(invoice.order_id) ?? []), invoice])
  const canRequest = ['admin', 'dept_head'].includes(post.tier)

  res.json({
    orders: orders.map(order => present.order(order, bills.get(order.id) ?? [])),
    // A department head's list of orders is already theirs alone; their invoices follow from it.
    invoices: invoices.flatMap(invoice => { const parent = parents.get(invoice.order_id); return parent ? [present.invoice(invoice, parent)] : [] }),
    canRequest,
    vendors: canRequest ? present.vendors.filter(vendor => canHire(post, vendor.type)).map(({ id: vendorId, name }) => ({ id: vendorId, name })) : [],
    units: canRequest ? present.units : [],
    canExport: seesPostBudget(post) || post.tier === 'auditor',
    limit: post.tier === 'admin' || isProducer(post) ? present.limit : null,
    canSetLimit: isProducer(post),
    canSetBudgetCap: seesPostBudget(post) && (post.isOwner || post.tier === 'admin' || isProducer(post)),
    summary: spending && summarise(spending, orders, invoices, present.postBudgetCap),
  })
}))

const loadSpending = (projectId: string) => Promise.all([
  listBudgetAllocations(projectId),
  fetchAll<{ amount: number }>((from, to) => adminClient.from('post_claims').select('id, amount').eq('project_id', projectId).eq('status', 'locked').is('deleted_at', null).order('id').range(from, to)),
])

/** Post's own money, and nothing of the rest of the project's budget. */
function summarise([allocations, claims]: Awaited<ReturnType<typeof loadSpending>>, orders: OrderRow[], invoices: InvoiceRow[], postBudgetCap: number | null) {
  const total = (rows: InvoiceRow[]) => sumMoney(rows.flatMap(row => [row.amount, row.gst]))
  const issued = orders.filter(order => order.status === 'approved')
  const allocated = allocations.find(row => row.department === 'post')?.allocatedAmount ?? 0
  const budget = postBudgetCap !== null ? postBudgetCap : allocated > 0 ? allocated : null
  const approved = total(invoices.filter(invoice => invoice.status === 'approved'))
  const paid = total(invoices.filter(invoice => invoice.status === 'paid'))
  const overheads = sumMoney(claims.map(claim => claim.amount))
  const settled = new Set(issued.map(order => order.id))
  // Still to come on issued POs: their worth less what is already approved or paid.
  const committed = subtractMoney(
    sumMoney(issued.map(order => order.amount)),
    sumMoney(invoices.filter(invoice => settled.has(invoice.order_id) && (invoice.status === 'approved' || invoice.status === 'paid')).map(invoice => invoice.amount)),
  )
  return { budget, committed, toPay: approved, paid, overheads, left: budget !== null ? subtractMoney(budget, sumMoney([committed, approved, paid, overheads])) : null }
}

const say = (currency: string, amount: unknown) => `${currency} ${Number(amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const nameOf = async (projectId: string, vendorId: string) => (await loadVendors(projectId)).find(vendor => vendor.id === vendorId)?.name ?? 'a former vendor'
const aboutOrder = (row: Pick<OrderRow, 'title' | 'department' | 'po_number'>) =>
  ({ area: 'finance' as const, department: row.department, entity: 'vendor order', label: row.po_number ? `${poNumber(row.po_number)}, ${row.title}` : row.title })

async function checkUnit(projectId: string, unitId: string | null | undefined) {
  if (unitId && !(await loadUnits(projectId)).some(unit => unit.id === unitId)) throw new HttpError(400, 'That episode or reel no longer exists.')
}

financeRouter.post('/orders', requirePost('finance', 'submit'), requireIdempotency('post:orders:create'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  if (actor.post.tier === 'vendor') throw new HttpError(403, NOT_ALLOWED)
  const payload = createOrderSchema.parse(req.body)
  const [vendors] = await Promise.all([loadVendors(actor.projectId), checkUnit(actor.projectId, payload.unitId)])
  const vendor = vendors.find(item => item.id === payload.vendorId && canHire(actor.post, item.type))
  if (!vendor) throw new HttpError(400, 'Choose a vendor who works in Post Production for your department.')
  const row = {
    project_id: actor.projectId, vendor_id: vendor.id, department: getPostRole(vendor.type)?.department ?? null, unit_id: payload.unitId, title: payload.title, brief: payload.brief,
    due_date: payload.dueDate, status: 'requested', version: 0, amount: null, valid_until: null, po_number: null, requested_by: actor.userId, requested_by_name: actor.name, quoted_by: null, sent_by: null, note: '',
  }
  const { data, error } = await adminClient.from('post_orders').insert(row).select('id').single()
  if (error) throw error
  await audit(actor, { ...aboutOrder(row), action: 'asked for a quote:', entityId: data.id, details: { vendor: vendor.name } })
  res.status(201).json({ id: data.id })
}))

financeRouter.get('/orders/:orderId', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const orderId = id.parse(req.params.orderId)
  // Side by side: when the order is not theirs to see, the first of these throws and the rest is never sent.
  const [order, { data, error }, bills, present] = await Promise.all([
    loadOrder(projectId, post, orderId),
    adminClient.from('post_quotes').select(QUOTE_COLUMNS).eq('project_id', projectId).eq('order_id', orderId).order('version', { ascending: false }),
    loadBills(projectId, orderId),
    presenter(projectId, post, userId),
  ])
  if (error) throw error
  const quotes = (data ?? []) as QuoteRow[]
  const urls = await signedFileUrls(quotes.flatMap(quote => quote.file_path ?? []))
  res.json({
    order: present.order(order, bills),
    quotes: quotes.map(quote => ({
      id: quote.id, version: quote.version, amount: Number(quote.amount), validUntil: quote.valid_until, note: quote.note,
      file: quote.file_path ? { name: quote.file_name ?? 'Document', url: urls.get(quote.file_path) ?? null } : null,
      // A quote entered for the vendor carries the name of someone in the production.
      author: post.tier === 'vendor' && !isVendorTitle(quote.author_role) ? 'The production' : `${quote.author_name}, ${quote.author_role}`,
      createdAt: quote.created_at,
    })),
    invoices: bills.map(bill => present.invoice(bill, order)),
  })
}))

financeRouter.patch('/orders/:orderId', requirePost('finance', 'submit'), asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = updateOrderSchema.parse(req.body)
  const order = await loadOrder(actor.projectId, actor.post, req.params.orderId)
  if (!orderRights(actor.post, actor.userId, 0, { ...order, status: 'requested' }).canEdit) throw new HttpError(403, NOT_ALLOWED)
  const changed = (Object.keys(FIELD_COLUMNS) as Array<keyof typeof FIELD_COLUMNS>).filter(key => payload[key] !== undefined && payload[key] !== order[FIELD_COLUMNS[key]])
  if (changed.length === 0) return res.json({ ok: true })
  if (order.status !== 'requested') throw new HttpError(409, 'The vendor has already quoted for this. Ask for a new quote first.')
  if (changed.includes('unitId')) await checkUnit(actor.projectId, payload.unitId)
  const { data, error } = await adminClient.from('post_orders').update(Object.fromEntries(changed.map(key => [FIELD_COLUMNS[key], payload[key]])))
    .eq('project_id', actor.projectId).eq('id', order.id).eq('status', 'requested').select('id')
  if (error) throwConflict(error)
  if (!data?.length) throw new HttpError(409, CHANGED)
  await audit(actor, { ...aboutOrder({ ...order, title: payload.title ?? order.title }), action: 'updated', entityId: order.id, details: { changed: changed.map(key => ({ unitId: 'episode or reel', dueDate: 'due date' } as Record<string, string>)[key] ?? key).join(', ') } })
  res.json({ ok: true })
}))

/** Moves an order on, unless someone else moved it in the meantime. */
async function moveOrder(projectId: string, order: OrderRow, change: Record<string, unknown>) {
  const { data, error } = await adminClient.from('post_orders').update(change)
    .eq('project_id', projectId).eq('id', order.id).eq('status', order.status).eq('version', order.version).eq('updated_at', order.updated_at).select('id')
  if (error?.code === '23505') return false
  if (error) throwConflict(error)
  if (!data?.length) throw new HttpError(409, CHANGED)
  return true
}

/** Decides who may send a file before any of it is read. */
const gateQuote = asyncHandler(async (req, _res, next) => {
  const { post, projectId, userId } = actorOf(req)
  const order = await loadOrder(projectId, post, req.params.orderId)
  if (!orderRights(post, userId, 0, { ...order, status: 'requested' }).canQuote) throw new HttpError(403, NOT_ALLOWED)
  if (order.status !== 'requested' && order.status !== 'quoted') throw new HttpError(409, 'This is no longer open for quotes.')
  next()
})

const storeDocument = async (actor: Actor, req: Request) => {
  const document = sentDocument(req)
  return document && { name: document.name, path: (await storeFile(actor.projectId, 'post-finance', document.file)).storagePath }
}

financeRouter.post('/orders/:orderId/quotes', gateQuote, requireIdempotency('post:orders:quote'), documentUpload, asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = quoteSchema.parse(req.body)
  if (payload.amount <= 0) throw new HttpError(400, 'Enter the amount before tax.')
  if (isExpired({ expires_on: payload.validUntil })) throw new HttpError(400, 'This quote has already expired.')
  const order = await loadOrder(actor.projectId, actor.post, req.params.orderId)
  if (payload.version !== order.version || payload.seen !== order.updated_at || !['requested', 'quoted'].includes(order.status)) throw new HttpError(409, 'This changed while you had it open. Look at it again, then quote.')

  const file = await storeDocument(actor, req)
  const version = order.version + 1
  try {
    await moveOrder(actor.projectId, order, { status: 'quoted', version, amount: payload.amount, valid_until: payload.validUntil, quoted_by: actor.userId, sent_by: null, note: '' })
  } catch (reason) {
    if (file) await removeFile(file.path)
    throw reason
  }
  const { error } = await adminClient.from('post_quotes').insert({
    project_id: actor.projectId, order_id: order.id, version, amount: payload.amount, valid_until: payload.validUntil, note: payload.note,
    file_name: file?.name ?? null, file_path: file?.path ?? null, author_id: actor.userId, author_name: actor.name, author_role: actor.post.title,
  })
  if (error) throw error
  const { currency } = await loadProject(actor.projectId)
  await audit(actor, { ...aboutOrder(order), action: 'quoted for', entityId: order.id, details: { amount: say(currency, payload.amount), quote: version, ...(file && { document: file.name }) } })
  res.status(201).json({ version })
}))

const ORDER_STEPS = {
  send: { from: ['quoted'], to: 'pending', action: 'sent for approval:' },
  approve: { from: ['pending'], to: 'approved', action: 'approved' },
  send_back: { from: ['quoted', 'pending'], to: 'requested', action: 'asked for a new quote:' },
  cancel: { from: ['requested', 'quoted', 'pending', 'approved'], to: 'cancelled', action: 'cancelled' },
} as const

financeRouter.post('/orders/:orderId/decision', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { action, status, version, note } = orderDecisionSchema.parse(req.body)
  const order = await loadOrder(actor.projectId, actor.post, req.params.orderId)
  if (actor.post.tier === 'vendor') throw new HttpError(403, NOT_ALLOWED)
  const step = ORDER_STEPS[action]
  if (status !== order.status || version !== order.version || !(step.from as readonly string[]).includes(order.status)) throw new HttpError(409, STALE)

  const { limit, currency } = await loadProject(actor.projectId)
  const rights = orderRights(actor.post, actor.userId, limit, { ...order, valid_until: null })
  if (action === 'approve' && rights.ownWork) throw new HttpError(403, 'You entered this quote or sent it for approval yourself. Someone else has to approve it.')
  if (action === 'approve' && actor.post.tier === 'admin' && Number(order.amount) > limit) throw new HttpError(403, 'This is above the limit, so the Executive Producer has to approve it.')
  if (!{ send: rights.canSend, approve: rights.canApprove, send_back: rights.canSendBack, cancel: rights.canCancel }[action]) throw new HttpError(403, NOT_ALLOWED)
  if ((action === 'send' || action === 'approve') && isExpired({ expires_on: order.valid_until })) throw new HttpError(409, 'This quote has expired. Ask for a new one.')
  if ((action === 'send_back' || action === 'cancel') && !note) throw new HttpError(400, action === 'cancel' ? 'Say why it is cancelled.' : 'Tell the vendor what should change.')

  let number = order.po_number
  if (action === 'approve') {
    // Two POs issued at the same moment want the same number; the database lets one have it and the other takes the next.
    for (let attempt = 0; ; attempt++) {
      const { data, error } = await adminClient.from('post_orders').select('po_number').eq('project_id', actor.projectId).gt('po_number', 0).order('po_number', { ascending: false }).limit(1)
      if (error) throw error
      number = Number((data as Array<{ po_number: number }> | null)?.[0]?.po_number ?? 0) + 1
      if (await moveOrder(actor.projectId, order, { status: 'approved', po_number: number, approved_by_name: actor.name, approved_at: new Date().toISOString(), note: '' })) break
      if (attempt === 20) throw new HttpError(409, 'Many POs are being approved right now. Try again.')
    }
  } else {
    await moveOrder(actor.projectId, order, {
      status: step.to,
      ...(action === 'send' && { sent_by: actor.userId }),
      ...(action === 'send_back' && { note, sent_by: null }),
      // The reason can name another vendor, so this one is not shown it.
      ...(action === 'cancel' && { note: '' }),
    })
  }
  await audit(actor, {
    ...aboutOrder({ ...order, po_number: number }), action: step.action, entityId: order.id,
    details: { vendor: await nameOf(actor.projectId, order.vendor_id), ...(order.amount !== null && { amount: say(currency, order.amount) }), ...(action === 'approve' && { limit: say(currency, limit) }), ...(note && { note }) },
  })
  res.json({ ok: true })
}))

// ─── Invoices ────────────────────────────────────────────────────────────────

const gateInvoice = asyncHandler(async (req, _res, next) => {
  const { post, projectId, userId } = actorOf(req)
  const order = await loadOrder(projectId, post, req.params.orderId)
  if (!orderRights(post, userId, 0, { ...order, status: 'approved' }).canInvoice) throw new HttpError(403, NOT_ALLOWED)
  if (order.status !== 'approved') throw new HttpError(409, 'This PO is not open for invoices.')
  next()
})

financeRouter.post('/orders/:orderId/invoices', gateInvoice, requireIdempotency('post:invoices:create'), documentUpload, asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const payload = invoiceSchema.parse(req.body)
  if (payload.amount <= 0) throw new HttpError(400, 'Enter the amount before tax.')
  // A day of grace: it may already be tomorrow where they are.
  if (Date.parse(payload.invoiceDate) > Date.now() + 86_400_000) throw new HttpError(400, 'The invoice date is in the future.')
  if (payload.gst > payload.amount) throw new HttpError(400, 'The tax cannot be more than the amount.')
  if (payload.dueDate && payload.dueDate < payload.invoiceDate) throw new HttpError(400, 'The due date is before the invoice date.')
  if (!sentDocument(req)) throw new HttpError(400, 'Attach the invoice.')
  const order = await loadOrder(actor.projectId, actor.post, req.params.orderId)
  const { currency } = await loadProject(actor.projectId)
  const left = leftToBill(order, await loadBills(actor.projectId, order.id))
  if (payload.amount > left) throw new HttpError(409, `This is more than is left to bill on the PO (${say(currency, left)}).`)

  const file = (await storeDocument(actor, req))!
  const { data, error } = await adminClient.from('post_invoices').insert({
    project_id: actor.projectId, order_id: order.id, vendor_id: order.vendor_id, number: payload.number, invoice_date: payload.invoiceDate, due_date: payload.dueDate,
    amount: payload.amount, gst: payload.gst, file_name: file.name, file_path: file.path, status: 'submitted', submitted_by: actor.userId, submitted_by_name: actor.name,
    verified_by: null, paid_on: null, tds: 0, payment_reference: null, note: '',
  }).select('id').single()
  if (error) {
    await removeFile(file.path)
    if (error.code === '23505') throw new HttpError(409, 'This invoice number was already sent.')
    throwConflict(error)
  }
  await audit(actor, {
    ...aboutInvoice({ number: payload.number }, order), action: 'submitted', entityId: data!.id,
    details: { amount: say(currency, payload.amount), tax: say(currency, payload.gst), document: file.name },
  })
  res.status(201).json({ id: data!.id })
}))

const aboutInvoice = (invoice: Pick<InvoiceRow, 'number'>, order: Pick<OrderRow, 'department' | 'po_number'>) =>
  ({ area: 'finance' as const, department: order.department, entity: 'invoice', label: `invoice ${invoice.number} on ${order.po_number ? poNumber(order.po_number) : 'an order'}` })

financeRouter.get('/invoices/:invoiceId', asyncHandler(async (req, res) => {
  const { post, projectId, userId } = actorOf(req)
  const [{ invoice, order, urls }, present] = await Promise.all([
    loadInvoice(projectId, post, req.params.invoiceId).then(async found => ({ ...found, urls: await signedFileUrls([found.invoice.file_path]) })),
    presenter(projectId, post, userId),
  ])
  res.json({ invoice: { ...present.invoice(invoice, order), url: urls.get(invoice.file_path) ?? null } })
}))

const INVOICE_STEPS = {
  verify: { from: ['submitted'], to: 'verified', action: 'verified' },
  approve: { from: ['verified'], to: 'approved', action: 'approved' },
  reject: { from: ['submitted', 'verified', 'approved'], to: 'rejected', action: 'rejected' },
  withdraw: { from: ['submitted'], to: 'withdrawn', action: 'withdrew' },
  pay: { from: ['approved'], to: 'paid', action: 'recorded the payment of' },
} as const

financeRouter.post('/invoices/:invoiceId/decision', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const { action, status, note, paidOn, tds, reference } = invoiceDecisionSchema.parse(req.body)
  const { invoice, order } = await loadInvoice(actor.projectId, actor.post, req.params.invoiceId)
  const step = INVOICE_STEPS[action]
  if (status !== invoice.status || !(step.from as readonly string[]).includes(invoice.status)) throw new HttpError(409, STALE)
  const rights = invoiceRights(actor.post, actor.userId, { ...invoice, department: order.department })
  if ((action === 'verify' || action === 'approve') && rights.ownWork) throw new HttpError(403, 'You sent or checked this invoice yourself. Someone else has to do this step.')
  if (!{ verify: rights.canVerify, approve: rights.canApprove, reject: rights.canReject, withdraw: rights.canWithdraw, pay: rights.canPay }[action]) throw new HttpError(403, NOT_ALLOWED)
  if (action === 'reject' && !note) throw new HttpError(400, 'Tell the vendor what is wrong.')
  const total = sumMoney([invoice.amount, invoice.gst])
  if (action === 'pay') {
    if (!paidOn) throw new HttpError(400, 'Enter the day it was paid.')
    // A day of grace: it may already be tomorrow where they are.
    if (Date.parse(paidOn) > Date.now() + 86_400_000) throw new HttpError(400, 'The payment date is in the future.')
    if (tds > total) throw new HttpError(400, 'The tax deducted is more than the invoice.')
  }

  const { data, error } = await adminClient.from('post_invoices').update({
    status: step.to,
    ...(action === 'verify' && { verified_by: actor.userId, verified_by_name: actor.name }),
    ...(action === 'approve' && { approved_by_name: actor.name, approved_at: new Date().toISOString() }),
    ...(action === 'reject' && { note }),
    ...(action === 'pay' && { paid_on: paidOn, tds, payment_reference: reference || null }),
  }).eq('project_id', actor.projectId).eq('id', invoice.id).eq('status', invoice.status).select('id')
  if (error) throwConflict(error)
  if (!data?.length) throw new HttpError(409, CHANGED)
  const { currency } = await loadProject(actor.projectId)
  const vendorName = await nameOf(actor.projectId, invoice.vendor_id)
  if (action === 'pay') {
    await syncPostExpenseToMainBudget({
      projectId: actor.projectId,
      recordId: invoice.id,
      source: 'post_invoice',
      targetTable: 'post_invoices',
      title: `Invoice ${invoice.number} · ${order.title}`,
      vendorName,
      incurredOn: paidOn!,
      amount: total,
      currencyCode: currency,
      requestedBy: invoice.submitted_by ?? actor.userId,
      status: 'paid',
      metadata: { source: 'post_invoice', orderId: order.id, invoiceId: invoice.id },
    })
  } else if (action === 'reject' && invoice.status === 'paid') {
    await syncPostExpenseToMainBudget({
      projectId: actor.projectId,
      recordId: invoice.id,
      source: 'post_invoice',
      targetTable: 'post_invoices',
      title: `Invoice ${invoice.number} · ${order.title}`,
      vendorName,
      incurredOn: invoice.invoice_date,
      amount: total,
      currencyCode: currency,
      requestedBy: invoice.submitted_by ?? actor.userId,
      status: 'cancelled',
      metadata: { source: 'post_invoice', orderId: order.id, invoiceId: invoice.id },
    })
  }
  await audit(actor, {
    ...aboutInvoice(invoice, order), action: step.action, entityId: invoice.id,
    // The payment reference stays out: it is encrypted on the invoice, and this log is not.
    details: { vendor: vendorName, total: say(currency, total), ...(action === 'pay' && { paidOn, ...(tds > 0 && { taxDeducted: say(currency, tds) }) }), ...(note && { note }) },
  })
  res.json({ ok: true })
}))

financeRouter.patch('/budget-cap', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  const allowed = seesPostBudget(actor.post) && (actor.post.isOwner || actor.post.tier === 'admin' || isProducer(actor.post))
  if (!allowed) throw new HttpError(403, 'Only the Project Owner, Executive Producer, or a Post Admin can update the Post budget cap.')
  const { cap } = budgetCapSchema.parse(req.body)
  const before = await loadProject(actor.projectId)
  if (before.postBudgetCap === cap) return res.json({ budgetCap: cap })

  const { error } = await adminClient
    .from('projects')
    .update({ post_budget_cap: cap })
    .eq('id', actor.projectId)
  if (error) throw error

  await audit(actor, {
    area: 'finance',
    action: 'changed',
    entity: 'budget cap',
    label: 'Post Production budget cap',
    details: {
      from: before.postBudgetCap !== null ? say(before.currency, before.postBudgetCap) : 'Not set',
      to: cap !== null ? say(before.currency, cap) : 'Not set',
    },
  })
  await invalidateBudgetAndReportCaches(actor.projectId)
  res.json({ budgetCap: cap })
}))

financeRouter.put('/limit', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  if (!isProducer(actor.post)) throw new HttpError(403, 'Only the Executive Producer sets the limit.')
  const { limit } = limitSchema.parse(req.body)
  const before = await loadProject(actor.projectId)
  if (before.limit === limit) return res.json({ ok: true })
  const { error } = await adminClient.from('projects').update({ post_po_limit: limit }).eq('id', actor.projectId)
  if (error) throw error
  await audit(actor, { area: 'finance', action: 'changed', entity: 'limit', label: 'the PO approval limit', details: { from: say(before.currency, before.limit), to: say(before.currency, limit) } })
  res.json({ ok: true })
}))

financeRouter.get('/export', asyncHandler(async (req, res) => {
  const actor = actorOf(req)
  if (!seesPostBudget(actor.post) && actor.post.tier !== 'auditor') throw new HttpError(403, NOT_ALLOWED)
  const list = z.enum(['orders', 'invoices']).parse(req.query.list)
  const [orders, invoices, vendors, units] = await withExportGuard(actor.userId, () => Promise.all([
    loadOrders(actor.projectId, actor.post), loadInvoices(actor.projectId, actor.post), loadVendors(actor.projectId), loadAllUnits(actor.projectId),
  ]))
  const names = new Map(vendors.map(vendor => [vendor.id, vendor.name] as const))
  const labels = new Map(units.map(unit => [unit.id, unit.label] as const))
  const parents = new Map(orders.map(order => [order.id, order] as const))
  const money = (value: unknown) => (value === null ? '' : Number(value).toFixed(2))
  const lines = list === 'orders'
    ? [
      ['PO', 'Work', 'Vendor', 'Episode or reel', 'Status', 'Quote', 'Amount before tax', 'Billed before tax', 'Requested by', 'Approved by', 'Approved at (UTC)'],
      ...orders.map(order => [
        order.po_number ? poNumber(order.po_number) : '', order.title, names.get(order.vendor_id) ?? 'Former vendor', labels.get(order.unit_id ?? '') ?? '', order.status, order.version ? String(order.version) : '',
        money(order.amount), money(sumMoney(live(invoices).filter(invoice => invoice.order_id === order.id).map(invoice => invoice.amount))), order.requested_by_name, order.approved_by_name, order.approved_at,
      ]),
    ]
    : [
      ['Invoice', 'PO', 'Work', 'Vendor', 'Invoice date', 'Due', 'Amount before tax', 'Tax', 'Total', 'Status', 'Submitted by', 'Verified by', 'Approved by', 'Approved at (UTC)', 'Paid on', 'Tax deducted', 'Payment reference', 'Note'],
      ...invoices.map(invoice => {
        const parent = parents.get(invoice.order_id)
        return [
          invoice.number, parent?.po_number ? poNumber(parent.po_number) : '', parent?.title, names.get(invoice.vendor_id) ?? 'Former vendor', invoice.invoice_date, invoice.due_date, money(invoice.amount), money(invoice.gst),
          money(sumMoney([invoice.amount, invoice.gst])), invoice.status, invoice.submitted_by_name, invoice.verified_by_name, invoice.approved_by_name, invoice.approved_at, invoice.paid_on, money(invoice.tds), invoice.payment_reference, invoice.note,
        ]
      }),
    ]
  await audit(actor, { area: 'finance', action: 'exported', entity: 'export', label: list === 'orders' ? 'the vendor orders' : 'the invoices', details: { lines: lines.length - 1 } })
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="post-${list}.csv"`)
  res.send(toCsv(lines))
}))
