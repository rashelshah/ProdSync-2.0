import type { Request, Response } from 'express'
import { tripEndSchema, tripListQuerySchema, tripStartSchema } from '../models/transport.schemas'
import { endTrip, listTripsForActor, startTrip } from '../services/trip.service'
import { getTransportAccessRoles } from '../utils/role'

export async function getTripsController(req: Request, res: Response) {
  const query = tripListQuerySchema.parse(req.query)
  res.json(await listTripsForActor(query, req.authUser?.id ?? null, getTransportAccessRoles(req)))
}

export async function startTripController(req: Request, res: Response) {
  const payload = tripStartSchema.parse(req.body)
  const roles = getTransportAccessRoles(req)
  const trip = await startTrip(payload, req.authUser?.id ?? '', roles.has('DRIVER'))

  res.status(201).json({ trip })
}

export async function endTripController(req: Request, res: Response) {
  const payload = tripEndSchema.parse(req.body)
  const roles = getTransportAccessRoles(req)
  const trip = await endTrip(payload, req.authUser?.id ?? '', roles.has('DRIVER'))

  res.json({ trip })
}
