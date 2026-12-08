import { Router } from 'express'
import { createFuelLogController, getFuelLogsController, reviewFuelLogController, validateFuelOdometerController } from '../controllers/fuel.controller'
import { transportUpload } from '../config/uploads'
import { requireAuth } from '../middlewares/auth'
import { requireProjectAccess, requireRole } from '../middlewares/rbac'
import { asyncHandler } from '../utils/asyncHandler'
import { requireModule } from '../utils/projectRoles'

export const fuelRouter = Router()

fuelRouter.get('/', requireAuth, requireProjectAccess, requireModule('transport'), asyncHandler(getFuelLogsController))
fuelRouter.post(
  '/ocr-odometer',
  requireAuth,
  transportUpload.single('odometerImage'),
  requireProjectAccess, requireModule('transport'),
  requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER'),
  asyncHandler(validateFuelOdometerController),
)
fuelRouter.post(
  '/',
  requireAuth,
  transportUpload.fields([
    { name: 'receiptImage', maxCount: 1 },
    { name: 'odometerImage', maxCount: 1 },
  ]),
  requireProjectAccess, requireModule('transport'),
  requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER'),
  asyncHandler(createFuelLogController),
)
fuelRouter.post('/:id/review', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(reviewFuelLogController))
