import { Router } from 'express'
import { endTripController, getTripsController, startTripController } from '../controllers/trip.controller'
import { requireAuth } from '../middlewares/auth'
import { requireProjectAccess, requireRole } from '../middlewares/rbac'
import { asyncHandler } from '../utils/asyncHandler'
import { requireModule } from '../utils/projectRoles'

export const tripRouter = Router()

tripRouter.get('/', requireAuth, requireProjectAccess, requireModule('transport'), asyncHandler(getTripsController))
tripRouter.post('/start', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(startTripController))
tripRouter.post('/end', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(endTripController))
