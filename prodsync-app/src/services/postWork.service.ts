import { base, send } from '@/services/post.service'

// Mirrors backend/src/modules/post/post.media.routes.ts and post.pipeline.routes.ts.

export interface DriveCustody {
  number: number
  kind: 'handover' | 'received' | 'missing' | 'retired'
  holder: string
  confirmed: boolean
  isYou: boolean
  location: string
  condition: 'good' | 'damaged'
  since: string
}

export interface PostDrive {
  id: string
  label: string
  serial: string
  capacityTb: number | null
  custody: DriveCustody | null
  /** Null for vendors, who are not told what a drive carries. */
  rolls: { total: number; notOnSan: number; safeToReuse: boolean } | null
}

export interface PostStorage { id: string; name: string; capacityTb: number; usedTb: number; readAt: string; readBy: string }

export interface PostMedia {
  drives: PostDrive[]
  storages: PostStorage[]
  recipients: { members: Array<{ id: string; name: string; title: string }>; vendors: Array<{ id: string; name: string }> } | null
  summary: { rolls: number; attention: number; notOnSan: number; notOnLto: number; noProxy: number } | null
  can: { write: boolean; manage: boolean }
}

export type ProxyStatus = 'not_started' | 'in_progress' | 'done' | 'failed'
export type ChecksumAlgorithm = 'xxh64' | 'xxh128' | 'md5' | 'sha1' | 'sha256'
interface CopyState { state: 'none' | 'verified' | 'mismatch'; where: string | null; at: string | null }

export interface PostRoll {
  id: string
  roll: string
  shootDate: string
  camera: string
  scenes: string
  sceneId?: string | null
  sceneIds?: string[]
  clipCount: number | null
  sizeGb: number | null
  notes: string
  driveId: string | null
  proxyStatus: ProxyStatus
  loggedBy: string
  setChecksum: { algorithm: ChecksumAlgorithm; checksum: string } | null
  san: CopyState
  lto: CopyState
}

export interface AwaitingIngestScene {
  id: string
  sceneNumber: string
  slugline: string
  intExt: string
  locationName: string | null
  timeOfDay: string | null
  pageEighths: number
  wrappedAt: string | null
}

export interface RollCheck { target: 'set' | 'san' | 'lto'; where: string; algorithm: ChecksumAlgorithm; checksum: string; matched: boolean | null; loggedBy: string; createdAt: string }
export type RollState = 'attention' | 'not_on_san' | 'not_on_lto' | 'no_proxy'
export type RollInput = Pick<PostRoll, 'roll' | 'shootDate' | 'camera' | 'scenes' | 'clipCount' | 'sizeGb' | 'notes' | 'driveId'> & {
  sceneId?: string | null
  sceneIds?: string[]
}
export interface DriveMoveInput {
  after: number
  kind: DriveCustody['kind']
  to?: { type: 'member' | 'vendor'; id: string } | { type: 'other'; name: string }
  location?: string
  condition?: 'good' | 'damaged'
  note?: string
}

export type PostStage = 'editorial' | 'vfx' | 'di' | 'sound'
export type TaskStatus = 'not_started' | 'in_progress' | 'in_review' | 'changes_requested' | 'approved' | 'on_hold' | 'omitted'

export interface PostTask {
  id: string
  code: string
  kind: string
  kindTitle: string
  stage: PostStage
  title: string
  brief: string
  status: TaskStatus
  version: number
  dueDate: string | null
  unitId: string | null
  unitLabel: string | null
  sceneNumber: string | null
  sceneId?: string | null
  sceneIds?: string[]
  scene?: { slugline: string; omitted: boolean; status?: string } | null
  sceneGone?: boolean
  flaggedForReshootAt?: string | null
  ingestWarning?: boolean
  ingestWarningReason?: string | null
  canFlagReshoot?: boolean
  canPromoteToDelivery?: boolean
  assigneeId?: string | null
  assigneeName?: string | null
  vendorId?: string | null
  vendorName?: string | null
  canManage: boolean
  canWork: boolean
  nextStatuses: TaskStatus[]
}

export interface PipelinePage {
  tasks: PostTask[]
  total: number
  counts: Record<PostStage, { total: number; approved: number; inReview: number }>
  units: Array<{ id: string; label: string }>
  /** The kinds of work this person may add. */
  kinds: Array<{ key: string; title: string; stage: PostStage }>
}

export interface PipelineOptions {
  units: Array<{ id: string; label: string }>
  scenes: Array<{ id: string; number: string; slugline: string }>
  vendors: Array<{ id: string; name: string }>
  people: Array<{ id: string; name: string; title: string }>
}

export interface TaskEvent {
  id: string
  kind: 'note' | 'version' | 'status'
  internal: boolean
  body: string
  version: number | null
  link: string | null
  checksum: string | null
  from: TaskStatus | null
  to: TaskStatus | null
  author: { name: string; role: string }
  createdAt: string
}

export interface SceneContinuityContext {
  sceneId: string
  sceneNumber: string
  slugline: string
  intExt: string
  locationName: string | null
  timeOfDay: string | null
  status: string
  locationsCount: number
  wardrobeCount: number
}

export type TaskFields = Pick<PostTask, 'title' | 'brief' | 'unitId' | 'dueDate'> & { sceneId: string | null; sceneIds?: string[]; assigneeId: string | null; vendorId: string | null }
export interface PipelineFilters { stage: string; status: string; unitId: string; mine: string; search: string }

const query = (values: Record<string, string | number>) => {
  const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value !== '' && value !== 0).map(([key, value]) => [key, String(value)]))
  return params.size > 0 ? `?${params}` : ''
}

const media = (projectId: string) => `${base(projectId)}/media`
const pipeline = (projectId: string) => `${base(projectId)}/pipeline`

export const postMediaService = {
  overview: (projectId: string) => send<PostMedia>(media(projectId)),
  awaitingIngest: async (projectId: string) =>
    (await send<{ scenes: AwaitingIngestScene[] }>(`${media(projectId)}/awaiting-ingest`)).scenes,
  drive: (projectId: string, id: string) =>
    send<{ label: string; moves: Array<DriveCustody & { from: string | null; note: string; loggedBy: string }>; rolls: PostRoll[] }>(`${media(projectId)}/drives/${id}`),
  addDrive: (projectId: string, drive: { label: string; serial: string; capacityTb: number | null; location: string }) => send(`${media(projectId)}/drives`, 'POST', drive),
  updateDrive: (projectId: string, id: string, drive: Partial<{ label: string; serial: string; capacityTb: number | null }>) => send(`${media(projectId)}/drives/${id}`, 'PATCH', drive),
  moveDrive: (projectId: string, id: string, move: DriveMoveInput) => send(`${media(projectId)}/drives/${id}/moves`, 'POST', move),

  rolls: (projectId: string, filters: { state: string; search: string }, offset: number, signal?: AbortSignal) => send<{ rolls: PostRoll[]; total: number }>(`${media(projectId)}/rolls${query({ ...filters, offset })}`, 'GET', undefined, signal),
  addRoll: (projectId: string, roll: RollInput & { check?: { algorithm: ChecksumAlgorithm; checksum: string } }) => send(`${media(projectId)}/rolls`, 'POST', roll),
  updateRoll: (projectId: string, id: string, changes: Partial<RollInput & { proxyStatus: ProxyStatus }>) => send(`${media(projectId)}/rolls/${id}`, 'PATCH', changes),
  removeRoll: (projectId: string, id: string) => send(`${media(projectId)}/rolls/${id}`, 'DELETE'),
  checks: async (projectId: string, id: string) => (await send<{ checks: RollCheck[] }>(`${media(projectId)}/rolls/${id}/checks`)).checks,
  addCheck: (projectId: string, id: string, check: { target: RollCheck['target']; algorithm: ChecksumAlgorithm; checksum: string; storageId?: string; tape?: string }) =>
    send<{ matched: boolean | null }>(`${media(projectId)}/rolls/${id}/checks`, 'POST', check),

  addStorage: (projectId: string, storage: { name: string; capacityTb: number; usedTb: number }) => send(`${media(projectId)}/storages`, 'POST', storage),
  updateStorage: (projectId: string, id: string, storage: Partial<{ name: string; capacityTb: number; usedTb: number }>) => send(`${media(projectId)}/storages/${id}`, 'PATCH', storage),
  removeStorage: (projectId: string, id: string) => send(`${media(projectId)}/storages/${id}`, 'DELETE'),
}

export const postPipelineService = {
  list: (projectId: string, filters: PipelineFilters, offset: number, signal?: AbortSignal) => send<PipelinePage>(`${pipeline(projectId)}${query({ ...filters, offset })}`, 'GET', undefined, signal),
  options: (projectId: string) => send<PipelineOptions>(`${pipeline(projectId)}/options`),
  detail: (projectId: string, id: string) =>
    send<{ task: PostTask; sceneContext?: SceneContinuityContext | null; canComment: boolean; canShare: boolean; events: TaskEvent[] }>(`${pipeline(projectId)}/${id}`),
  add: (projectId: string, work: TaskFields & { kind: string; codes: string[] }) => send<{ ids: string[] }>(pipeline(projectId), 'POST', work),
  update: (projectId: string, id: string, changes: Partial<TaskFields & { code: string }>) => send(`${pipeline(projectId)}/${id}`, 'PATCH', changes),
  /** Sends what was on screen too, so a decision never lands on a version the person has not seen. */
  setStatus: (projectId: string, seen: Pick<PostTask, 'id' | 'status' | 'version'>, status: TaskStatus, note: string) =>
    send(`${pipeline(projectId)}/${seen.id}/status`, 'POST', { status, from: seen.status, version: seen.version, note }),
  submitVersion: (projectId: string, id: string, version: { link: string; checksum: string; note: string }) => send<{ version: number }>(`${pipeline(projectId)}/${id}/versions`, 'POST', version),
  addNote: (projectId: string, id: string, body: string, shared: boolean) => send(`${pipeline(projectId)}/${id}/notes`, 'POST', { body, shared }),
  flagReshoot: (projectId: string, id: string, note = '') =>
    send<{ ok: boolean; scenesFlagged: string; flaggedAt: string }>(`${pipeline(projectId)}/${id}/flag-reshoot`, 'POST', { note }),
  promoteToDelivery: (projectId: string, id: string, payload?: { deliverableId?: string; unitId?: string; name?: string; kind?: string; spec?: string }) =>
    send<{ deliverableId: string; name: string; status: string }>(`${pipeline(projectId)}/${id}/promote-to-delivery`, 'POST', payload ?? {}),
}
