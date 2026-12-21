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
  revisionState: SceneRevisionState
  lastRevisedDraft: string | null
  revisedAfterWrap: boolean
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

export type AiBudgetDepartment =
  | 'Locations'
  | 'Wardrobe'
  | 'Transport'
  | 'Cast & Extras'
  | 'Props & Art'
  | 'Equipment & Grip'
  | 'VFX & Stunts'

export type AiBudgetProposalStatus = 'pending_review' | 'approved' | 'rejected'

export type ProjectCurrencyCode = 'INR' | 'USD' | 'EUR'

export interface BudgetRateCardItem {
  id: string
  projectId: string
  department: AiBudgetDepartment
  itemKey: string
  label: string
  unitLabel: string
  currency: ProjectCurrencyCode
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
  /** How much each scene needs, when known. */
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
}

export interface ScreenplayPermissions {
  canManageScripts: boolean
  canUpdateWorkingScene: boolean
  canManageDirectorNotes: boolean
  canTriggerAiBudget: boolean
  canManageBudgetProposals: boolean
}

export interface ScreenplayScenesResponse {
  scenes: ScriptSceneRecord[]
  activeScript: ScriptRevisionRecord | null
  permissions: ScreenplayPermissions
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
