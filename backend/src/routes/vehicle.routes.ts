import { Router } from 'express'
import { createVehicleController, getAssignableDriversController, getVehiclesController, updateVehicleController } from '../controllers/vehicle.controller'
import { requireAuth } from '../middlewares/auth'
import { requireProjectAccess, requireRole } from '../middlewares/rbac'
import { asyncHandler } from '../utils/asyncHandler'
import { requireModule } from '../utils/projectRoles'

export const vehicleRouter = Router()

vehicleRouter.get('/assignable-drivers', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(getAssignableDriversController))
vehicleRouter.get('/', requireAuth, requireProjectAccess, requireModule('transport'), asyncHandler(getVehiclesController))
vehicleRouter.post('/', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(createVehicleController))
vehicleRouter.patch('/:id', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(updateVehicleController))
