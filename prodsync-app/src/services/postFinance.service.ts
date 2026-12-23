import { apiFetch, readApiJson } from '@/lib/api'
import { downloadResponse } from '@/services/reports.service'
import { base, send } from '@/services/post.service'
import type { KindOption, UnitOption } from '@/services/postDelivery.service'

export type OrderStatus = 'requested' | 'quoted' | 'pending' | 'approved' | 'cancelled'
export type OrderAction = 'send' | 'approve' | 'send_back' | 'cancel'
export interface OrderFields { unitId: string | null; title: string; brief: string; dueDate: string | null }
export interface Order extends OrderFields {
  id: string
  /** Not sent to vendors. */
  department?: string | null
  unitLabel: string | null
  status: OrderStatus
  /** Counts the quotes, so a decision names the one it was made on. */
  version: number
  /** Before tax, from the latest quote. */
  amount: number | null
  validUntil: string | null
  poNumber: string | null
  billed: number
  left: number
  note: string
  createdAt: string
  /** Sent back with a quote, so it answers the work as the vendor read it. */
  updatedAt: string
  approvedAt: string | null
  /** Left out for vendors. */
  vendorName?: string
  requestedBy?: string
  approvedBy?: string | null
  needsProducer?: boolean
  canEdit: boolean
  canQuote: boolean
  canSend: boolean
  canApprove: boolean
  canSendBack: boolean
  canCancel: boolean
  canInvoice: boolean
  ownWork: boolean
  waitsForYou: boolean
}
export interface Quote { id: string; version: number; amount: number; validUntil: string | null; note: string; file: { name: string; url: string | null } | null; author: string; createdAt: string }

export type InvoiceStatus = 'submitted' | 'verified' | 'approved' | 'paid' | 'rejected' | 'withdrawn'
export type InvoiceAction = 'verify' | 'approve' | 'reject' | 'withdraw' | 'pay'
export interface Invoice {
  id: string
  orderId: string
  orderTitle: string
  poNumber: string | null
  number: string
  invoiceDate: string
  dueDate: string | null
  amount: number
  gst: number
  total: number
  status: InvoiceStatus
  note: string
  paidOn: string | null
  tds: number
  paymentReference: string | null
  fileName: string
  createdAt: string
  vendorName?: string
  submittedBy?: string
  verifiedBy?: string | null
  approvedBy?: string | null
  canVerify: boolean
  canApprove: boolean
  canReject: boolean
  canWithdraw: boolean
  canPay: boolean
  ownWork: boolean
  waitsForYou: boolean
}
export interface FinanceSummary { budget: number | null; committed: number; toPay: number; paid: number; overheads: number; left: number | null }
export interface Finance {
  orders: Order[]
  invoices: Invoice[]
  canRequest: boolean
  canExport: boolean
  vendors: Array<{ id: string; name: string }>
  units: UnitOption[]
  limit: number | null
  canSetLimit: boolean
  canSetBudgetCap?: boolean
  summary: FinanceSummary | null
}

export type ClaimStatus = 'submitted' | 'verified' | 'locked' | 'returned'
export type ClaimAction = 'verify' | 'return' | 'lock' | 'unlock'
export interface ClaimFields { kind: string; claimedOn: string; description: string; amount: string; fromPlace: string; toPlace: string; startsAt: string; endsAt: string; noReceiptReason: string }
export interface Claim extends Omit<ClaimFields, 'amount' | 'startsAt' | 'endsAt'> {
  id: string
  kindTitle: string
  department: string | null
  startsAt: string | null
  endsAt: string | null
  hours: number | null
  amount: number
  hasReceipt: boolean
  status: ClaimStatus
  version: number
  submittedBy: string
  vendorName: string | null
  verifiedBy?: string | null
  lockedBy?: string | null
  lockedAt: string | null
  note: string
  canEdit: boolean
  canRemove: boolean
  canVerify: boolean
  canLock: boolean
  canReturn: boolean
  canUnlock: boolean
  waitsForYou: boolean
}
export interface ClaimTotal { kind: string; title: string; count: number; amount: number; locked: number; hours: number | null }
export interface ClaimList { /** Null for executives, who read the totals only. */ claims: Claim[] | null; summary: ClaimTotal[]; kinds: KindOption[]; canExport: boolean }

const finance = (projectId: string) => `${base(projectId)}/finance`
const overheads = (projectId: string) => `${base(projectId)}/overheads`

/** Sends a form together with its document. */
async function sendForm(path: string, fields: object, file: File | null) {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(key, value == null ? '' : String(value))
  if (file) body.append('file', file)
  return readApiJson(await apiFetch(path, { method: 'POST', body }))
}

export const postFinanceService = {
  all: (projectId: string) => send<Finance>(finance(projectId)),
  order: (projectId: string, id: string) => send<{ order: Order; quotes: Quote[]; invoices: Invoice[] }>(`${finance(projectId)}/orders/${id}`),
  request: (projectId: string, order: OrderFields & { vendorId: string }) => send<{ id: string }>(`${finance(projectId)}/orders`, 'POST', order),
  update: (projectId: string, id: string, changes: Partial<OrderFields>) => send(`${finance(projectId)}/orders/${id}`, 'PATCH', changes),
  quote: (projectId: string, seen: Pick<Order, 'id' | 'version' | 'updatedAt'>, quote: { amount: string; validUntil: string; note: string }, file: File | null) =>
    sendForm(`${finance(projectId)}/orders/${seen.id}/quotes`, { ...quote, version: seen.version, seen: seen.updatedAt }, file),
  decide: (projectId: string, seen: Pick<Order, 'id' | 'status' | 'version'>, action: OrderAction, note: string) =>
    send(`${finance(projectId)}/orders/${seen.id}/decision`, 'POST', { action, status: seen.status, version: seen.version, note }),
  bill: (projectId: string, orderId: string, invoice: { number: string; invoiceDate: string; dueDate: string; amount: string; gst: string }, file: File | null) =>
    sendForm(`${finance(projectId)}/orders/${orderId}/invoices`, { ...invoice, gst: invoice.gst || '0' }, file),
  invoice: async (projectId: string, id: string) => (await send<{ invoice: Invoice & { url: string | null } }>(`${finance(projectId)}/invoices/${id}`)).invoice,
  decideInvoice: (projectId: string, seen: Pick<Invoice, 'id' | 'status'>, action: InvoiceAction, details: { note?: string; paidOn?: string; tds?: string; reference?: string }) =>
    send(`${finance(projectId)}/invoices/${seen.id}/decision`, 'POST', { ...details, action, status: seen.status }),
  setLimit: (projectId: string, limit: string) => send(`${finance(projectId)}/limit`, 'PUT', { limit }),
  setBudgetCap: (projectId: string, cap: string | null) => send<{ budgetCap: number | null }>(`${finance(projectId)}/budget-cap`, 'PATCH', { cap }),
  export: async (projectId: string, list: 'orders' | 'invoices') => downloadResponse(await apiFetch(`${finance(projectId)}/export?list=${list}`), `post-${list}.csv`),
}

export const postClaimsService = {
  list: (projectId: string, view: string) => send<ClaimList>(`${overheads(projectId)}/claims?view=${view}`),
  detail: (projectId: string, id: string) => send<{ claim: Claim; receipt: { name: string; url: string | null } | null; sameReceipt: Array<{ claimedOn: string; submittedBy: string }> }>(`${overheads(projectId)}/claims/${id}`),
  add: (projectId: string, claim: ClaimFields, file: File | null) => sendForm(`${overheads(projectId)}/claims`, { ...claim, amount: claim.amount || '0' }, file),
  correct: (projectId: string, seen: Pick<Claim, 'id' | 'version'>, claim: ClaimFields, file: File | null) =>
    sendForm(`${overheads(projectId)}/claims/${seen.id}`, { ...claim, amount: claim.amount || '0', version: seen.version }, file),
  remove: (projectId: string, id: string) => send(`${overheads(projectId)}/claims/${id}`, 'DELETE'),
  decide: (projectId: string, seen: Pick<Claim, 'id' | 'status' | 'version'>, action: ClaimAction, note: string) =>
    send(`${overheads(projectId)}/claims/${seen.id}/decision`, 'POST', { action, status: seen.status, version: seen.version, note }),
  export: async (projectId: string, view: string) => downloadResponse(await apiFetch(`${overheads(projectId)}/export?view=${view}`), `post-claims-${view}.csv`),
}
