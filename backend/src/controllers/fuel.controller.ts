import type { Request, Response } from 'express'
import { fuelCreateBodySchema, fuelListQuerySchema, fuelOdometerOcrSchema, fuelReviewSchema } from '../models/transport.schemas'
import { createFuelLog, listFuelLogsForActor, parseFuelReceiptOcr, reviewFuelLog } from '../services/fuel.service'
import { validateOdometerImage } from '../services/transportOcr.service'
import { getTransportAccessRoles } from '../utils/role'

export async function getFuelLogsController(req: Request, res: Response) {
  const query = fuelListQuerySchema.parse(req.query)
  res.json(await listFuelLogsForActor(query, req.authUser?.id ?? null, getTransportAccessRoles(req)))
}

export async function createFuelLogController(req: Request, res: Response) {
  const payload = fuelCreateBodySchema.parse(req.body)
  const roles = getTransportAccessRoles(req)
  const fuelLog = await createFuelLog({
    body: payload,
    actorUserId: req.authUser?.id ?? '',
    isDriver: roles.has('DRIVER'),
    files: req.files as Parameters<typeof createFuelLog>[0]['files'],
  })

  res.status(201).json({ fuelLog })
}

export async function reviewFuelLogController(req: Request, res: Response) {
  const payload = fuelReviewSchema.parse(req.body)
  const fuelLog = await reviewFuelLog(String(req.params.id ?? ''), payload, req.authUser?.id ?? '')

  res.json({ fuelLog })
}

export async function validateFuelOdometerController(req: Request, res: Response) {
  const payload = fuelOdometerOcrSchema.parse(req.body)
  const odometerImage = (req.file ?? null) as Express.Multer.File | null

  if (!odometerImage) {
    return res.status(400).json({ error: 'Odometer image is required.' })
  }

  const validation = await validateOdometerImage({
    file: odometerImage,
    manualOdometerKm: payload.manualOdometerKm ?? null,
  })

  res.json({ validation })
}

export async function parseFuelReceiptOcrController(req: Request, res: Response) {
  const receiptImage = (req.file ?? null) as Express.Multer.File | null
  if (!receiptImage) {
    return res.status(400).json({ error: 'Receipt image is required.' })
  }

  const manualCost = req.body?.manualCost != null && req.body.manualCost !== '' ? Number(req.body.manualCost) : undefined
  const manualLiters = req.body?.manualLiters != null && req.body.manualLiters !== '' ? Number(req.body.manualLiters) : undefined
  const ocr = await parseFuelReceiptOcr({
    file: receiptImage,
    manualCost: Number.isFinite(manualCost) ? manualCost : undefined,
    manualLiters: Number.isFinite(manualLiters) ? manualLiters : undefined,
  })

  res.json({ ocr })
}
