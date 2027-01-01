import type { Request, Response } from 'express'
import { driverPresenceSchema, trackingLiveQuerySchema, trackingMapQuerySchema } from '../models/transport.schemas'
import {
  buildTrackingMapImageForActor,
  getTrackingLiveMetaForRoles,
  listLiveVehicleLocationsForActor,
  recordDriverStaticPresence,
} from '../services/tracking.service'
import { getTransportAccessRoles } from '../utils/role'

export async function getLiveTrackingController(req: Request, res: Response) {
  const roles = getTransportAccessRoles(req)
  const query = trackingLiveQuerySchema.parse(req.query)
  const meta = await getTrackingLiveMetaForRoles(roles)
  const locations = await listLiveVehicleLocationsForActor(query, req.authUser?.id ?? null, roles)
  res.json({
    data: locations,
    vehicles: locations,
    meta,
    mapEnabled: meta.mapEnabled,
    provider: meta.provider,
    fallback: meta.fallback,
  })
}

export async function getTrackingMapImageController(req: Request, res: Response) {
  const query = trackingMapQuerySchema.parse(req.query)
  const roles = getTransportAccessRoles(req)
  const image = await buildTrackingMapImageForActor(query, req.authUser?.id ?? null, roles)

  res.setHeader('Content-Type', image.contentType)
  res.setHeader('Cache-Control', 'private, max-age=60')
  res.send(image.body)
}

export async function recordDriverPresenceController(req: Request, res: Response) {
  const payload = driverPresenceSchema.parse(req.body)
  const roles = getTransportAccessRoles(req)
  const presence = await recordDriverStaticPresence(payload, req.authUser?.id ?? '', roles)
  res.json({ presence })
}
