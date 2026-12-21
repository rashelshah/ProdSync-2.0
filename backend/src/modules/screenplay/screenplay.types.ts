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
}

export interface ScreenplayScenesResponse {
  scenes: ScriptSceneRecord[]
  activeScript: ScriptRevisionRecord | null
  permissions: ScreenplayPermissions
}
