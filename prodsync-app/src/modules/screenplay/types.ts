export type RevisionColor = 'white' | 'blue' | 'pink' | 'yellow' | 'green' | 'goldenrod'
export type ScriptFileFormat = 'pdf' | 'fdx' | 'fountain' | 'docx'
export type SceneIntExt = 'INT' | 'EXT' | 'INT/EXT' | 'EST' | 'UNKNOWN'
export type SceneStatus =
  | 'drafted'
  | 'breakdown_ready'
  | 'scheduled'
  | 'in_progress'
  | 'wrapped'
  | 'reshoot'
  | 'omitted'

export type DirectorShotType =
  | 'Wide'
  | 'Medium'
  | 'Close-Up'
  | 'Tracking'
  | 'Handheld'
  | 'Drone'
  | 'Insert'
  | 'Note'

export type ScreenplayTabId = 'timeline' | 'scenes' | 'scripts' | 'notes' | 'budget'

export type AiBudgetDepartment =
  | 'Locations'
  | 'Wardrobe'
  | 'Transport'
  | 'Cast & Extras'
  | 'Props & Art'
  | 'Equipment & Grip'
  | 'VFX & Stunts'

export type AiBudgetProposalStatus = 'pending_review' | 'approved' | 'rejected'

export interface BudgetRateCardItem {
  id: string
  projectId: string
  department: AiBudgetDepartment
  itemKey: string
  label: string
  unitLabel: string
  currency: 'INR' | 'USD' | 'EUR'
  unitPrice: number
  updatedBy: string | null
  updatedAt: string
}

export interface AiBudgetProposalSceneRef {
  id: string
  sceneNumber: string
  slugline: string
}

export interface AiBudgetProposalRecord {
  id: string
  projectId: string
  scriptId: string | null
  sceneIds: string[]
  sceneQuantities: Record<string, number>
  scenes: AiBudgetProposalSceneRef[]
  department: AiBudgetDepartment
  itemName: string
  quantity: number
  unitLabel: string
  unitPrice: number
  estimatedTotal: number
  currency: 'INR' | 'USD' | 'EUR'
  aiReasoning: string | null
  sourceHash: string | null
  status: AiBudgetProposalStatus
  approvedBudgetItemId: string | null
  reviewedBy: string | null
  reviewedAt: string | null
  createdAt: string
}

export interface AiBudgetJobProgress {
  jobId: string
  projectId: string
  status: 'running' | 'completed' | 'failed'
  mode: 'delta' | 'single_scene'
  processedScenes: number
  totalScenes: number
  newProposalsCount: number
  skippedUnchangedCount: number
  error: string | null
  startedAt: string
  finishedAt: string | null
}

export interface AiBudgetQuotaStatus {
  fullRunsUsed: number
  fullRunsLimit: number
  fullRunsRemaining: number
  cooldownRemainingSeconds: number
  singleRetriesUsed: number
  singleRetriesLimit: number
  singleRetriesRemaining: number
  activeJobId: string | null
}

export interface AiBudgetSummaryResponse {
  proposals: AiBudgetProposalRecord[]
  budgetSummary: {
    budgetCap: number
    currency: 'INR' | 'USD' | 'EUR'
    currentLiveBudget: number
    pendingAdditionsTotal: number
    projectedTotal: number
    overBudgetBy: number
    deltaScenesPendingCount: number
    totalActiveScenesCount: number
  }
  quota: AiBudgetQuotaStatus
  permissions?: ScreenplayPermissions
}

export interface ScriptRevisionRecord {
  id: string
  projectId: string
  uploadedBy: string
  uploadedByName: string | null
  title: string
  draftLabel: string
  revisionColor: RevisionColor
  fileFormat: ScriptFileFormat
  fileSizeBytes: number
  totalPages: number | null
  totalScenes: number
  isActive: boolean
  isLocked: boolean
  createdAt: string
}

export interface SceneLinkedCounts {
  wardrobe: number
  locations: number
  transport: number
  budget: number
  actors: number
  art: number
  camera: number
  notes: number
}

export type SceneRevisionState = 'unchanged' | 'new' | 'revised' | 'omitted'

export interface ScriptSceneRecord {
  id: string
  projectId: string
  scriptId: string | null
  sceneNumber: string
  sortOrder: number
  slugline: string
  intExt: SceneIntExt
  locationName: string | null
  timeOfDay: string | null
  actLabel: string | null
  shootDay: string | null
  characters: string[]
  pageEighths: number
  synopsis: string | null
  status: SceneStatus
  revisionState?: SceneRevisionState
  lastRevisedDraft?: string | null
  revisedAfterWrap?: boolean
  wrappedAt: string | null
  updatedBy: string | null
  updatedAt: string
  linkedCounts: SceneLinkedCounts
}

export interface SceneLinkedItems {
  wardrobe: Array<{ id: string; label: string; subtitle: string | null; status: string | null }>
  locations: Array<{ id: string; label: string; subtitle: string | null; status: string | null }>
  transport: Array<{ id: string; label: string; subtitle: string | null; status: string | null }>
  budget: Array<{ id: string; label: string; subtitle: string | null; amount: number }>
  actors: Array<{ id: string; label: string; subtitle: string | null }>
  art: Array<{ id: string; label: string; subtitle: string | null; status: string | null }>
  camera: Array<{ id: string; label: string; subtitle: string | null; status: string | null }>
}

export interface ScriptSceneDetailRecord extends ScriptSceneRecord {
  body: string
  linkedItems: SceneLinkedItems
}

export interface DirectorNoteRecord {
  id: string
  projectId: string
  sceneId: string
  shotNumber: string | null
  shotType: DirectorShotType | null
  lensNotes: string | null
  note: string
  isCompleted: boolean
  createdBy: string | null
  createdByName: string | null
  createdAt: string
}

export interface ScreenplayPermissions {
  canManageScripts: boolean
  canUpdateWorkingScene: boolean
  canManageDirectorNotes: boolean
  canTriggerAiBudget?: boolean
  canManageBudgetProposals?: boolean
}

export interface ScriptDeleteImpact {
  isActive: boolean
  remainingScriptsCount: number
  sceneCount: number
  manualSceneCount: number
  wrappedCount: number
  shotNotesCount: number
  /** Null for roles that do not see the budget. */
  pendingProposalsCount: number | null
  linkedDepartmentItemsCount: number
}

interface UploadPreviewLinks {
  shotCount: number
  linkedDeptCount: number
  linkedCounts: SceneLinkedCounts
}

export interface UploadPreviewIncomingScene {
  tempKey: string
  sceneNumber: string
  sortOrder: number
  slugline: string
  intExt: SceneIntExt
  locationName: string | null
  timeOfDay: string | null
  actLabel: string | null
  characters: string[]
  pageEighths: number
  synopsis: string | null
}

export interface UploadPreviewConflictScene {
  conflictKey: string
  reason: 'modified' | 'duplicate_in_upload'
  existing: (UploadPreviewLinks & {
    id: string
    sceneNumber: string
    slugline: string
    intExt: SceneIntExt
    locationName: string | null
    timeOfDay: string | null
    characters: string[]
    pageEighths: number
    synopsis: string | null
    status: SceneStatus
    isWrapped: boolean
  }) | null
  incoming: UploadPreviewIncomingScene & { diffHighlights: string[] }
  suggestedRenameNumber: string
}

export interface UploadPreviewMissingScene extends UploadPreviewLinks {
  id: string
  sceneNumber: string
  slugline: string
  status: SceneStatus
}

export interface UploadPreviewResponse {
  directCommitRecommended: boolean
  stagingId: string | null
  fileMeta: {
    title: string
    draftLabel: string
    revisionColor: RevisionColor
    fileFormat: ScriptFileFormat
    totalPages: number
    totalScenes: number
  }
  summary: {
    unchangedCount: number
    conflictsCount: number
    newCount: number
    missingCount: number
  }
  unchangedMatches: Array<{
    existingId: string
    sceneNumber: string
    previousSceneNumber: string
    slugline: string
    status: SceneStatus
  }>
  conflicts: UploadPreviewConflictScene[]
  newScenes: UploadPreviewIncomingScene[]
  missingScenes: UploadPreviewMissingScene[]
}

export interface UploadCommitPayload {
  stagingId: string
  importMode: 'merge' | 'replace'
  resolutions: {
    conflicts: Array<{
      conflictKey: string
      action: 'merge' | 'add_separate' | 'discard_incoming'
      editedSceneNumber?: string
      editedSlugline?: string
      editedLocationName?: string | null
      editedTimeOfDay?: string | null
    }>
    newScenes: Array<{
      tempKey: string
      action: 'add' | 'skip'
      editedSceneNumber?: string
      editedSlugline?: string
    }>
    missingScenes: Array<{
      sceneId: string
      action: 'mark_omitted' | 'keep_active'
    }>
  }
}

export interface ScreenplayScenesResponse {
  scenes: ScriptSceneRecord[]
  activeScript: ScriptRevisionRecord | null
  permissions: ScreenplayPermissions
}

export interface ScriptUploadSummary {
  updatedCount: number
  addedCount: number
  omittedCount: number
  totalScenes: number
  isReimport: boolean
}

export interface UploadScriptResponse {
  script: ScriptRevisionRecord
  summary: ScriptUploadSummary
}

export interface ReadScriptResponse {
  script: ScriptRevisionRecord
  scenes: Array<ScriptSceneRecord & { body: string }>
  watermark: {
    fullName: string
    email: string | null
    viewedAt: string
  }
}

export const REVISION_COLOR_META: Record<
  RevisionColor,
  { label: string; dotClass: string; badgeClass: string }
> = {
  white: {
    label: 'White Draft',
    dotClass: 'bg-zinc-200 ring-1 ring-zinc-400',
    badgeClass: 'bg-zinc-100 text-zinc-700 ring-zinc-300 dark:bg-zinc-800 dark:text-zinc-200 dark:ring-zinc-700',
  },
  blue: {
    label: 'Blue Draft',
    dotClass: 'bg-sky-500',
    badgeClass: 'bg-sky-50 text-sky-700 ring-sky-600/25 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-400/30',
  },
  pink: {
    label: 'Pink Draft',
    dotClass: 'bg-pink-500',
    badgeClass: 'bg-pink-50 text-pink-700 ring-pink-600/25 dark:bg-pink-500/15 dark:text-pink-300 dark:ring-pink-400/30',
  },
  yellow: {
    label: 'Yellow Draft',
    dotClass: 'bg-amber-400',
    badgeClass: 'bg-amber-50 text-amber-800 ring-amber-600/25 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30',
  },
  green: {
    label: 'Green Draft',
    dotClass: 'bg-emerald-500',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-emerald-600/25 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30',
  },
  goldenrod: {
    label: 'Goldenrod Draft',
    dotClass: 'bg-orange-400',
    badgeClass: 'bg-orange-50 text-orange-800 ring-orange-600/25 dark:bg-orange-500/15 dark:text-orange-300 dark:ring-orange-400/30',
  },
}

export const SCENE_STATUS_META: Record<
  SceneStatus,
  {
    label: string
    badgeVariant: 'active' | 'completed' | 'info' | 'warning' | 'idle' | 'pending'
    dotClass: string
  }
> = {
  drafted: { label: 'Drafted', badgeVariant: 'idle', dotClass: 'bg-zinc-400' },
  breakdown_ready: { label: 'Breakdown Ready', badgeVariant: 'info', dotClass: 'bg-sky-500' },
  scheduled: { label: 'Scheduled', badgeVariant: 'pending', dotClass: 'bg-amber-500' },
  in_progress: { label: 'On Set Now', badgeVariant: 'active', dotClass: 'bg-emerald-500' },
  wrapped: { label: 'Wrapped', badgeVariant: 'completed', dotClass: 'bg-zinc-500' },
  reshoot: { label: 'Reshoot', badgeVariant: 'warning', dotClass: 'bg-orange-500' },
  omitted: { label: 'Omitted', badgeVariant: 'idle', dotClass: 'bg-zinc-300 dark:bg-zinc-600' },
}

export function formatPageEighths(pageEighths: number): string {
  const safe = Math.max(1, Math.round(pageEighths || 1))
  const whole = Math.floor(safe / 8)
  const remainder = safe % 8
  if (whole === 0) return `${remainder}/8 pgs`
  if (remainder === 0) return `${whole} ${whole === 1 ? 'pg' : 'pgs'}`
  return `${whole} ${remainder}/8 pgs`
}

export function countLabel(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

/** Mirrors the API: "SC 04b" and "4B" are the same scene number. */
export function normalizeSceneNumberKey(value: string): string {
  return value.trim().toUpperCase().replace(/^(?:SCENE|SC)[\s.#-]*/, '').replace(/^0+(?=\d)/, '')
}

export function formatSceneShortCode(sceneNumber: string): string {
  const cleaned = sceneNumber.trim().replace(/^SC\s*/i, '')
  return cleaned ? `SC ${cleaned.padStart(2, '0')}` : 'SC'
}

export function formatSceneOptionLabel(
  scene: Pick<ScriptSceneRecord, 'sceneNumber' | 'slugline' | 'intExt' | 'locationName' | 'timeOfDay'>,
): string {
  const code = formatSceneShortCode(scene.sceneNumber)
  const loc = scene.locationName?.trim()
  const tod = scene.timeOfDay?.trim()
  if (loc) {
    const prefix = scene.intExt && scene.intExt !== 'UNKNOWN' ? `${scene.intExt}. ` : ''
    return [code, `${prefix}${loc}`, tod].filter(Boolean).join(' · ')
  }
  const cleanSlug = scene.slugline
    .replace(/\s+-\s+(DAY|NIGHT|DAWN|DUSK|CONTINUOUS|MORNING|EVENING|LATER|SAME)$/i, ' · $1')
    .trim()
  return `${code} · ${cleanSlug}`
}
