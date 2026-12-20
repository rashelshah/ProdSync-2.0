import { Router } from 'express'
import { z } from 'zod'
import { authMiddleware } from '../../middleware/auth.middleware'
import { authRateLimiter } from '../../middleware/rateLimit.middleware'
import { asyncHandler } from '../../utils/asyncHandler'
import { HttpError } from '../../utils/httpError'
import {
  deleteUserPasskey,
  listUserPasskeys,
  renameUserPasskey,
  startPasskeyLogin,
  startPasskeyRegistration,
  verifyPasskeyLogin,
  verifyPasskeyRegistration,
} from './passkeys.service'

export const passkeysRouter = Router()

const passkeyIdParamSchema = z.object({
  id: z.string().uuid('Invalid passkey identifier.'),
})

const registerVerifySchema = z.object({
  challengeToken: z.string().min(1).max(128),
  response: z.record(z.string(), z.unknown()),
  deviceName: z.string().trim().max(80).optional(),
})

const loginVerifySchema = z.object({
  challengeToken: z.string().min(1).max(128),
  response: z.record(z.string(), z.unknown()),
})

const renameSchema = z.object({
  deviceName: z.string().trim().min(1, 'Device name is required.').max(80),
})

passkeysRouter.post(
  '/register/options',
  authRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authentication required to register a passkey.')
    }
    const result = await startPasskeyRegistration(req.authUser, req.headers.origin)
    res.json(result)
  }),
)

passkeysRouter.post(
  '/register/verify',
  authRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authentication required to register a passkey.')
    }
    const payload = registerVerifySchema.parse(req.body)
    const userAgent = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : ''
    const passkey = await verifyPasskeyRegistration(
      req.authUser,
      {
        challengeToken: payload.challengeToken,
        response: payload.response as unknown as Parameters<typeof verifyPasskeyRegistration>[1]['response'],
        deviceName: payload.deviceName,
      },
      userAgent,
      req.headers.origin,
    )
    res.status(201).json({ passkey })
  }),
)

passkeysRouter.post(
  '/login/options',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const result = await startPasskeyLogin(req.headers.origin)
    res.json(result)
  }),
)

passkeysRouter.post(
  '/login/verify',
  authRateLimiter,
  asyncHandler(async (req, res) => {
    const payload = loginVerifySchema.parse(req.body)
    const result = await verifyPasskeyLogin(
      {
        challengeToken: payload.challengeToken,
        response: payload.response as unknown as Parameters<typeof verifyPasskeyLogin>[0]['response'],
      },
      req.headers.origin,
    )
    res.json(result)
  }),
)

passkeysRouter.get(
  '/',
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authentication required.')
    }
    const result = await listUserPasskeys(req.authUser)
    res.json(result)
  }),
)

passkeysRouter.patch(
  '/:id',
  authRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authentication required.')
    }
    const { id } = passkeyIdParamSchema.parse(req.params)
    const { deviceName } = renameSchema.parse(req.body)
    const passkey = await renameUserPasskey(req.authUser, id, deviceName)
    res.json({ passkey })
  }),
)

passkeysRouter.delete(
  '/:id',
  authRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authentication required.')
    }
    const { id } = passkeyIdParamSchema.parse(req.params)
    await deleteUserPasskey(req.authUser, id)
    res.json({ ok: true })
  }),
)
