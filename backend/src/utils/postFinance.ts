import { isExpired } from './postDelivery'
import { canPost, type PostAccess } from './postRoles'

// Vendor orders, invoices and daily claims: who may do what, and when. The database holds the sums and the order of steps.

export type OrderStatus = 'requested' | 'quoted' | 'pending' | 'approved' | 'cancelled'
export type InvoiceStatus = 'submitted' | 'verified' | 'approved' | 'paid' | 'rejected' | 'withdrawn'
export type ClaimStatus = 'submitted' | 'verified' | 'locked' | 'returned'

/** Bills that count against a PO. */
export const LIVE_INVOICES: readonly InvoiceStatus[] = ['submitted', 'verified', 'approved', 'paid']

export const CLAIM_KINDS: Record<string, string> = {
  food: 'Food & beverages',
  conveyance: 'Conveyance',
  runner: 'Runner trip',
  outdoor: 'Outdoor work',
  shift: 'Shift log',
}

/** What this person can send in: vendors their outdoor work, crew the rest. */
export function claimKindsFor(post: PostAccess) {
  if (!canPost(post, 'overheads', 'submit')) return []
  return Object.keys(CLAIM_KINDS).filter(kind => (kind === 'outdoor') === (post.tier === 'vendor'))
}

export const poNumber = (number: number) => `PO-${String(number).padStart(3, '0')}`

export const lapsed = (order: { valid_until: string | null }) => isExpired({ expires_on: order.valid_until })

/** Only the Executive Producer approves above the limit, and only they set it. */
export const isProducer = (post: PostAccess) => post.role === 'executive_producer'
const isAdmin = (post: PostAccess) => post.tier === 'admin'
const headsDepartment = (post: PostAccess, department: string | null) => post.tier === 'dept_head' && Boolean(department) && post.department === department

/** The Post budget is for the people who run the production's money, not for outside auditors or department heads. */
export const seesPostBudget = (post: PostAccess) => canPost(post, 'finance', 'read') && !post.external && ['admin', 'executive', 'auditor'].includes(post.tier)

export function orderRights(post: PostAccess, userId: string, limit: number, order: {
  status: OrderStatus; department: string | null; vendor_id: string; amount: number | null; valid_until: string | null; quoted_by: string | null; sent_by: string | null
}) {
  const { status } = order
  const manages = isAdmin(post) || headsDepartment(post, order.department)
  const isVendor = Boolean(post.vendorId) && post.vendorId === order.vendor_id
  const withinLimit = isAdmin(post) && order.amount !== null && Number(order.amount) <= limit
  const judges = status === 'pending' && (isProducer(post) || withinLimit)
  const ownWork = order.quoted_by === userId || order.sent_by === userId
  return {
    canEdit: manages && status === 'requested',
    canQuote: (isVendor || isAdmin(post)) && (status === 'requested' || status === 'quoted'),
    canSend: manages && status === 'quoted' && !lapsed(order),
    canApprove: judges && !ownWork && !lapsed(order),
    ownWork: judges && ownWork,
    canSendBack: (manages && status === 'quoted') || judges,
    canCancel: (manages && ['requested', 'quoted', 'pending'].includes(status)) || (status === 'approved' && (isAdmin(post) || isProducer(post))),
    canInvoice: (isVendor || isAdmin(post)) && status === 'approved',
  }
}

export function invoiceRights(post: PostAccess, userId: string, invoice: {
  status: InvoiceStatus; department: string | null; vendor_id: string; submitted_by: string | null; verified_by: string | null
}) {
  const { status } = invoice
  const own = invoice.submitted_by === userId
  const verifies = isAdmin(post) || headsDepartment(post, invoice.department)
  const approves = isAdmin(post) || isProducer(post)
  // Whoever sent or checked it leaves the approval to someone else.
  const involved = own || invoice.verified_by === userId
  return {
    canVerify: status === 'submitted' && verifies && !own,
    canApprove: status === 'verified' && approves && !involved,
    ownWork: (status === 'submitted' && verifies && own) || (status === 'verified' && approves && involved),
    canReject: (status === 'submitted' && (verifies || approves)) || ((status === 'verified' || status === 'approved') && approves),
    canWithdraw: status === 'submitted' && (own || (Boolean(post.vendorId) && post.vendorId === invoice.vendor_id)),
    canPay: status === 'approved' && isAdmin(post),
  }
}

export function claimRights(post: PostAccess, userId: string, claim: {
  status: ClaimStatus; department: string | null; vendor_id: string | null; submitted_by: string | null
}, hasHead: boolean) {
  const { status } = claim
  const own = claim.submitted_by === userId || (Boolean(post.vendorId) && post.vendorId === claim.vendor_id)
  const heads = headsDepartment(post, claim.department)
  // The vendor has to match too: someone who has since joined the crew cannot rewrite their old company's claim as their own.
  const canEdit = own && claim.vendor_id === post.vendorId && canPost(post, 'overheads', 'submit') && (status === 'submitted' || status === 'returned')
  return {
    canEdit,
    // One sent back to someone who has left would otherwise stay open for good.
    canRemove: canEdit || (isAdmin(post) && status === 'returned'),
    canVerify: status === 'submitted' && heads && !own,
    // Without a head to verify it, a department's claims would wait forever. A head who sent it in themselves does not count.
    canLock: isAdmin(post) && !own && (status === 'verified' || (status === 'submitted' && !hasHead)),
    canReturn: !own && ((status === 'submitted' && (heads || isAdmin(post))) || (status === 'verified' && isAdmin(post))),
    canUnlock: status === 'locked' && isAdmin(post),
  }
}
