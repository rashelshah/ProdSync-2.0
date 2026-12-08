import { Router } from 'express'
import { getLiveTrackingController, getTrackingMapImageController } from '../controllers/tracking.controller'
import { requireAuth } from '../middlewares/auth'
import { authorizeRoles, requireProjectAccess, requireTrackingViewer } from '../middlewares/rbac'
import { asyncHandler } from '../utils/asyncHandler'
import { requireModule } from '../utils/projectRoles'

export const trackingRouter = Router()

trackingRouter.get('/live', requireAuth, requireProjectAccess, requireModule('transport'), requireTrackingViewer, asyncHandler(getLiveTrackingController))
trackingRouter.get('/map-image', requireAuth, requireProjectAccess, requireModule('transport'), authorizeRoles(['EP', 'LP']), asyncHandler(getTrackingMapImageController))
