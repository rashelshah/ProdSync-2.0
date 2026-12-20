import { Router } from 'express'
import multer from 'multer'
import { z } from 'zod'
import { authMiddleware } from '../../middleware/auth.middleware'
import { authRateLimiter, uploadRateLimiter } from '../../middleware/rateLimit.middleware'
import { asyncHandler } from '../../utils/asyncHandler'
import { HttpError } from '../../utils/httpError'
import {
  deleteUserAccount,
  exportUserProfileData,
  getUserProfile,
  removeProfileAvatar,
  updateUserProfile,
  uploadProfileAvatar,
} from './profile.service'

export const profileRouter = Router()

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1,
  },
})

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required.').max(120).optional(),
  displayHandle: z.string().trim().max(40).optional(),
  phone: z.string().trim().max(32).optional(),
  city: z.string().trim().max(80).optional(),
  timezone: z.string().trim().max(80).optional(),
  primaryDepartment: z.string().trim().max(80).optional(),
  roleTitle: z.string().trim().max(80).optional(),
  bio: z.string().trim().max(400).optional(),
  emergencyContactName: z.string().trim().max(120).optional(),
  emergencyContactPhone: z.string().trim().max(32).optional(),
  preferences: z
    .object({
      theme: z.enum(['light', 'dark', 'system']).optional(),
      currency: z.enum(['INR', 'USD']).optional(),
      time_format: z.enum(['12h', '24h']).optional(),
      reduced_motion: z.boolean().optional(),
      notifications: z
        .object({
          join_requests: z.boolean().optional(),
          continuity_uploads: z.boolean().optional(),
          budget_alerts: z.boolean().optional(),
          security_alerts: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
})

const deleteAccountSchema = z.object({
  confirmation: z.string().trim(),
})

profileRouter.get(
  '/',
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }
    const payload = await getUserProfile(req.authUser)
    res.json(payload)
  }),
)

profileRouter.patch(
  '/',
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }
    const parsed = updateProfileSchema.parse(req.body)
    const payload = await updateUserProfile(req.authUser, parsed)
    res.json(payload)
  }),
)

profileRouter.post(
  '/avatar',
  uploadRateLimiter,
  authMiddleware,
  avatarUpload.any(),
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }
    const files = Array.isArray(req.files) ? req.files : req.file ? [req.file] : []
    const payload = await uploadProfileAvatar(req.authUser, files[0])
    res.json(payload)
  }),
)

profileRouter.delete(
  '/avatar',
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }
    const payload = await removeProfileAvatar(req.authUser)
    res.json(payload)
  }),
)

profileRouter.get(
  '/export',
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }
    const exported = await exportUserProfileData(req.authUser)
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('Content-Disposition', 'attachment; filename="prodsync-profile-export.json"')
    res.send(JSON.stringify(exported, null, 2))
  }),
)

profileRouter.delete(
  '/account',
  authRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }
    const bearer = req.headers.authorization?.startsWith('Bearer ')
      ? req.headers.authorization.slice('Bearer '.length).trim()
      : ''
    const { confirmation } = deleteAccountSchema.parse(req.body)
    await deleteUserAccount(req.authUser, bearer, confirmation)
    res.json({ ok: true })
  }),
)
