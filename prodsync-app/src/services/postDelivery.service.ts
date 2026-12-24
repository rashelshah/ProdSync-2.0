import { apiFetch, readApiJson } from '@/lib/api'
import { downloadResponse } from '@/services/reports.service'
import { base, send } from '@/services/post.service'
import type { ProductionFormat } from '@/utils/postFormats'

export type MilestoneKey = 'picture_lock' | 'finishing' | 'final_delivery'
export type MilestoneStatus = 'not_ready' | 'ready' | 'declined' | 'signed'
export interface SignOff { decision: 'approved' | 'declined'; /** Nothing it covered has changed since. */ current: boolean; note: string; by: string; role: string; at: string }
export interface Milestone {
  milestone: MilestoneKey
  title: string
  status: MilestoneStatus
  /** Stands for the exact versions this covers. Sent back when signing. */
  state: string
  blockers: string[]
  targetDate: string | null
  decision: SignOff | null
  network: SignOff | null
}
export interface Tally { done: number; total: number }
export interface UnitProgress {
  id: string
  label: string
  milestones: Milestone[]
  pipeline: Tally
  deliverables: Tally
  clearances: Tally
  screeners: Array<{ code: string; version: number; link: string; approved: boolean; at: string }>
}
export type SignsAs = 'production' | 'network' | null

export type DeliverableStatus = 'waiting' | 'uploaded' | 'in_qc' | 'changes' | 'passed'
export type Severity = 'critical' | 'major' | 'minor'
export type QcIssueCategory = 'Video' | 'Audio' | 'Subtitles' | 'Sync' | 'S&P' | 'Other'
export type DeliverableAction = 'submit' | 'pass' | 'reject' | 'reopen'
export interface DeliverableFields { unitId: string; kind: string; name: string; spec: string; dueDate: string | null; vendorId: string | null }
export interface Deliverable extends Omit<DeliverableFields, 'vendorId'> {
  id: string
  unitLabel: string | null
  kindTitle: string
  status: DeliverableStatus
  version: number
  sourcePipelineItemId?: string | null
  openIssues: Record<Severity, number>
  /** Left out for people who are not shown who does the work. */
  vendorId?: string | null
  vendorName?: string | null
  canUpload: boolean
  canSubmit: boolean
  canJudge: boolean
  ownWork: boolean
  canReopen: boolean
  canManage: boolean
}
export interface QcIssue {
  id: string
  version: number
  timecode: string
  severity: Severity
  category?: QcIssueCategory | null
  note: string
  loggedBy: string
  createdAt: string
  closed: { by: string; at: string; version: number; note: string } | null
}
export interface CrossDeliverableQcIssue extends QcIssue {
  deliverableId: string
  deliverableName: string
  deliverableStatus: DeliverableStatus
  deliverableVersion: number
  unitId: string
  unitLabel: string | null
  canJudge: boolean
}

export interface DeliverableEvent {
  id: string
  kind: 'version' | 'submitted' | 'passed' | 'rejected' | 'reopened'
  version: number
  body: string
  link: string | null
  checksum: string | null
  createdAt: string
  author: { name: string; role: string }
}
interface Named { id: string; name: string }
export interface UnitOption { id: string; label: string }
export interface KindOption { key: string; title: string }
export interface DeliverableList { deliverables: Deliverable[]; units: UnitOption[]; kinds?: KindOption[]; vendors?: Named[] }

export type ClearanceStatus = 'needed' | 'submitted' | 'cleared' | 'rejected'
export type ClearanceAction = 'submit' | 'approve' | 'reject' | 'reopen'
export interface ClearanceFields { unitId: string | null; kind: string; title: string; licensor: string; usage: string; expiresOn: string | null; vendorId: string | null }
export interface Clearance extends Omit<ClearanceFields, 'vendorId'> {
  id: string
  unitLabel: string | null
  kindTitle: string
  expired: boolean
  status: ClearanceStatus
  version: number
  fileCount: number
  decision: { by: string | null; at: string; note: string } | null
  vendorId?: string | null
  vendorName?: string | null
  canManage: boolean
  canAddFiles: boolean
  canSubmit: boolean
  canJudge: boolean
  ownWork: boolean
  canReopen: boolean
}
export interface LicenceFile { id: string; name: string; size: number; url: string | null; uploadedBy: string; createdAt: string; canRemove: boolean }
export interface ClearanceList { clearances: Clearance[]; units: UnitOption[]; kinds: KindOption[]; vendors: Named[] }

export interface CueFields { startsAt: string; endsAt: string; title: string; composer: string; publisher: string; usage: string; clearanceId: string | null }
export interface Cue extends CueFields {
  id: string
  duration: string
  usageTitle: string
  clearanceTitle?: string | null
  clearanceStatus?: 'cleared' | 'with_sp' | 'expired' | 'not_cleared'
  /** Null when no clearance is linked. */
  cleared: boolean | null
}
export interface CueSheet { canEdit: boolean; cues: Cue[]; clearances: Array<{ id: string; title: string }> }

const items = (projectId: string) => `${base(projectId)}/deliverables`
const legal = (projectId: string) => `${base(projectId)}/legal`

export const postDeliveryService = {
  progress: (projectId: string) => send<{ productionFormat?: ProductionFormat; signsAs: SignsAs; unplaced: number; units: UnitProgress[] }>(`${items(projectId)}/progress`),
  sign: (projectId: string, unitId: string, seen: Pick<Milestone, 'milestone' | 'state'>, decision: SignOff['decision'], note: string) =>
    send(`${items(projectId)}/sign-offs`, 'POST', { unitId, milestone: seen.milestone, state: seen.state, decision, note }),

  list: (projectId: string) => send<DeliverableList>(items(projectId)),
  issues: (projectId: string) => send<{ issues: CrossDeliverableQcIssue[] }>(`${items(projectId)}/issues`),
  detail: (projectId: string, id: string) => send<{ deliverable: Deliverable; events: DeliverableEvent[]; issues: QcIssue[] }>(`${items(projectId)}/${id}`),
  add: (projectId: string, list: { unitIds: string[]; items: Array<{ kind: string; name: string; spec: string }>; dueDate: string | null; vendorId: string | null }) =>
    send<{ ids: string[] }>(items(projectId), 'POST', list),
  seedPreset: (projectId: string, unitId: string) =>
    send<{ addedCount: number; skippedCount: number; productionFormat: ProductionFormat; ids: string[] }>(`${items(projectId)}/seed-preset`, 'POST', { unitId }),
  update: (projectId: string, id: string, changes: Partial<DeliverableFields>) => send(`${items(projectId)}/${id}`, 'PATCH', changes),
  remove: (projectId: string, id: string) => send(`${items(projectId)}/${id}`, 'DELETE'),
  addVersion: (projectId: string, id: string, version: { link: string; checksum: string; note: string }) => send(`${items(projectId)}/${id}/versions`, 'POST', version),
  decide: (projectId: string, seen: Pick<Deliverable, 'id' | 'version'>, action: DeliverableAction, note: string) =>
    send(`${items(projectId)}/${seen.id}/decision`, 'POST', { action, version: seen.version, note }),
  logIssue: (projectId: string, seen: Pick<Deliverable, 'id' | 'version'>, issue: { timecode: string; severity: Severity; category?: QcIssueCategory | null; note: string }) =>
    send(`${items(projectId)}/${seen.id}/issues`, 'POST', { ...issue, version: seen.version }),
  closeIssue: (projectId: string, id: string, issueId: string, note: string) => send(`${items(projectId)}/${id}/issues/${issueId}/close`, 'POST', { note }),
}

export const postLegalService = {
  list: (projectId: string) => send<ClearanceList>(`${legal(projectId)}/clearances`),
  detail: (projectId: string, id: string) => send<{ clearance: Clearance; opensFiles: boolean; files: LicenceFile[] }>(`${legal(projectId)}/clearances/${id}`),
  add: (projectId: string, clearance: ClearanceFields) => send<{ id: string }>(`${legal(projectId)}/clearances`, 'POST', clearance),
  update: (projectId: string, id: string, changes: Partial<ClearanceFields>) => send(`${legal(projectId)}/clearances/${id}`, 'PATCH', changes),
  remove: (projectId: string, id: string) => send(`${legal(projectId)}/clearances/${id}`, 'DELETE'),
  decide: (projectId: string, seen: Pick<Clearance, 'id' | 'version'>, action: ClearanceAction, note: string) =>
    send(`${legal(projectId)}/clearances/${seen.id}/decision`, 'POST', { action, version: seen.version, note }),
  async addFile(projectId: string, id: string, file: File) {
    const body = new FormData()
    body.append('file', file)
    return readApiJson(await apiFetch(`${legal(projectId)}/clearances/${id}/files`, { method: 'POST', body }))
  },
  removeFile: (projectId: string, id: string, fileId: string) => send(`${legal(projectId)}/clearances/${id}/files/${fileId}`, 'DELETE'),

  cues: (projectId: string, unitId: string) => send<CueSheet>(`${legal(projectId)}/cues?unitId=${unitId}`),
  addCue: (projectId: string, unitId: string, cue: CueFields) => send(`${legal(projectId)}/cues`, 'POST', { ...cue, unitId }),
  updateCue: (projectId: string, id: string, changes: Partial<CueFields>) => send(`${legal(projectId)}/cues/${id}`, 'PATCH', changes),
  removeCue: (projectId: string, id: string) => send(`${legal(projectId)}/cues/${id}`, 'DELETE'),
  exportCues: async (projectId: string, unit: UnitOption) =>
    downloadResponse(await apiFetch(`${legal(projectId)}/cues/export?unitId=${unit.id}`), `cue-sheet-${unit.label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}.csv`),
}
