import { Router } from 'express'
import {
  createFuelLogController,
  getFuelLogsController,
  parseFuelReceiptOcrController,
  reviewFuelLogController,
  validateFuelOdometerController,
} from '../controllers/fuel.controller'
import { transportUpload } from '../config/uploads'
import { requireAuth } from '../middlewares/auth'
import { requireProjectAccess, requireRole } from '../middlewares/rbac'
import { asyncHandler } from '../utils/asyncHandler'
import { requireModule } from '../utils/projectRoles'
import { gateUpload } from '../utils/uploadGate'

export const fuelRouter = Router()

fuelRouter.get('/', requireAuth, requireProjectAccess, requireModule('transport'), asyncHandler(getFuelLogsController))
fuelRouter.post(
  '/ocr-odometer',
  requireAuth,
  ...gateUpload('transport', transportUpload.single('odometerImage'), requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER')),
  asyncHandler(validateFuelOdometerController),
)
fuelRouter.post(
  '/ocr-receipt',
  requireAuth,
  ...gateUpload('transport', transportUpload.single('receiptImage'), requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER')),
  asyncHandler(parseFuelReceiptOcrController),
)
fuelRouter.post(
  '/',
  requireAuth,
  ...gateUpload('transport', transportUpload.fields([
    { name: 'receiptImage', maxCount: 1 },
    { name: 'odometerImage', maxCount: 1 },
  ]), requireRole('DRIVER', 'TRANSPORT_CAPTAIN', 'LINE_PRODUCER')),
  asyncHandler(createFuelLogController),
)
fuelRouter.post('/:id/review', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(reviewFuelLogController))
fuelRouter.patch('/:id/review', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(reviewFuelLogController))
