import { createHash } from 'node:crypto'
import { canPost, hidesPeople, type PostAccess, type PostDepartment } from './postRoles'

// Post Production deliverables, QC, sign-off and clearances. The tables store the kind; its department follows from it here.

type Kinds = Record<string, { title: string; department: PostDepartment | null }>

export const DELIVERABLE_KINDS: Kinds = {
  picture_master: { title: 'Picture master', department: 'di' },
  textless: { title: 'Textless elements', department: 'di' },
  audio_mix: { title: 'Audio mix', department: 'sound' },
  music_effects: { title: 'M&E track', department: 'sound' },
  music_stems: { title: 'Music stems', department: 'music' },
  subtitles: { title: 'Subtitles & captions', department: 'editorial' },
  trailer: { title: 'Trailer or promo', department: 'editorial' },
  vfx_elements: { title: 'VFX elements', department: 'vfx' },
  other: { title: 'Artwork, metadata & other', department: 'editorial' },
}

/** Music and VFX heads look after their own clearances. The rest belong to the Post admins. */
export const CLEARANCE_KINDS: Kinds = {
  music: { title: 'Music', department: 'music' },
  stock_footage: { title: 'Stock footage', department: 'vfx' },
  brand_logo: { title: 'Brand or logo', department: 'vfx' },
  font: { title: 'Font', department: 'vfx' },
  artwork: { title: 'Artwork or photo', department: 'vfx' },
  release: { title: 'Talent or location release', department: null },
  compliance: { title: 'S&P compliance', department: null },
}

export const CUE_USAGES: Record<string, string> = {
  background_instrumental: 'Background instrumental',
  background_vocal: 'Background vocal',
  visual_instrumental: 'Visual instrumental',
  visual_vocal: 'Visual vocal',
  theme: 'Theme or title music',
}

export const known = (kinds: object, key: unknown): key is string => typeof key === 'string' && Object.prototype.hasOwnProperty.call(kinds, key)

export type DeliverableStatus = 'waiting' | 'uploaded' | 'in_qc' | 'changes' | 'passed'
export type ClearanceStatus = 'needed' | 'submitted' | 'cleared' | 'rejected'

/** With QC, or passed: nothing about it changes until a Post admin reopens it. */
export const DELIVERABLE_OPEN: readonly DeliverableStatus[] = ['waiting', 'uploaded', 'changes']
export const CLEARANCE_OPEN: readonly ClearanceStatus[] = ['needed', 'rejected']

const inDepartment = (post: PostAccess, department: PostDepartment | null | undefined) =>
  post.tier === 'admin' || ((post.tier === 'dept_head' || post.tier === 'crew') && Boolean(department) && post.department === department)

interface DeliverableAccess {
  kind: string
  status: DeliverableStatus
  vendor_id: string | null
  uploaded_by: string | null
  submitted_by: string | null
}

export function deliverableRights(post: PostAccess, userId: string, item: DeliverableAccess) {
  const mine = inDepartment(post, DELIVERABLE_KINDS[item.kind]?.department)
  const uploads = post.tier === 'vendor'
    ? Boolean(post.vendorId) && item.vendor_id === post.vendorId
    : mine && (canPost(post, 'deliverables', 'write') || canPost(post, 'deliverables', 'submit'))
  const judges = canPost(post, 'deliverables', 'approve')
  // Nobody passes a version they uploaded or submitted themselves.
  const ownWork = item.uploaded_by === userId || item.submitted_by === userId
  return {
    canUpload: uploads && DELIVERABLE_OPEN.includes(item.status),
    canSubmit: mine && canPost(post, 'deliverables', 'submit') && item.status === 'uploaded',
    canJudge: judges && item.status === 'in_qc' && !ownWork,
    ownWork: judges && item.status === 'in_qc' && ownWork,
    canReopen: canPost(post, 'deliverables', 'manage') && !DELIVERABLE_OPEN.includes(item.status),
    canManage: canPost(post, 'deliverables', 'manage'),
  }
}

export function managesClearance(post: PostAccess, kind: string) {
  return canPost(post, 'legal', 'write') && inDepartment(post, CLEARANCE_KINDS[kind]?.department)
}

/** An OTT executive follows clearances but does not grant them: that is the production's own legal decision. */
export function approvesClearances(post: PostAccess) {
  // Of the QC team, S&P alone: the others check picture and sound, not rights.
  return canPost(post, 'legal', 'approve') && !hidesPeople(post) && (post.tier !== 'qc' || post.role === 'sp_coordinator')
}

/** Licences can state fees, so only the people who handle them open the documents. */
export function opensLicences(post: PostAccess, kind: string) {
  if (post.tier === 'qc') return approvesClearances(post)
  return !hidesPeople(post) && (post.tier !== 'dept_head' || managesClearance(post, kind))
}

export const isExpired = (clearance: { expires_on: string | null }, today = new Date().toISOString().slice(0, 10)) =>
  Boolean(clearance.expires_on && clearance.expires_on < today)

// ─── Executive sign-off ──────────────────────────────────────────────────────

export const MILESTONES = { picture_lock: 'Picture Lock', finishing: 'Finishing', final_delivery: 'Final Delivery' } as const
export type Milestone = keyof typeof MILESTONES
const ORDER = Object.keys(MILESTONES) as Milestone[]

interface Item { id: string; status: string; version: number }
interface CueCheckItem { id: string; clearance_id: string | null }
export interface SignOffRow {
  milestone: Milestone
  decision: 'approved' | 'declined'
  network: boolean
  state: string
  note: string
  author_name: string
  author_role: string
  created_at: string
}

const fingerprint = (items: Item[]) =>
  createHash('sha256').update(items.map(item => `${item.id}:${item.version}:${item.status}`).sort().join('|')).digest('hex').slice(0, 32)

const count = (number: number, one: string, many: string) => (number === 1 ? `1 ${one}` : `${number} ${many}`)

/**
 * Where one episode or reel stands on its three milestones. A sign-off counts only for the exact versions it was given for,
 * and only while the milestone before it still stands. signOffs must be newest first.
 */
export function readMilestones(unit: {
  tasks: Array<Item & { kind: string }>
  deliverables: Item[]
  clearances: Array<Item & { expires_on: string | null }>
  cues?: CueCheckItem[]
  signOffs: SignOffRow[]
  milestoneTitles?: Record<Milestone, string>
}) {
  const titles = unit.milestoneTitles ?? MILESTONES
  const edits = unit.tasks.filter(task => task.kind === 'offline_edit')
  const openEdits = edits.filter(task => task.status !== 'approved').length
  const openTasks = unit.tasks.filter(task => task.status !== 'approved').length
  const openDeliverables = unit.deliverables.filter(item => item.status !== 'passed').length
  const openClearances = unit.clearances.filter(item => item.status !== 'cleared' || isExpired(item)).length
  const clearanceById = new Map(unit.clearances.map(item => [item.id, item] as const))
  const unreadyCues = (unit.cues ?? []).filter(cue => {
    if (!cue.clearance_id) return true
    const linked = clearanceById.get(cue.clearance_id)
    return !linked || linked.status !== 'cleared' || isExpired(linked)
  }).length

  const items: Record<Milestone, Item[]> = {
    picture_lock: edits,
    finishing: unit.tasks,
    final_delivery: [...unit.tasks, ...unit.deliverables, ...unit.clearances],
  }
  const blockers: Record<Milestone, Array<string | false>> = {
    picture_lock: [
      edits.length === 0 && 'No offline edit in the pipeline yet',
      openEdits > 0 && `${count(openEdits, 'offline edit is', 'offline edits are')} not approved`,
    ],
    finishing: [openTasks > 0 && `${count(openTasks, 'pipeline item is', 'pipeline items are')} not approved`],
    final_delivery: [
      unit.deliverables.length === 0 && 'Nothing on the delivery checklist yet',
      openDeliverables > 0 && `${count(openDeliverables, 'deliverable has', 'deliverables have')} not passed QC`,
      openClearances > 0 && `${count(openClearances, 'clearance is', 'clearances are')} not cleared`,
      unreadyCues > 0 && `${count(unreadyCues, 'music cue has an expired or missing licence', 'music cues have expired or missing licences')}`,
    ],
  }

  let previous: { title: string; signed: boolean } | null = null
  return ORDER.map(milestone => {
    const title = titles[milestone]
    const state = fingerprint(items[milestone])
    const open = [previous && !previous.signed && `${previous.title} is not signed off`, ...blockers[milestone]].filter((text): text is string => Boolean(text))
    const last = unit.signOffs.find(row => row.milestone === milestone && !row.network) ?? null
    const network = unit.signOffs.find(row => row.milestone === milestone && row.network) ?? null
    const signed: boolean = last?.decision === 'approved' && last.state === state && (previous?.signed ?? true)
    const show = (row: SignOffRow | null) => row && {
      decision: row.decision, current: row.state === state, note: row.note, by: row.author_name, role: row.author_role, at: row.created_at,
    }
    previous = { title, signed }
    return {
      milestone,
      title,
      state,
      blockers: open,
      status: signed ? 'signed' as const : open.length > 0 ? 'not_ready' as const : last?.decision === 'declined' && last.state === state ? 'declined' as const : 'ready' as const,
      decision: show(last),
      network: show(network),
    }
  })
}
