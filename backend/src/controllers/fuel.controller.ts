import type { Request, Response } from 'express'
import { ZodError } from 'zod'
import { fuelCreateBodySchema, fuelListQuerySchema, fuelOdometerOcrSchema, fuelReviewSchema } from '../models/transport.schemas'
import { createFuelLog, listFuelLogsForActor, parseFuelReceiptOcr, reviewFuelLog } from '../services/fuel.service'
import { validateOdometerImage } from '../services/transportOcr.service'
import { getTransportAccessRoles } from '../utils/role'

function getEmptyFuelLogsResponse(req: Request) {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1)
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20) || 20))

  return {
    data: [],
    pagination: {
      page,
      pageSize,
      total: 0,
      totalPages: 0,
    },
  }
}

export async function getFuelLogsController(req: Request, res: Response) {
  try {
    if (!req.query.projectId) {
      return res.status(400).json({ error: 'Missing projectId' })
    }

    const query = fuelListQuerySchema.parse(req.query)
    const roles = getTransportAccessRoles(req)
    const logs = await listFuelLogsForActor(query, req.authUser?.id ?? null, roles)

    if (!logs || !Array.isArray(logs.data)) {
      return res.status(200).json(getEmptyFuelLogsResponse(req))
    }

    res.json(logs)
  } catch (err) {
    if (err instanceof ZodError) {
      return res.status(400).json({
        error: 'Validation failed.',
        details: err.flatten(),
      })
    }

    console.error('[transport][fuel][list] falling back to empty response', err)
    return res.status(200).json(getEmptyFuelLogsResponse(req))
  }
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
