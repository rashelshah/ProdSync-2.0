import type { Request, Response } from 'express'
import { vehicleCreateSchema, vehicleDriversQuerySchema, vehicleListQuerySchema, vehicleUpdateSchema } from '../models/transport.schemas'
import { createVehicle, listAssignableDrivers, listVehiclesForActor, updateVehicle } from '../services/vehicle.service'
import { getTransportAccessRoles } from '../utils/role'

export async function getVehiclesController(req: Request, res: Response) {
  const query = vehicleListQuerySchema.parse(req.query)
  res.json(await listVehiclesForActor(query, req.authUser?.id ?? null, getTransportAccessRoles(req)))
}

export async function getAssignableDriversController(req: Request, res: Response) {
  const query = vehicleDriversQuerySchema.parse(req.query)
  res.json({ drivers: await listAssignableDrivers(query.projectId) })
}

export async function createVehicleController(req: Request, res: Response) {
  const payload = vehicleCreateSchema.parse(req.body)
  const vehicle = await createVehicle(payload)

  res.status(201).json({ vehicle })
}

export async function updateVehicleController(req: Request, res: Response) {
  const payload = vehicleUpdateSchema.parse(req.body)
  const vehicle = await updateVehicle(String(req.params.id ?? ''), payload)

  res.json({ vehicle })
}
