import type { Request, Response } from 'express'
import {
  accommodationListQuerySchema,
  accommodationProjectQuerySchema,
  allocationCreateSchema,
  allocationDispatchVehicleSchema,
  allocationStatusUpdateSchema,
  allocationUpdateSchema,
  hotelCreateSchema,
  hotelUpdateSchema,
} from './accommodation.schemas'
import {
  createAllocation,
  createHotel,
  deleteAllocation,
  dispatchVehicleForAllocation,
  getTravelSync,
  listAccommodationAlerts,
  listReminders,
  queryAllocations,
  queryHotels,
  updateAllocation,
  updateAllocationStatus,
  updateHotel,
} from './accommodation.service'

export async function getHotelsController(req: Request, res: Response) {
  const query = accommodationListQuerySchema.parse(req.query)
  const result = await queryHotels(query)
  res.json({
    hotels: result.items,
    items: result.items,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    summary: result.summary,
  })
}

export async function createHotelController(req: Request, res: Response) {
  const payload = hotelCreateSchema.parse(req.body)
  const hotel = await createHotel(payload)
  res.status(201).json({ hotel })
}

export async function updateHotelController(req: Request, res: Response) {
  const payload = hotelUpdateSchema.parse(req.body)
  const hotel = await updateHotel(String(req.params.id ?? ''), payload)
  res.json({ hotel })
}

export async function getAllocationsController(req: Request, res: Response) {
  const query = accommodationListQuerySchema.parse(req.query)
  const result = await queryAllocations(query)
  res.json({
    allocations: result.items,
    items: result.items,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    summary: result.summary,
  })
}

export async function createAllocationController(req: Request, res: Response) {
  const payload = allocationCreateSchema.parse(req.body)
  const allocation = await createAllocation(payload)
  res.status(201).json({ allocation })
}

export async function updateAllocationController(req: Request, res: Response) {
  const payload = allocationUpdateSchema.parse(req.body)
  const allocation = await updateAllocation(String(req.params.id ?? ''), payload)
  res.json({ allocation })
}

export async function updateAllocationStatusController(req: Request, res: Response) {
  const payload = allocationStatusUpdateSchema.parse(req.body)
  const allocation = await updateAllocationStatus(String(req.params.id ?? ''), payload)
  res.json({ allocation })
}

export async function dispatchAllocationVehicleController(req: Request, res: Response) {
  const payload = allocationDispatchVehicleSchema.parse(req.body)
  const actorUserId = req.authUser?.id ?? ''
  const result = await dispatchVehicleForAllocation(String(req.params.id ?? ''), payload, actorUserId)
  res.status(201).json(result)
}

export async function deleteAllocationController(req: Request, res: Response) {
  const query = accommodationProjectQuerySchema.parse(req.query)
  const result = await deleteAllocation(query.projectId, String(req.params.id ?? ''))
  res.json(result)
}

export async function getRemindersController(req: Request, res: Response) {
  const query = accommodationProjectQuerySchema.parse(req.query)
  const reminders = await listReminders(query.projectId)
  res.json({ reminders })
}

export async function getTravelSyncController(req: Request, res: Response) {
  const query = accommodationProjectQuerySchema.parse(req.query)
  const travel = await getTravelSync(query.projectId)
  res.json({ travel })
}

export async function getAccommodationAlertsController(req: Request, res: Response) {
  const query = accommodationProjectQuerySchema.parse(req.query)
  const alerts = await listAccommodationAlerts(query.projectId)
  res.json({ alerts })
}
