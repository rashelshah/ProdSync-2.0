import { Router } from 'express'
import { alertRouter } from './alert.routes'
import { fuelRouter } from './fuel.routes'
import { gpsRouter } from './gps.routes'
import { locationRouter } from './location.routes'
import { trackingRouter } from './tracking.routes'
import { tripRouter } from './trip.routes'
import { vehicleRouter } from './vehicle.routes'
import { requireAuth } from '../middlewares/auth'
import { requireProjectAccess, requireRole } from '../middlewares/rbac'
import { requireModule } from '../utils/projectRoles'
import { asyncHandler } from '../utils/asyncHandler'
import { recordDriverPresenceController } from '../controllers/tracking.controller'
import { getVehiclesController } from '../controllers/vehicle.controller'
import { getTripsController } from '../controllers/trip.controller'
import { getFuelLogsController, reviewFuelLogController } from '../controllers/fuel.controller'

export const transportRouter = Router()

transportRouter.use('/vehicles', vehicleRouter)
transportRouter.use('/trips', tripRouter)
transportRouter.use('/fuel', fuelRouter)
transportRouter.use('/transport-alerts', alertRouter)
transportRouter.use('/gps-logs', gpsRouter)
transportRouter.use('/location', locationRouter)
transportRouter.use('/tracking', trackingRouter)

// REST aliases under /api/transport/*
transportRouter.post('/transport/driver-presence', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(recordDriverPresenceController))
transportRouter.get('/transport/fleet', requireAuth, requireProjectAccess, requireModule('transport'), asyncHandler(getVehiclesController))
transportRouter.get('/transport/trips', requireAuth, requireProjectAccess, requireModule('transport'), asyncHandler(getTripsController))
transportRouter.get('/transport/fuel-logs', requireAuth, requireProjectAccess, requireModule('transport'), asyncHandler(getFuelLogsController))
transportRouter.patch('/transport/fuel-logs/:id/review', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(reviewFuelLogController))
