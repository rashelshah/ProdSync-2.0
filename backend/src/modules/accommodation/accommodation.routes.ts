import { Router } from 'express'
import { authMiddleware } from '../../middleware/auth.middleware'
import { projectAccessMiddleware } from '../../middleware/projectAccess.middleware'
import { asyncHandler } from '../../utils/asyncHandler'
import {
  createAllocationController,
  createHotelController,
  deleteAllocationController,
  dispatchAllocationVehicleController,
  getAccommodationAlertsController,
  getAllocationsController,
  getHotelsController,
  getRemindersController,
  getTravelSyncController,
  updateAllocationController,
  updateAllocationStatusController,
  updateHotelController,
} from './accommodation.controller'
import { requireModule } from '../../utils/projectRoles'

export const accommodationRouter = Router()

accommodationRouter.get('/hotels', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(getHotelsController))
accommodationRouter.post('/hotels', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(createHotelController))
accommodationRouter.patch('/hotels/:id', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(updateHotelController))

accommodationRouter.get('/allocations', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(getAllocationsController))
accommodationRouter.post('/allocations', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(createAllocationController))
accommodationRouter.patch('/allocations/:id', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(updateAllocationController))
accommodationRouter.patch('/allocations/:id/status', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(updateAllocationStatusController))
accommodationRouter.post('/allocations/:id/dispatch-vehicle', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(dispatchAllocationVehicleController))
accommodationRouter.delete('/allocations/:id', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(deleteAllocationController))

accommodationRouter.get('/reminders', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(getRemindersController))
accommodationRouter.get('/travel-sync', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(getTravelSyncController))
accommodationRouter.get('/alerts', authMiddleware, projectAccessMiddleware, requireModule('accommodation'), asyncHandler(getAccommodationAlertsController))
