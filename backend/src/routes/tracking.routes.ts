import { Router } from 'express'
import {
  getLiveTrackingController,
  getTrackingMapImageController,
  recordDriverPresenceController,
} from '../controllers/tracking.controller'
import { requireAuth } from '../middlewares/auth'
import { authorizeRoles, requireProjectAccess, requireRole, requireTrackingViewer } from '../middlewares/rbac'
import { asyncHandler } from '../utils/asyncHandler'
import { requireModule } from '../utils/projectRoles'

export const trackingRouter = Router()

trackingRouter.get('/live', requireAuth, requireProjectAccess, requireModule('transport'), requireTrackingViewer, asyncHandler(getLiveTrackingController))
trackingRouter.get('/map-image', requireAuth, requireProjectAccess, requireModule('transport'), authorizeRoles(['EP', 'LP']), asyncHandler(getTrackingMapImageController))
trackingRouter.post('/driver-presence', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(recordDriverPresenceController))
