import { Router, type NextFunction, type Request, type Response } from 'express'
import multer from 'multer'
import { authMiddleware } from '../../middleware/auth.middleware'
import { projectAccessMiddleware } from '../../middleware/projectAccess.middleware'
import { createRateLimiter } from '../../middleware/rateLimit.middleware'
import { asyncHandler } from '../../utils/asyncHandler'
import {
  canManageDirectorNotes,
  canManageScripts,
  canUpdateWorkingScene,
} from '../../utils/departmentRoleAccess'
import { HttpError } from '../../utils/httpError'
import { requireBudgetAccess, requireModule, roleSeesBudget } from '../../utils/projectRoles'
import { gateUpload } from '../../utils/uploadGate'
import { detectRequestedScriptFormat, MAX_SCRIPT_FILE_BYTES } from './screenplay.parser'
import {
  advanceTimelineSchema,
  aiBudgetJobParamSchema,
  aiBudgetProposalParamSchema,
  createDirectorNoteSchema,
  createManualProposalSchema,
  createSceneSchema,
  deleteScriptQuerySchema,
  dismissSceneRevisionSchema,
  lockScriptSchema,
  noteIdParamSchema,
  proposalIdsActionSchema,
  rateCardUpsertSchema,
  sceneIdParamSchema,
  scriptOutlineQuerySchema,
  screenplayProjectParamSchema,
  scriptIdParamSchema,
  stagingIdParamSchema,
  updateDirectorNoteSchema,
  updateProposalSchema,
  updateSceneSchema,
  updateSceneStatusSchema,
  uploadCommitSchema,
  uploadScriptSchema,
} from './screenplay.schemas'
import {
  approveBudgetProposals,
  countPendingBudgetProposals,
  createManualBudgetProposal,
  ensureProjectRateCard,
  getAiBudgetJobStatus,
  listAiBudgetProposals,
  releaseOmittedScenes,
  rejectBudgetProposals,
  retrySingleSceneAiBudget,
  startAiBudgetRun,
  updateAiBudgetProposal,
  upsertProjectRateCard,
} from './screenplayAiBudget.service'
import {
  advanceWorkingScene,
  createManualScene,
  createSceneDirectorNote,
  deleteSceneDirectorNote,
  getProjectScenes,
  getSceneDetail,
  getScriptDownloadUrl,
  getScriptOutline,
  listProjectScripts,
  listSceneDirectorNotes,
  readScriptForViewer,
  setScriptLockState,
  updateSceneDirectorNote,
  updateSceneMetadata,
  updateWorkingSceneStatus,
} from './screenplay.service'
import {
  cancelStagedScriptUpload,
  commitStagedScriptUpload,
  deleteScriptRevisionSmart,
  dismissSceneRevisionFlags,
  getScriptDeleteImpact,
  previewProjectScriptUpload,
  uploadProjectScript,
} from './screenplayLifecycle.service'

export const screenplayRouter = Router({ mergeParams: true })

const scriptUploadRateLimiter = createRateLimiter({
  keyPrefix: 'script-upload',
  windowMs: 60_000,
  max: 10,
  message: 'Too many script uploads. Please wait a minute before uploading another draft.',
  keyFn: (req) => `${req.authUser?.id ?? req.ip ?? 'anon'}:${req.params?.projectId ?? 'none'}`,
})

const screenplayUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_SCRIPT_FILE_BYTES,
    files: 1,
  },
  fileFilter: (_req, file, callback) => {
    try {
      detectRequestedScriptFormat(file.originalname)
      callback(null, true)
    } catch (error) {
      callback(error instanceof Error ? error : new HttpError(400, 'Unsupported file format.'))
    }
  },
})

function requireCanManageScripts(req: Request, _res: Response, next: NextFunction) {
  if (!canManageScripts(req)) {
    return next(
      new HttpError(
        403,
        'Only the Project Owner, Executive Producer, Director, or Writer can upload, lock, or delete scripts.',
      ),
    )
  }
  return next()
}

function requireCanUpdateWorkingScene(req: Request, _res: Response, next: NextFunction) {
  if (!canUpdateWorkingScene(req)) {
    return next(
      new HttpError(
        403,
        'Only the Project Owner, Executive Producer, Director, or 1st AD can update working scene status.',
      ),
    )
  }
  return next()
}

function requireCanManageDirectorNotes(req: Request, _res: Response, next: NextFunction) {
  if (!canManageDirectorNotes(req)) {
    return next(
      new HttpError(
        403,
        'Only the Project Owner, Executive Producer, Director, 1st AD, or DOP can manage shot lists and notes.',
      ),
    )
  }
  return next()
}

function seesBudget(req: Request) {
  return roleSeesBudget(req.projectAccess?.projectRole)
}

function getPermissions(req: Request) {
  return {
    canManageScripts: canManageScripts(req),
    canUpdateWorkingScene: canUpdateWorkingScene(req),
    canManageDirectorNotes: canManageDirectorNotes(req),
    canTriggerAiBudget: seesBudget(req),
    canManageBudgetProposals: seesBudget(req),
  }
}

screenplayRouter.use(authMiddleware)

screenplayRouter.post(
  '/upload',
  scriptUploadRateLimiter,
  ...gateUpload('screenplay', screenplayUpload.single('file'), requireCanManageScripts),
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')
    if (!req.file) throw new HttpError(400, 'Please select a screenplay file to upload.')

    const input = uploadScriptSchema.parse(req.body)
    const result = await uploadProjectScript({
      projectId,
      userId,
      file: req.file,
      input,
    })

    res.status(201).json(result)
  }),
)

screenplayRouter.post(
  '/upload/preview',
  scriptUploadRateLimiter,
  ...gateUpload('screenplay', screenplayUpload.single('file'), requireCanManageScripts),
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')
    if (!req.file) throw new HttpError(400, 'Please select a screenplay file to preview.')

    const input = uploadScriptSchema.parse(req.body)
    const preview = await previewProjectScriptUpload({
      projectId,
      userId,
      seesBudget: seesBudget(req),
      file: req.file,
      input,
    })

    res.json(preview)
  }),
)

screenplayRouter.post(
  '/upload/commit',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageScripts,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const payload = uploadCommitSchema.parse(req.body)
    const result = await commitStagedScriptUpload({
      projectId,
      userId,
      ...payload,
    })

    res.status(201).json(result)
  }),
)

screenplayRouter.delete(
  '/upload/staging/:stagingId',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageScripts,
  asyncHandler(async (req, res) => {
    const { projectId, stagingId } = stagingIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    await cancelStagedScriptUpload({ projectId, userId, stagingId })
    res.json({ ok: true })
  }),
)

screenplayRouter.get(
  '/scripts',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const scripts = await listProjectScripts(projectId)
    res.json({ scripts, permissions: getPermissions(req) })
  }),
)

screenplayRouter.get(
  '/scripts/:scriptId/delete-impact',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageScripts,
  asyncHandler(async (req, res) => {
    const { projectId, scriptId } = scriptIdParamSchema.parse(req.params)
    const impact = await getScriptDeleteImpact({ projectId, scriptId, seesBudget: seesBudget(req) })
    res.json({ impact })
  }),
)

screenplayRouter.patch(
  '/scripts/:scriptId/lock',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageScripts,
  asyncHandler(async (req, res) => {
    const { projectId, scriptId } = scriptIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const { isLocked } = lockScriptSchema.parse(req.body)
    const script = await setScriptLockState({ projectId, scriptId, isLocked, userId })
    res.json({ script })
  }),
)

screenplayRouter.delete(
  '/scripts/:scriptId',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageScripts,
  asyncHandler(async (req, res) => {
    const { projectId, scriptId } = scriptIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const { mode } = deleteScriptQuerySchema.parse(req.query)
    const result = await deleteScriptRevisionSmart({ projectId, scriptId, userId, mode })
    res.json({ ok: true, ...result })
  }),
)

screenplayRouter.patch(
  '/scenes/:sceneId/revision',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    if (!canManageScripts(req) && !canUpdateWorkingScene(req)) {
      throw new HttpError(403, 'You do not have permission to update scene revision badges.')
    }
    const { projectId, sceneId } = sceneIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    dismissSceneRevisionSchema.parse(req.body ?? {})
    const result = await dismissSceneRevisionFlags({ projectId, sceneId, userId })
    res.json(result)
  }),
)

screenplayRouter.get(
  '/scripts/:scriptId/read',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    const { projectId, scriptId } = scriptIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const result = await readScriptForViewer({
      projectId,
      scriptId,
      userId,
      fullName: req.authUser?.fullName ?? req.authUser?.email ?? 'ProdSync Member',
      email: req.authUser?.email ?? null,
    })
    res.json(result)
  }),
)

screenplayRouter.get(
  '/scripts/:scriptId/download',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    const { projectId, scriptId } = scriptIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const result = await getScriptDownloadUrl({ projectId, scriptId, userId })
    res.json(result)
  }),
)

screenplayRouter.get(
  '/scenes',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const payload = await getProjectScenes(projectId, getPermissions(req))
    res.json(payload)
  }),
)

// The script in brief, small enough for the assistant to read. Opens nothing the scene list and scene reader do not.
screenplayRouter.get(
  '/outline',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const filters = scriptOutlineQuerySchema.parse(req.query)
    res.json(await getScriptOutline(projectId, getPermissions(req), filters))
  }),
)

screenplayRouter.get(
  '/scenes/:sceneId/read',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    const { projectId, sceneId } = sceneIdParamSchema.parse(req.params)
    const scene = await getSceneDetail(projectId, sceneId, req.projectAccess?.projectRole)
    res.json({ scene })
  }),
)

screenplayRouter.post(
  '/scenes',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageScripts,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const input = createSceneSchema.parse(req.body)
    const scene = await createManualScene({ projectId, userId, input })
    res.status(201).json({ scene })
  }),
)

screenplayRouter.patch(
  '/scenes/:sceneId',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageScripts,
  asyncHandler(async (req, res) => {
    const { projectId, sceneId } = sceneIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const input = updateSceneSchema.parse(req.body)
    const scene = await updateSceneMetadata({ projectId, sceneId, userId, input })
    res.json({ scene })
  }),
)

screenplayRouter.patch(
  '/scenes/:sceneId/status',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanUpdateWorkingScene,
  asyncHandler(async (req, res) => {
    const { projectId, sceneId } = sceneIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const input = updateSceneStatusSchema.parse(req.body)
    const result = await updateWorkingSceneStatus({ projectId, sceneId, userId, input })
    if (input.status === 'omitted') await releaseOmittedScenes(projectId)
    res.json(result)
  }),
)

screenplayRouter.post(
  '/timeline/advance',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanUpdateWorkingScene,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const { nextSceneId } = advanceTimelineSchema.parse(req.body ?? {})
    const result = await advanceWorkingScene({ projectId, userId, nextSceneId })
    res.json(result)
  }),
)

screenplayRouter.get(
  '/scenes/:sceneId/notes',
  projectAccessMiddleware,
  requireModule('screenplay'),
  asyncHandler(async (req, res) => {
    const { projectId, sceneId } = sceneIdParamSchema.parse(req.params)
    const notes = await listSceneDirectorNotes(projectId, sceneId)
    res.json({ notes, permissions: getPermissions(req) })
  }),
)

screenplayRouter.post(
  '/scenes/:sceneId/notes',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageDirectorNotes,
  asyncHandler(async (req, res) => {
    const { projectId, sceneId } = sceneIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const input = createDirectorNoteSchema.parse(req.body)
    const note = await createSceneDirectorNote({ projectId, sceneId, userId, input })
    res.status(201).json({ note })
  }),
)

screenplayRouter.patch(
  '/scenes/:sceneId/notes/:noteId',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageDirectorNotes,
  asyncHandler(async (req, res) => {
    const { projectId, sceneId, noteId } = noteIdParamSchema.parse(req.params)
    const input = updateDirectorNoteSchema.parse(req.body)
    const note = await updateSceneDirectorNote({ projectId, sceneId, noteId, input })
    res.json({ note })
  }),
)

screenplayRouter.delete(
  '/scenes/:sceneId/notes/:noteId',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireCanManageDirectorNotes,
  asyncHandler(async (req, res) => {
    const { projectId, sceneId, noteId } = noteIdParamSchema.parse(req.params)
    await deleteSceneDirectorNote({ projectId, sceneId, noteId })
    res.json({ ok: true })
  }),
)

// AI budget and rate card. Like the rest of the budget, only the Executive Producer and Line Producer get any of it.
screenplayRouter.post(
  '/ai-budget/run',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const result = await startAiBudgetRun({ projectId, userId })
    res.status(result.alreadyUpToDate ? 200 : 202).json(result)
  }),
)

screenplayRouter.post(
  '/ai-budget/scene/:sceneId/retry',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId, sceneId } = sceneIdParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const result = await retrySingleSceneAiBudget({ projectId, sceneId, userId })
    res.status(202).json(result)
  }),
)

screenplayRouter.get(
  '/ai-budget/jobs/:jobId',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId, jobId } = aiBudgetJobParamSchema.parse(req.params)
    const job = await getAiBudgetJobStatus(projectId, jobId)
    res.json({ job })
  }),
)

screenplayRouter.get(
  '/ai-budget/proposals',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const summary = await listAiBudgetProposals(projectId)
    res.json({ ...summary, permissions: getPermissions(req) })
  }),
)

screenplayRouter.get(
  '/ai-budget/pending-count',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const pendingCount = await countPendingBudgetProposals(projectId)
    res.json({ pendingCount, canReview: true })
  }),
)

screenplayRouter.post(
  '/ai-budget/proposals',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const input = createManualProposalSchema.parse(req.body)
    const proposal = await createManualBudgetProposal({ projectId, userId, input })
    res.status(201).json({ proposal })
  }),
)

screenplayRouter.patch(
  '/ai-budget/proposals/:proposalId',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId, proposalId } = aiBudgetProposalParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const input = updateProposalSchema.parse(req.body)
    const proposal = await updateAiBudgetProposal({ projectId, proposalId, userId, input })
    res.json({ proposal })
  }),
)

screenplayRouter.post(
  '/ai-budget/proposals/approve',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const { proposalIds } = proposalIdsActionSchema.parse(req.body)
    const result = await approveBudgetProposals({ projectId, userId, proposalIds })
    res.json(result)
  }),
)

screenplayRouter.post(
  '/ai-budget/proposals/reject',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const { proposalIds } = proposalIdsActionSchema.parse(req.body)
    const result = await rejectBudgetProposals({ projectId, userId, proposalIds })
    res.json(result)
  }),
)

screenplayRouter.get(
  '/rate-card',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const items = await ensureProjectRateCard(projectId, req.authUser?.id ?? null)
    res.json({ items, permissions: getPermissions(req) })
  }),
)

screenplayRouter.put(
  '/rate-card',
  projectAccessMiddleware,
  requireModule('screenplay'),
  requireBudgetAccess,
  asyncHandler(async (req, res) => {
    const { projectId } = screenplayProjectParamSchema.parse(req.params)
    const userId = req.authUser?.id
    if (!userId) throw new HttpError(401, 'Authenticated user context is missing.')

    const { items } = rateCardUpsertSchema.parse(req.body)
    const updated = await upsertProjectRateCard({ projectId, userId, items })
    res.json({ items: updated })
  }),
)

screenplayRouter.use((error: unknown, _req: Request, _res: Response, next: NextFunction) => {
  const err = error && typeof error === 'object' ? (error as { name?: string; code?: string }) : null
  if (err?.name === 'MulterError' && err.code === 'LIMIT_FILE_SIZE') {
    return next(
      new HttpError(413, 'This file exceeds the 15 MB limit. Try exporting a compressed PDF or .fdx file.'),
    )
  }
  return next(error)
})
