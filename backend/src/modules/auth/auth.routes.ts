import { Router } from 'express'
import { asyncHandler } from '../../utils/asyncHandler'
import { authMiddleware } from '../../middleware/auth.middleware'
import { authRateLimiter } from '../../middleware/rateLimit.middleware'
import { syncGoogleLogin, type AuthenticatedUserContext } from '../../services/auth.service'
import { HttpError } from '../../utils/httpError'

export const authRouter = Router()

function getBearerToken(headerValue?: string) {
  if (!headerValue?.startsWith('Bearer ')) {
    return null
  }

  return headerValue.slice('Bearer '.length).trim()
}

function serializeAuthUser(user: AuthenticatedUserContext) {
  return {
    id: user.id,
    authUserId: user.authUserId,
    email: user.email,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl,
    authProvider: user.authProvider,
    isGoogleLinked: user.isGoogleLinked,
    onboardingCompletedAt: user.onboardingCompletedAt,
  }
}

authRouter.get(
  '/me',
  authMiddleware,
  asyncHandler(async (req, res) => {
    res.json({
      user: serializeAuthUser(req.authUser!),
      sessionProvider: req.authUser?.sessionProvider ?? null,
    })
  }),
)

authRouter.post(
  '/google-login',
  authRateLimiter,
  authMiddleware,
  asyncHandler(async (req, res) => {
    if (!req.authUser) {
      throw new HttpError(401, 'Authenticated user context is missing.')
    }

    const accessToken = getBearerToken(req.headers.authorization)
    const refreshedUser = await syncGoogleLogin(req.authUser, accessToken ?? undefined)

    res.json({
      user: serializeAuthUser(refreshedUser),
      sessionProvider: refreshedUser.sessionProvider,
    })
  }),
)
