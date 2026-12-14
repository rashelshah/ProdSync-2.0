import { Router } from 'express'
import { z } from 'zod'
import { requireAuth } from '../../middlewares/auth'
import { authorizeRoles, requireProjectAccess } from '../../middlewares/rbac'
import { getLocationProviderRole } from '../../services/location.service'
import { checkAndConsumeQuota, getQuotaStatusSummary } from '../../services/mapQuotaService'
import { asyncHandler } from '../../utils/asyncHandler'
import { getSecureDirections, getSecureMapRuntimeConfig } from './map.service'

const coordinateSchema = z.coerce.number()

const directionsQuerySchema = z.object({
  projectId: z.string().uuid(),
  fromLat: coordinateSchema.min(-90).max(90),
  fromLng: coordinateSchema.min(-180).max(180),
  toLat: coordinateSchema.min(-90).max(90),
  toLng: coordinateSchema.min(-180).max(180),
})

export const mapRouter = Router()

mapRouter.get(
  '/config',
  requireAuth,
  requireProjectAccess,
  authorizeRoles(['EP', 'LP']),
  asyncHandler(async (req, res) => {
    const userRole = getLocationProviderRole(req)
    const config = await getSecureMapRuntimeConfig(userRole)
    res.json(config)
  }),
)

mapRouter.post(
  '/mapbox-load-check',
  requireAuth,
  asyncHandler(async (req, res) => {
    const projectId =
      typeof req.body?.projectId === 'string' && req.body.projectId.trim()
        ? req.body.projectId.trim()
        : typeof req.query.projectId === 'string' && req.query.projectId.trim()
          ? req.query.projectId.trim()
          : undefined

    const quota = await checkAndConsumeQuota('mapbox_web_loads', 1, { projectId })
    res.json({
      allowed: quota.allowed,
      usagePct: quota.usagePct,
      fallbackEngine: quota.fallbackEngine,
      remaining: quota.remaining,
      circuitOpen: quota.circuitOpen,
    })
  }),
)

mapRouter.get(
  '/quota-status',
  requireAuth,
  requireProjectAccess,
  authorizeRoles(['EP', 'LP']),
  asyncHandler(async (_req, res) => {
    const summary = await getQuotaStatusSummary()
    res.json(summary)
  }),
)

mapRouter.get(
  '/directions',
  requireAuth,
  requireProjectAccess,
  authorizeRoles(['EP', 'LP']),
  asyncHandler(async (req, res) => {
    const query = directionsQuerySchema.parse(req.query)
    const userRole = getLocationProviderRole(req)
    const directions = await getSecureDirections(
      { latitude: query.fromLat, longitude: query.fromLng },
      { latitude: query.toLat, longitude: query.toLng },
      userRole,
    )

    res.setHeader('Cache-Control', 'private, max-age=60')
    res.json(directions)
  }),
)
