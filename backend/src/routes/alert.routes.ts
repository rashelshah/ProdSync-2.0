import { Router } from 'express'
import { getTransportAlertsController, resolveTransportAlertController } from '../controllers/alert.controller'
import { requireAuth } from '../middlewares/auth'
import { requireProjectAccess, requireRole } from '../middlewares/rbac'
import { asyncHandler } from '../utils/asyncHandler'
import { requireModule } from '../utils/projectRoles'

export const alertRouter = Router()

alertRouter.get('/', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(getTransportAlertsController))
alertRouter.patch('/:id/resolve', requireAuth, requireProjectAccess, requireModule('transport'), requireRole('TRANSPORT_CAPTAIN', 'LINE_PRODUCER'), asyncHandler(resolveTransportAlertController))
