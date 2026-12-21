import { z } from 'zod'

const uuidSchema = z.string().uuid()

export const revisionColorValues = ['white', 'blue', 'pink', 'yellow', 'green', 'goldenrod'] as const
export const intExtValues = ['INT', 'EXT', 'INT/EXT', 'EST', 'UNKNOWN'] as const
export const sceneStatusValues = [
  'drafted',
  'breakdown_ready',
  'scheduled',
  'in_progress',
  'wrapped',
  'reshoot',
  'omitted',
] as const
export const shotTypeValues = [
  'Wide',
  'Medium',
  'Close-Up',
  'Tracking',
  'Handheld',
  'Drone',
  'Insert',
  'Note',
] as const

function optionalText(max: number) {
  return z.preprocess(
    value => (typeof value === 'string' ? value.trim() || undefined : value),
    z.string().max(max).optional(),
  )
}

function nullableText(max: number) {
  return z.preprocess(
    value => (typeof value === 'string' ? value.trim() || null : value ?? null),
    z.string().max(max).nullable(),
  )
}

export const screenplayProjectParamSchema = z.object({
  projectId: uuidSchema,
})

export const scriptIdParamSchema = z.object({
  projectId: uuidSchema,
  scriptId: uuidSchema,
})

export const sceneIdParamSchema = z.object({
  projectId: uuidSchema,
  sceneId: uuidSchema,
})

export const noteIdParamSchema = z.object({
  projectId: uuidSchema,
  sceneId: uuidSchema,
  noteId: uuidSchema,
})

export const uploadScriptSchema = z.object({
  projectId: uuidSchema.optional(),
  title: optionalText(160),
  draftLabel: z.string().trim().min(1, 'Draft label is required.').max(80),
  revisionColor: z.enum(revisionColorValues).default('white'),
  importMode: z.enum(['merge', 'replace']).default('merge'),
})

export const deleteScriptQuerySchema = z.object({
  mode: z.enum(['file_only', 'reset_scenes']).default('file_only'),
})

export const dismissSceneRevisionSchema = z.object({
  revisionState: z.enum(['unchanged']).default('unchanged'),
  revisedAfterWrap: z.boolean().default(false),
})

export const uploadCommitSchema = z.object({
  stagingId: uuidSchema,
  importMode: z.enum(['merge', 'replace']).default('merge'),
  resolutions: z.object({
    conflicts: z.array(
      z.object({
        conflictKey: z.string().min(1).max(160),
        action: z.enum(['merge', 'add_separate', 'discard_incoming']),
        editedSceneNumber: z.string().trim().min(1).max(24).optional(),
        editedSlugline: z.string().trim().min(2).max(240).optional(),
        editedLocationName: nullableText(160).optional(),
        editedTimeOfDay: nullableText(60).optional(),
      }),
    ).default([]),
    newScenes: z.array(
      z.object({
        tempKey: z.string().min(1).max(160),
        action: z.enum(['add', 'skip']),
        editedSceneNumber: z.string().trim().min(1).max(24).optional(),
        editedSlugline: z.string().trim().min(2).max(240).optional(),
      }),
    ).default([]),
    missingScenes: z.array(
      z.object({
        sceneId: uuidSchema,
        action: z.enum(['mark_omitted', 'keep_active']),
      }),
    ).default([]),
  }).default({ conflicts: [], newScenes: [], missingScenes: [] }),
})

export const stagingIdParamSchema = z.object({
  projectId: uuidSchema,
  stagingId: uuidSchema,
})

export const lockScriptSchema = z.object({
  isLocked: z.boolean(),
})

export const createSceneSchema = z.object({
  sceneNumber: z.string().trim().min(1, 'Scene number is required.').max(24),
  sortOrder: z.coerce.number().int().min(0).max(100_000).optional(),
  slugline: z.string().trim().min(2, 'Slugline is required.').max(240),
  intExt: z.enum(intExtValues).default('INT'),
  locationName: nullableText(160).optional(),
  timeOfDay: nullableText(60).optional(),
  actLabel: nullableText(60).optional(),
  shootDay: nullableText(60).optional(),
  characters: z.array(z.string().trim().min(1).max(80)).max(80).default([]),
  pageEighths: z.coerce.number().int().min(1).max(1000).default(8),
  synopsis: nullableText(280).optional(),
  body: z.string().max(200_000).default(''),
  status: z.enum(sceneStatusValues).default('drafted'),
})

export const updateSceneSchema = z.object({
  sceneNumber: z.string().trim().min(1).max(24).optional(),
  sortOrder: z.coerce.number().int().min(0).max(100_000).optional(),
  slugline: z.string().trim().min(2).max(240).optional(),
  intExt: z.enum(intExtValues).optional(),
  locationName: nullableText(160).optional(),
  timeOfDay: nullableText(60).optional(),
  actLabel: nullableText(60).optional(),
  shootDay: nullableText(60).optional(),
  characters: z.array(z.string().trim().min(1).max(80)).max(80).optional(),
  pageEighths: z.coerce.number().int().min(1).max(1000).optional(),
  synopsis: nullableText(280).optional(),
  body: z.string().max(200_000).optional(),
})

export const updateSceneStatusSchema = z.object({
  status: z.enum(sceneStatusValues),
  demoteCurrentTo: z.enum(['wrapped', 'scheduled']).default('scheduled'),
})

export const advanceTimelineSchema = z.object({
  nextSceneId: uuidSchema.optional().nullable(),
})

export const createDirectorNoteSchema = z.object({
  shotNumber: nullableText(24).optional(),
  shotType: z.enum(shotTypeValues).nullable().optional(),
  lensNotes: nullableText(160).optional(),
  note: z.string().trim().min(1, 'Note content is required.').max(4000),
  isCompleted: z.boolean().default(false),
})

export const updateDirectorNoteSchema = z.object({
  shotNumber: nullableText(24).optional(),
  shotType: z.enum(shotTypeValues).nullable().optional(),
  lensNotes: nullableText(160).optional(),
  note: z.string().trim().min(1).max(4000).optional(),
  isCompleted: z.boolean().optional(),
})

export const aiBudgetDepartmentValues = [
  'Locations',
  'Wardrobe',
  'Transport',
  'Cast & Extras',
  'Props & Art',
  'Equipment & Grip',
  'VFX & Stunts',
] as const

export const aiBudgetJobParamSchema = z.object({
  projectId: uuidSchema,
  jobId: z.string().trim().min(1).max(100),
})

export const aiBudgetProposalParamSchema = z.object({
  projectId: uuidSchema,
  proposalId: uuidSchema,
})

export const createManualProposalSchema = z.object({
  department: z.enum(aiBudgetDepartmentValues),
  itemName: z.string().trim().min(1, 'Item name is required.').max(180),
  quantity: z.coerce.number().min(0.01).max(1_000_000).default(1),
  unitLabel: z.string().trim().min(1, 'Unit is required.').max(40).default('per unit'),
  unitPrice: z.coerce.number().min(0).max(1_000_000_000),
  sceneIds: z.array(uuidSchema).max(100).default([]),
  aiReasoning: nullableText(320).optional(),
})

export const updateProposalSchema = z.object({
  department: z.enum(aiBudgetDepartmentValues).optional(),
  itemName: z.string().trim().min(1).max(180).optional(),
  quantity: z.coerce.number().min(0.01).max(1_000_000).optional(),
  unitLabel: z.string().trim().min(1).max(40).optional(),
  unitPrice: z.coerce.number().min(0).max(1_000_000_000).optional(),
  sceneIds: z.array(uuidSchema).max(100).optional(),
})

export const proposalIdsActionSchema = z.object({
  proposalIds: z.array(uuidSchema).min(1, 'Select at least one proposal.').max(200),
})

export const rateCardUpsertSchema = z.object({
  items: z.array(
    z.object({
      id: uuidSchema.optional(),
      department: z.enum(aiBudgetDepartmentValues),
      itemKey: z.string().trim().min(2).max(80).regex(/^[a-z0-9_]+$/),
      label: z.string().trim().min(1).max(140),
      unitLabel: z.string().trim().min(1).max(40),
      currency: z.enum(['INR', 'USD', 'EUR']).default('INR'),
      unitPrice: z.coerce.number().min(0).max(1_000_000_000),
    }),
  ).min(1).max(100),
})

export type UploadScriptInput = z.infer<typeof uploadScriptSchema>
export type UploadCommitInput = z.infer<typeof uploadCommitSchema>
export type CreateSceneInput = z.infer<typeof createSceneSchema>
export type UpdateSceneInput = z.infer<typeof updateSceneSchema>
export type UpdateSceneStatusInput = z.infer<typeof updateSceneStatusSchema>
export type CreateDirectorNoteInput = z.infer<typeof createDirectorNoteSchema>
export type UpdateDirectorNoteInput = z.infer<typeof updateDirectorNoteSchema>

export const scriptOutlineQuerySchema = z.object({
  projectId: uuidSchema.optional(),
  search: optionalText(120),
  status: z.enum(sceneStatusValues).optional(),
  shots: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
})
