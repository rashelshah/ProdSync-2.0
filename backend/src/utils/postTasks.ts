import { canPost, type PostAccess, type PostDepartment } from './postRoles'

// Post Production pipeline. post_tasks stores the kind; its stage and department follow from it here.

export type PostStage = 'editorial' | 'vfx' | 'di' | 'sound'
export const POST_STAGES: Record<PostStage, string> = { editorial: 'Editorial', vfx: 'VFX', di: 'DI', sound: 'Sound & Music' }

export const TASK_KINDS: Record<string, { title: string; stage: PostStage; department: PostDepartment }> = {
  offline_edit: { title: 'Offline edit', stage: 'editorial', department: 'editorial' },
  online_edit: { title: 'Online edit', stage: 'editorial', department: 'editorial' },
  vfx_shot: { title: 'VFX shot', stage: 'vfx', department: 'vfx' },
  grade: { title: 'Colour grade', stage: 'di', department: 'di' },
  finishing: { title: 'Finishing & mastering', stage: 'di', department: 'di' },
  dialogue_edit: { title: 'Dialogue edit', stage: 'sound', department: 'sound' },
  adr: { title: 'ADR', stage: 'sound', department: 'sound' },
  foley: { title: 'Foley', stage: 'sound', department: 'sound' },
  sound_design: { title: 'Sound design', stage: 'sound', department: 'sound' },
  music: { title: 'Music', stage: 'sound', department: 'music' },
  final_mix: { title: 'Final mix', stage: 'sound', department: 'sound' },
}

export const TASK_STATUSES = ['not_started', 'in_progress', 'in_review', 'changes_requested', 'approved', 'on_hold', 'omitted'] as const
export type TaskStatus = (typeof TASK_STATUSES)[number]

/** Only whoever runs the department can take work out of these again. */
const CLOSED: readonly TaskStatus[] = ['approved', 'on_hold', 'omitted']

export function getTaskKind(key?: string | null) {
  return key && Object.prototype.hasOwnProperty.call(TASK_KINDS, key) ? TASK_KINDS[key] : null
}

/** Post admins run every department's work, heads only their own. */
export function managesTask(post: PostAccess, kind: string) {
  return canPost(post, 'pipeline', 'manage') && (post.tier !== 'dept_head' || post.department === getTaskKind(kind)?.department)
}

/** A vendor works on the shots assigned to that vendor; crew on their department's, or on what is assigned to them. */
export function worksOnTask(post: PostAccess, userId: string, task: { kind: string; vendor_id: string | null; assignee_id: string | null }) {
  if (managesTask(post, task.kind)) return true
  if (!canPost(post, 'pipeline', 'write')) return false
  if (post.tier === 'vendor') return Boolean(post.vendorId) && task.vendor_id === post.vendorId
  return task.assignee_id === userId || (post.tier === 'crew' && post.department === getTaskKind(task.kind)?.department)
}

/** The statuses this person may move a task to. */
export function nextStatuses(post: PostAccess, userId: string, task: { kind: string; status: TaskStatus; vendor_id: string | null; assignee_id: string | null }): TaskStatus[] {
  if (!worksOnTask(post, userId, task)) return []
  const open: readonly TaskStatus[] = managesTask(post, task.kind) ? TASK_STATUSES : CLOSED.includes(task.status) ? [] : ['in_progress', 'in_review']
  return open.filter(status => status !== task.status)
}
