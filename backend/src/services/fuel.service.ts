import { createHash } from 'node:crypto'
import { adminClient } from '../config/supabaseClient'
import type { FuelCreateBodyInput, FuelListQuery, FuelReviewInput } from '../models/transport.schemas'
import type { FuelLogRecord, PaginatedResult } from '../models/transport.types'
import { emitTransportEvent } from '../realtime/socket'
import { HttpError } from '../utils/httpError'
import { rangeFromPagination, toPaginatedResult } from '../utils/pagination'
import type { TransportAccessRole } from '../utils/role'
import { createTransportAlert } from './alert.service'
import { settleFuelLogFollowUps } from './transportApproval.service'
import { assessFuelFraud } from './fraud.service'
import { validateOdometerImage } from './transportOcr.service'
import { runReceiptOcr, extractAmount } from '../modules/art/services/ocrService'
import { signedFileUrls, storeFile } from '../utils/fileStorage'
import { runtimeBuffer, runtimeProcess } from '../utils/runtime'

type UploadedFiles = Partial<Record<'receiptImage' | 'odometerImage', Express.Multer.File[]>>
const ODOMETER_OCR_MARGIN_KM = Math.min(10, Math.max(5, Number(runtimeProcess.env.TRANSPORT_ODOMETER_OCR_MARGIN_KM ?? 7)))
const RECEIPT_OCR_TOLERANCE_RATIO = Math.min(0.1, Math.max(0.05, Number(runtimeProcess.env.TRANSPORT_RECEIPT_OCR_TOLERANCE_RATIO ?? 0.08)))

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function toOptionalString(value: unknown) {
  if (typeof value !== 'string') {
    return null
  }

  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function isMissingDatabaseResourceError(error: unknown) {
  const message = error instanceof Error
    ? error.message
    : isObject(error) && typeof error.message === 'string'
      ? error.message
      : ''

  const details = isObject(error) && typeof error.details === 'string'
    ? error.details
    : ''

  const combined = `${message} ${details}`.toLowerCase()
  return combined.includes('does not exist') || combined.includes('relation') || combined.includes('schema cache')
}

function toFuelLogRecord(row: Record<string, unknown>): FuelLogRecord {
  const vehicle = row.vehicle as Record<string, unknown> | null
  const logger = row.logger as Record<string, unknown> | null

  const metadata = (row.metadata as Record<string, unknown> | null) ?? {}
  const receiptValidation = (metadata.receiptValidation as Record<string, unknown> | undefined) ?? undefined
  const rawOcrJson = (row.ocr_extracted_json as FuelLogRecord['ocrExtractedJson'] | null)
    ?? (metadata.ocrExtractedJson as FuelLogRecord['ocrExtractedJson'] | undefined)
    ?? (receiptValidation
      ? {
          amount: typeof receiptValidation.extractedCost === 'number' ? receiptValidation.extractedCost : null,
          liters: typeof receiptValidation.extractedLiters === 'number' ? receiptValidation.extractedLiters : null,
          date: null,
          confidence: null,
          rawSnippet: typeof receiptValidation.previewText === 'string' ? receiptValidation.previewText : null,
        }
      : null)

  const rawOcrStatus = toOptionalString(row.ocr_status) ?? toOptionalString(metadata.ocrStatus)
  const normalizedOcrStatus: FuelLogRecord['ocrStatus'] =
    rawOcrStatus === 'verified' ||
    rawOcrStatus === 'mismatch' ||
    rawOcrStatus === 'unreadable' ||
    rawOcrStatus === 'overridden' ||
    rawOcrStatus === 'pending'
      ? rawOcrStatus
      : rawOcrStatus === 'completed'
        ? (String(row.audit_status) === 'mismatch' ? 'mismatch' : 'verified')
        : 'pending'

  const odometerVal =
    row.odometer_reading != null
      ? Number(row.odometer_reading)
      : row.odometer_km != null
        ? Number(row.odometer_km)
        : null

  const rawFlags = Array.isArray(row.anomaly_flags)
    ? (row.anomaly_flags as unknown[]).map(String)
    : Array.isArray(metadata.anomalyFlags)
      ? (metadata.anomalyFlags as unknown[]).map(String)
      : []

  return {
    id: String(row.id),
    projectId: String(row.project_id),
    vehicleId: String(row.vehicle_id),
    vehicleName: vehicle?.name ? String(vehicle.name) : 'Vehicle',
    tripId: row.trip_id ? String(row.trip_id) : null,
    loggedBy: String(row.logged_by),
    loggedByName: logger?.full_name ? String(logger.full_name) : null,
    logDate: String(row.log_date),
    fuelType: String(row.fuel_type),
    liters: Number(row.litres),
    odometerKm: row.odometer_km != null ? Number(row.odometer_km) : odometerVal,
    odometerReading: odometerVal,
    calculatedMileage:
      row.calculated_mileage != null
        ? Number(row.calculated_mileage)
        : row.actual_mileage != null
          ? Number(row.actual_mileage)
          : null,
    expectedMileage: row.expected_mileage != null ? Number(row.expected_mileage) : null,
    actualMileage: row.actual_mileage != null ? Number(row.actual_mileage) : null,
    cost: row.cost_amount != null ? Number(row.cost_amount) : null,
    currencyCode: String(row.currency_code),
    auditStatus: String(row.audit_status) as FuelLogRecord['auditStatus'],
    ocrStatus: normalizedOcrStatus,
    ocrExtractedJson: rawOcrJson,
    receiptHash: toOptionalString(row.receipt_hash) ?? toOptionalString(metadata.receiptHash),
    anomalyFlags: rawFlags,
    notes: row.notes ? String(row.notes) : null,
    receiptFilePath: row.receipt_file_path ? String(row.receipt_file_path) : null,
    receiptUrl: toOptionalString(row.receipt_url) ?? null,
    odometerUrl: toOptionalString(row.odometer_url) ?? null,
    odometerImagePath: row.odometer_image_path ? String(row.odometer_image_path) : null,
    reviewedBy: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewedAt: row.reviewed_at ? String(row.reviewed_at) : null,
    approvalNote: row.approval_note ? String(row.approval_note) : null,
    fraudStatus: String(row.fraud_status) as FuelLogRecord['fraudStatus'],
    fraudScore: Number(row.fraud_score ?? 0),
    fraudReason: row.fraud_reason ? String(row.fraud_reason) : null,
    metadata,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

async function projectCurrency(projectId: string) {
  const { data } = await adminClient.from('projects').select('currency_code').eq('id', projectId).maybeSingle()
  return toOptionalString(data?.currency_code) ?? 'INR'
}

async function ensureVehicle(projectId: string, vehicleId: string) {
  let result = await adminClient
    .from('vehicles')
    .select('id, assigned_driver_user_id, last_odometer, metadata')
    .eq('project_id', projectId)
    .eq('id', vehicleId)
    .maybeSingle()

  if (result.error && String(result.error.message ?? '').toLowerCase().includes('last_odometer')) {
    result = await adminClient
      .from('vehicles')
      .select('id, assigned_driver_user_id, metadata')
      .eq('project_id', projectId)
      .eq('id', vehicleId)
      .maybeSingle() as unknown as typeof result
  }

  if (result.error) {
    throw result.error
  }

  if (!result.data) {
    throw new HttpError(404, 'Vehicle not found for the selected project.')
  }

  return result.data as Record<string, unknown>
}

async function hydrateFuelLogRows(rows: Record<string, unknown>[]) {
  if (rows.length === 0) {
    return rows
  }

  const vehicleIds = Array.from(new Set(
    rows
      .map(row => toOptionalString(row.vehicle_id))
      .filter((value): value is string => Boolean(value)),
  ))
  const loggerIds = Array.from(new Set(
    rows
      .map(row => toOptionalString(row.logged_by))
      .filter((value): value is string => Boolean(value)),
  ))

  const [vehicleLookupResult, loggerLookupResult] = await Promise.allSettled([
    (async () => {
      if (vehicleIds.length === 0) {
        return new Map<string, string>()
      }

      try {
        const { data, error } = await adminClient
          .from('vehicles')
          .select('id, name')
          .in('id', vehicleIds)

        if (error) {
          throw error
        }

        return new Map(
          (data ?? []).map(item => [String(item.id), typeof item.name === 'string' ? item.name : 'Vehicle']),
        )
      } catch (error) {
        console.warn('[transport][fuel][list] vehicle lookup unavailable', {
          error: error instanceof Error ? error.message : error,
        })
        return new Map<string, string>()
      }
    })(),
    (async () => {
      if (loggerIds.length === 0) {
        return new Map<string, string>()
      }

      try {
        const { data, error } = await adminClient
          .from('users')
          .select('id, full_name')
          .in('id', loggerIds)

        if (error) {
          throw error
        }

        return new Map(
          (data ?? []).map(item => [String(item.id), typeof item.full_name === 'string' ? item.full_name : '']),
        )
      } catch (error) {
        console.warn('[transport][fuel][list] user lookup unavailable', {
          error: error instanceof Error ? error.message : error,
        })
        return new Map<string, string>()
      }
    })(),
  ])

  const vehicleLookup = vehicleLookupResult.status === 'fulfilled' ? vehicleLookupResult.value : new Map<string, string>()
  const loggerLookup = loggerLookupResult.status === 'fulfilled' ? loggerLookupResult.value : new Map<string, string>()

  const fileUrls = await signedFileUrls(rows.flatMap(row => [toOptionalString(row.receipt_file_path), toOptionalString(row.odometer_image_path)]))

  return rows.map(row => {
    const vehicleId = toOptionalString(row.vehicle_id)
    const loggerId = toOptionalString(row.logged_by)
    const existingVehicle = isObject(row.vehicle) ? row.vehicle : null
    const existingLogger = isObject(row.logger) ? row.logger : null

    return {
      ...row,
      receipt_url: fileUrls.get(toOptionalString(row.receipt_file_path) ?? '') ?? null,
      odometer_url: fileUrls.get(toOptionalString(row.odometer_image_path) ?? '') ?? null,
      vehicle: {
        ...(existingVehicle ?? {}),
        name: toOptionalString(existingVehicle?.name) ?? (vehicleId ? vehicleLookup.get(vehicleId) ?? 'Vehicle' : 'Vehicle'),
      },
      logger: loggerId
        ? {
          ...(existingLogger ?? {}),
          full_name: toOptionalString(existingLogger?.full_name) ?? loggerLookup.get(loggerId) ?? null,
        }
        : existingLogger,
    }
  })
}

async function fetchFuelLogById(fuelLogId: string, projectId?: string) {
  let request = adminClient
    .from('fuel_logs')
    .select('*')
    .eq('id', fuelLogId)

  if (projectId) {
    request = request.eq('project_id', projectId)
  }

  const { data, error } = await request.maybeSingle()
  if (error) {
    throw error
  }

  if (!data) {
    return null
  }

  const [hydratedRow] = await hydrateFuelLogRows([data as Record<string, unknown>])
  return toFuelLogRecord(hydratedRow)
}

export async function listFuelLogs(query: FuelListQuery): Promise<PaginatedResult<FuelLogRecord>> {
  return listFuelLogsForActor(query, null, new Set<TransportAccessRole>(['LINE_PRODUCER']))
}

export async function listFuelLogsForActor(
  query: FuelListQuery,
  actorUserId: string | null,
  roles: Set<TransportAccessRole>,
): Promise<PaginatedResult<FuelLogRecord>> {
  const { from, to } = rangeFromPagination(query)
  let request = adminClient
    .from('fuel_logs')
    .select('*', { count: 'exact' })
    .eq('project_id', query.projectId)
    .order('created_at', { ascending: false })
    .range(from, to)

  if (query.auditStatus) {
    request = request.eq('audit_status', query.auditStatus)
  }

  if (query.ocrStatus) {
    request = request.eq('ocr_status', query.ocrStatus)
  }

  if (query.vehicleId) {
    request = request.eq('vehicle_id', query.vehicleId)
  }

  if (query.driverId) {
    request = request.eq('logged_by', query.driverId)
  }

  if (query.dateFrom) {
    request = request.gte('log_date', query.dateFrom)
  }

  if (query.dateTo) {
    request = request.lte('log_date', query.dateTo)
  }

  if (roles.has('DRIVER') && actorUserId && !roles.has('TRANSPORT_CAPTAIN') && !roles.has('LINE_PRODUCER')) {
    request = request.eq('logged_by', actorUserId)
  }

  const { data, error, count } = await request
  if (error) {
    if (isMissingDatabaseResourceError(error)) {
      console.warn('[transport][fuel][list] fuel_logs unavailable, returning empty data', {
        projectId: query.projectId,
        error: error instanceof Error ? error.message : error,
      })
      return toPaginatedResult([], 0, query)
    }

    throw error
  }

  const hydratedRows = await hydrateFuelLogRows((data ?? []) as Record<string, unknown>[])
  return toPaginatedResult(hydratedRows.map(item => toFuelLogRecord(item)), count ?? 0, query)
}

async function insertReceiptRecord(params: {
  projectId: string
  fuelLogId: string
  uploadedBy: string
  receiptPath: string
  receiptFile: Express.Multer.File
  totalAmount?: number
}) {
  const storagePath = params.receiptPath

  try {
    const { error } = await adminClient.from('receipts').insert({
      project_id: params.projectId,
      fuel_log_id: params.fuelLogId,
      uploaded_by: params.uploadedBy,
      storage_path: storagePath,
      file_name: params.receiptFile.originalname,
      file_mime: params.receiptFile.mimetype,
      file_size_bytes: params.receiptFile.size,
      total_amount: params.totalAmount ?? null,
      extracted_data: {},
    })

    if (error) {
      throw error
    }
  } catch (error) {
    console.warn('[transport][fuel][create] receipt record insert skipped', {
      fuelLogId: params.fuelLogId,
      error: error instanceof Error ? error.message : error,
    })
  }
}

const FRAUD_RANK = { NORMAL: 0, SUSPICIOUS: 1, FRAUD: 2 } as const

/** Runs after the receipt was read, and only ever adds to what is already known to be wrong with the log. */
async function runFraudEvaluation(created: FuelLogRecord) {
  try {
    const log = await fetchFuelLogById(created.id, created.projectId)
    if (!log || log.reviewedAt) {
      return
    }

    const assessment = await assessFuelFraud({
      projectId: log.projectId,
      vehicleId: log.vehicleId,
      tripId: log.tripId,
      liters: log.liters,
      odometerKm: log.odometerReading ?? null,
      odometerMileage: log.calculatedMileage,
      expectedMileage: log.expectedMileage,
    })

    const worse = FRAUD_RANK[assessment.status] >= FRAUD_RANK[log.fraudStatus]
    const fraudStatus = worse ? assessment.status : log.fraudStatus
    const auditStatus = fraudStatus !== 'NORMAL' || log.ocrStatus === 'mismatch'
      ? 'mismatch'
      : log.ocrStatus === 'verified' ? 'verified' : 'pending'
    const { error } = await adminClient
      .from('fuel_logs')
      .update({
        actual_mileage: assessment.actualMileage,
        expected_mileage: assessment.expectedMileage,
        fraud_status: fraudStatus,
        fraud_score: Math.max(assessment.score, log.fraudScore),
        fraud_reason: [log.fraudReason, assessment.reason].filter(Boolean).join('. ') || null,
        audit_status: auditStatus,
      })
      .eq('id', log.id)
      // Someone may have decided while this was running.
      .is('reviewed_at', null)

    if (error) {
      return
    }

    const updated = await fetchFuelLogById(log.id, log.projectId)
    if (!updated) {
      return
    }

    if (assessment.status !== 'NORMAL') {
      const alertType = assessment.reason?.toLowerCase().includes('distance')
        ? 'odometer_mismatch'
        : assessment.status === 'FRAUD'
          ? 'high_fuel_usage'
          : 'fuel_mismatch'
      await createTransportAlert({
        projectId: updated.projectId,
        vehicleId: updated.vehicleId,
        fuelLogId: updated.id,
        tripId: updated.tripId,
        requestedBy: updated.loggedBy,
        severity: assessment.status === 'FRAUD' ? 'critical' : 'warning',
        alertType,
        title: assessment.status === 'FRAUD' ? 'Potential fuel fraud detected' : 'Fuel mismatch detected',
        message: assessment.reason ?? 'Fuel variance crossed the review threshold.',
        metadata: {
          fraudStatus: updated.fraudStatus,
          fraudScore: updated.fraudScore,
          actualMileage: updated.actualMileage,
          expectedMileage: updated.expectedMileage,
        },
      })
    }
  } catch {
    return
  }
}

async function runFuelOcrValidation(params: {
  record: FuelLogRecord
  receiptImage: Express.Multer.File
  odometerImage?: Express.Multer.File
  manualCost: number | null
  manualLiters: number | null
  manualOdometerKm: number | null
}) {
  const [receiptResult, odometerValidation] = await Promise.allSettled([
    runReceiptOcr(params.receiptImage, { manualAmount: params.manualCost ?? undefined }),
    params.odometerImage
      ? validateOdometerImage({
          file: params.odometerImage,
          manualOdometerKm: params.manualOdometerKm,
          marginKm: ODOMETER_OCR_MARGIN_KM,
        })
      : Promise.resolve(null),
  ])

  const receiptValidation = receiptResult.status === 'fulfilled'
    ? (() => {
      const extractedCost = params.manualCost != null
        ? extractAmount(receiptResult.value.text, params.manualCost)
        : (receiptResult.value.extractedAmount || 0)
      const extractedLiters = extractLitres(receiptResult.value.text, params.manualLiters ?? undefined)
      const allowedCostDelta = params.manualCost != null ? Math.max(1, params.manualCost * RECEIPT_OCR_TOLERANCE_RATIO) : null
      const allowedLitersDelta = params.manualLiters != null ? Math.max(0.5, params.manualLiters * RECEIPT_OCR_TOLERANCE_RATIO) : null
      const costDelta = params.manualCost != null && extractedCost > 0 ? Math.abs(extractedCost - params.manualCost) : null
      const litersDelta = params.manualLiters != null && extractedLiters != null ? Math.abs(extractedLiters - params.manualLiters) : null
      const flagged = (costDelta != null && allowedCostDelta != null && costDelta > allowedCostDelta)
        || (litersDelta != null && allowedLitersDelta != null && litersDelta > allowedLitersDelta)

      return {
        success: receiptResult.value.success,
        text: receiptResult.value.text,
        previewText: receiptResult.value.previewText,
        extractedCost: extractedCost > 0 ? extractedCost : null,
        extractedLiters,
        manualCost: params.manualCost,
        manualLiters: params.manualLiters,
        costDelta,
        litersDelta,
        allowedCostDelta,
        allowedLitersDelta,
        flagged,
        errorMessage: receiptResult.value.errorMessage,
        extractionSource: 'tesseract' as const,
      }
    })()
    : {
      success: false,
      text: '',
      previewText: 'OCR processing failed.',
      extractedCost: null,
      extractedLiters: null,
      manualCost: params.manualCost,
      manualLiters: params.manualLiters,
      costDelta: null,
      litersDelta: null,
      allowedCostDelta: params.manualCost != null ? Math.max(1, params.manualCost * RECEIPT_OCR_TOLERANCE_RATIO) : null,
      allowedLitersDelta: params.manualLiters != null ? Math.max(0.5, params.manualLiters * RECEIPT_OCR_TOLERANCE_RATIO) : null,
      flagged: false,
      errorMessage: receiptResult.reason instanceof Error ? receiptResult.reason.message : 'OCR processing failed.',
      extractionSource: 'tesseract' as const,
    }

  const odometerResult = odometerValidation.status === 'fulfilled'
    ? odometerValidation.value
    : {
      success: false,
      text: '',
      previewText: 'OCR processing failed.',
      extractedOdometerKm: null,
      manualOdometerKm: params.manualOdometerKm,
      deltaKm: null,
      marginKm: ODOMETER_OCR_MARGIN_KM,
      withinMargin: null,
      flagged: false,
      errorMessage: odometerValidation.reason instanceof Error ? odometerValidation.reason.message : 'OCR processing failed.',
      extractionSource: 'tesseract' as const,
    }

  const nextOcrStatus: FuelLogRecord['ocrStatus'] =
    !receiptValidation.success || (receiptValidation.extractedCost == null && receiptValidation.extractedLiters == null)
        ? 'unreadable'
        : receiptValidation.flagged
          ? 'mismatch'
          : 'verified'

  const otherFlags = (params.record.anomalyFlags ?? []).filter(flag => flag !== 'OCR_MISMATCH')
  const anomalyFlags = nextOcrStatus === 'mismatch' ? [...otherFlags, 'OCR_MISMATCH'] : otherFlags

  const nextMetadata = {
    ...params.record.metadata,
    anomalyFlags,
    receiptValidation,
    ...(odometerResult ? { odometerValidation: odometerResult } : {}),
    ocrStatus: nextOcrStatus,
    ocrExtractedJson: params.record.ocrExtractedJson ?? {
      amount: receiptValidation.extractedCost,
      liters: receiptValidation.extractedLiters,
      date: extractReceiptDate(receiptValidation.text),
      confidence: null,
      rawSnippet: receiptValidation.previewText,
    },
  }

  const ocrUpdate = await adminClient
    .from('fuel_logs')
    .update({
      metadata: nextMetadata,
      ocr_status: nextOcrStatus,
      ocr_extracted_json: nextMetadata.ocrExtractedJson,
      anomaly_flags: anomalyFlags,
    })
    .eq('project_id', params.record.projectId)
    .eq('id', params.record.id)
    .is('reviewed_at', null)

  if (ocrUpdate.error && String(ocrUpdate.error.message ?? '').toLowerCase().includes('ocr_status')) {
    await adminClient
      .from('fuel_logs')
      .update({ metadata: nextMetadata })
      .eq('project_id', params.record.projectId)
      .eq('id', params.record.id)
  }

  if (odometerResult?.flagged && odometerResult.deltaKm != null) {
    await createTransportAlert({
      projectId: params.record.projectId,
      vehicleId: params.record.vehicleId,
      fuelLogId: params.record.id,
      tripId: params.record.tripId,
      requestedBy: params.record.loggedBy,
      severity: 'warning',
      alertType: 'odometer_mismatch',
      title: 'Fuel log odometer mismatch',
      message: `OCR extracted ${odometerResult.extractedOdometerKm ?? 'an unreadable'} km while the manual entry was ${odometerResult.manualOdometerKm ?? 'not provided'} km.`,
      metadata: {
        odometerValidation: odometerResult,
      },
    })
  }

  if (receiptValidation.flagged) {
    await createTransportAlert({
      projectId: params.record.projectId,
      vehicleId: params.record.vehicleId,
      fuelLogId: params.record.id,
      tripId: params.record.tripId,
      requestedBy: params.record.loggedBy,
      severity: 'warning',
      alertType: 'fuel_mismatch',
      title: 'Possible fuel fraud',
      message: 'Receipt OCR differs from the entered litres or cost beyond the allowed tolerance.',
      metadata: {
        receiptValidation,
      },
    })
  }
}

function extractReceiptDate(text: string): string | null {
  const iso = /\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/.exec(text)
  const dmy = /\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2}|\d{2})\b/.exec(text)
  const [year, month, day] = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3].padStart(4, '20'), dmy[2], dmy[1]] : []
  if (!year || !month || !day) return null

  // Misread digits give dates like 45/19/2026, which do not survive the round trip.
  const date = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  const parsed = new Date(`${date}T00:00:00.000Z`)
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date || date > latestLogDate() ? null : date
}

/** Today, wherever in the world it is latest. */
function latestLogDate() {
  return new Date(Date.now() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** Pump receipts print "Volume: 35.50 L", "Qty (Ltrs) 12.90" or "20 Ltr". A rate such as "89.62 /L" is not a quantity. */
function extractLitres(text: string, typed?: number) {
  const found = [
    ...text.matchAll(/\b(?:qty|quantity|vol(?:ume)?)\b[^\d\n]{0,16}(\d{1,4}(?:[.,]\d{1,3})?)/gi),
    ...text.matchAll(/\b(\d{1,4}(?:[.,]\d{1,3})?)\s*(?:l|lt|ltrs?|lit(?:re|er)s?)\b/gi),
  ].map(match => Number(match[1].replace(',', '.'))).filter(value => value > 0)

  return typed == null
    ? found[0] ?? null
    : found.sort((left, right) => Math.abs(left - typed) - Math.abs(right - typed))[0] ?? null
}

export async function parseFuelReceiptOcr(params: {
  file: Express.Multer.File
  manualCost?: number
  manualLiters?: number
}) {
  try {
    const result = await runReceiptOcr(params.file, {
      manualAmount: params.manualCost,
    })
    const extractedAmount = result.extractedAmount > 0 ? result.extractedAmount : null
    const extractedLiters = extractLitres(result.text, params.manualLiters)
    const extractedDate = extractReceiptDate(result.text)
    const readable = Boolean(result.success && (extractedAmount != null || extractedLiters != null))
    const amountMismatch =
      params.manualCost != null &&
      extractedAmount != null &&
      Math.abs(extractedAmount - params.manualCost) > Math.max(1, params.manualCost * RECEIPT_OCR_TOLERANCE_RATIO)
    const litersMismatch =
      params.manualLiters != null &&
      extractedLiters != null &&
      Math.abs(extractedLiters - params.manualLiters) > Math.max(0.5, params.manualLiters * RECEIPT_OCR_TOLERANCE_RATIO)

    return {
      amount: extractedAmount,
      liters: extractedLiters,
      date: extractedDate,
      confidence: result.success ? 0.82 : 0,
      rawSnippet: result.previewText,
      status: !readable ? ('unreadable' as const) : amountMismatch || litersMismatch ? ('mismatch' as const) : ('verified' as const),
    }
  } catch {
    return {
      amount: null,
      liters: null,
      date: null,
      confidence: 0,
      rawSnippet: 'Receipt text unreadable — proceed with manual audit.',
      status: 'unreadable' as const,
    }
  }
}

export async function createFuelLog(params: {
  body: FuelCreateBodyInput
  actorUserId: string
  isDriver: boolean
  files?: UploadedFiles
}): Promise<FuelLogRecord> {
  const vehicle = await ensureVehicle(params.body.projectId, params.body.vehicleId)
  if (params.isDriver && vehicle.assigned_driver_user_id && String(vehicle.assigned_driver_user_id) !== params.actorUserId) {
    throw new HttpError(403, 'Drivers can only log fuel for their assigned vehicle.')
  }

  const receiptImage = params.files?.receiptImage?.[0]
  const odometerImage = params.files?.odometerImage?.[0]
  if (!receiptImage) {
    throw new HttpError(400, 'Fuel receipt image is required.')
  }

  const receiptHash = createHash('sha256')
    .update(receiptImage.buffer ? runtimeBuffer.from(receiptImage.buffer).toString('base64') : `${receiptImage.originalname}:${receiptImage.size}`)
    .digest('hex')
  const logDate = params.body.logDate ?? new Date().toISOString().slice(0, 10)
  if (logDate > latestLogDate()) {
    throw new HttpError(400, 'The fill date cannot be in the future.')
  }

  if (params.body.tripId) {
    const { data: trip, error: tripError } = await adminClient
      .from('trips')
      .select('vehicle_id')
      .eq('project_id', params.body.projectId)
      .eq('id', params.body.tripId)
      .maybeSingle()
    if (tripError) throw tripError
    if (trip?.vehicle_id !== params.body.vehicleId) {
      throw new HttpError(400, 'The linked trip was made with a different vehicle.')
    }
  }

  const effectiveOdometer = params.body.odometerReading ?? params.body.odometerKm ?? null
  const vehicleMeta = (vehicle.metadata as Record<string, unknown> | null) ?? {}
  // The vehicle holds the last reading. A captain can correct it there, so an old mistyped log must not outvote it.
  const prevOdometer = Number(vehicle.last_odometer ?? 0) || Number(vehicleMeta.lastOdometer ?? 0) || 0

  // Mileage runs from fill to fill. Trips move the last reading too, so that one says nothing about fuel used.
  const { data: previousFills, error: previousFillsError } = effectiveOdometer != null
    ? await adminClient
        .from('fuel_logs')
        .select('odometer_km')
        .eq('project_id', params.body.projectId)
        .eq('vehicle_id', params.body.vehicleId)
        .lte('odometer_km', effectiveOdometer)
        .order('odometer_km', { ascending: false })
        .limit(1)
    : { data: [], error: null }
  if (previousFillsError) throw previousFillsError
  const previousFillKm = Number((previousFills as Array<Record<string, unknown>> | null)?.[0]?.odometer_km ?? 0) || 0

  if (effectiveOdometer != null && prevOdometer > 0 && effectiveOdometer < prevOdometer) {
    throw new HttpError(
      400,
      `Odometer reading (${effectiveOdometer} km) cannot be lower than previous recorded odometer (${prevOdometer} km).`,
    )
  }

  const calculatedMileage =
    effectiveOdometer != null && previousFillKm > 0 && effectiveOdometer > previousFillKm
      // Capped at what the column holds, which one extra digit on the odometer exceeds.
      ? Math.min(9999.99, Number(((effectiveOdometer - previousFillKm) / params.body.liters).toFixed(2)))
      : null

  const anomalyFlags: string[] = []
  if (calculatedMileage != null && (calculatedMileage < 3 || calculatedMileage > 35)) {
    anomalyFlags.push('IMPOSSIBLE_MILEAGE')
  }

  // SHA-256 hash & same-day/amount duplicate detection
  const duplicateChecks = await Promise.allSettled([
    adminClient
      .from('fuel_logs')
      .select('id')
      .eq('project_id', params.body.projectId)
      .eq('receipt_hash', receiptHash)
      .limit(1),
    params.body.cost != null
      ? adminClient
          .from('fuel_logs')
          .select('id')
          .eq('project_id', params.body.projectId)
          .eq('vehicle_id', params.body.vehicleId)
          .eq('log_date', logDate)
          .eq('cost_amount', params.body.cost)
          .limit(1)
      : Promise.resolve({ data: [], error: null }),
  ])

  const hashDup =
    duplicateChecks[0].status === 'fulfilled' &&
    !duplicateChecks[0].value.error &&
    Array.isArray(duplicateChecks[0].value.data) &&
    duplicateChecks[0].value.data.length > 0
  const comboDup =
    duplicateChecks[1].status === 'fulfilled' &&
    !duplicateChecks[1].value.error &&
    Array.isArray(duplicateChecks[1].value.data) &&
    duplicateChecks[1].value.data.length > 0

  if (hashDup || comboDup) {
    anomalyFlags.push('DUPLICATE_RECEIPT')
  }

  let parsedOcrJson: Record<string, unknown> | null = null
  if (params.body.ocrExtractedJson) {
    try {
      const candidate = JSON.parse(params.body.ocrExtractedJson) as unknown
      if (isObject(candidate)) parsedOcrJson = candidate
    } catch {
      parsedOcrJson = null
    }
  }

  const ocrStatus: FuelLogRecord['ocrStatus'] = params.body.ocrStatus ?? 'pending'
  if (ocrStatus === 'mismatch') {
    anomalyFlags.push('OCR_MISMATCH')
  }

  const [receiptFile, odometerFile] = await Promise.all([
    storeFile(params.body.projectId, 'transport/fuel', receiptImage),
    odometerImage
      ? storeFile(params.body.projectId, 'transport/fuel', odometerImage)
      : Promise.resolve(null),
  ])
  const receiptFilePath = receiptFile.storagePath
  const odometerImagePath = odometerFile ? odometerFile.storagePath : null
  const hasCriticalAnomaly = anomalyFlags.includes('DUPLICATE_RECEIPT') || anomalyFlags.includes('IMPOSSIBLE_MILEAGE')

  const baseInsertPayload = {
    project_id: params.body.projectId,
    vehicle_id: params.body.vehicleId,
    trip_id: params.body.tripId ?? null,
    logged_by: params.actorUserId,
    log_date: logDate,
    fuel_type: params.body.fuelType,
    litres: params.body.liters,
    odometer_km: effectiveOdometer,
    expected_mileage: params.body.expectedMileage ?? null,
    actual_mileage: calculatedMileage,
    cost_amount: params.body.cost ?? null,
    currency_code: params.body.currencyCode ?? await projectCurrency(params.body.projectId),
    audit_status: hasCriticalAnomaly || ocrStatus === 'mismatch' ? 'mismatch' : ocrStatus === 'verified' ? 'verified' : 'pending',
    fraud_status: anomalyFlags.includes('DUPLICATE_RECEIPT') ? 'FRAUD' : hasCriticalAnomaly ? 'SUSPICIOUS' : 'NORMAL',
    fraud_score: anomalyFlags.includes('DUPLICATE_RECEIPT') ? 90 : anomalyFlags.length > 0 ? 60 : 0,
    fraud_reason: anomalyFlags.length > 0 ? anomalyFlags.join(', ') : null,
    notes: params.body.notes ?? null,
    receipt_file_path: receiptFilePath,
    odometer_image_path: odometerImagePath,
    metadata: {
      ocrStatus,
      receiptHash,
      ocrExtractedJson: parsedOcrJson,
      anomalyFlags,
      calculatedMileage,
    },
  }

  let { data, error } = await adminClient
    .from('fuel_logs')
    .insert({
      ...baseInsertPayload,
      receipt_hash: receiptHash,
      ocr_extracted_json: parsedOcrJson,
      ocr_status: ocrStatus,
      odometer_reading: effectiveOdometer,
      calculated_mileage: calculatedMileage,
      anomaly_flags: anomalyFlags,
    })
    .select('*')
    .single()

  if (error && String(error.message ?? '').toLowerCase().includes('receipt_hash')) {
    const retry = await adminClient
      .from('fuel_logs')
      .insert(baseInsertPayload)
      .select('*')
      .single()
    data = retry.data
    error = retry.error
  }

  if (error) {
    throw error
  }

  if (!data) {
    throw new HttpError(500, 'Fuel log was created but no record was returned.')
  }

  if (effectiveOdometer != null && effectiveOdometer > prevOdometer) {
    const odoUpdate = await adminClient
      .from('vehicles')
      .update({
        last_odometer: Math.floor(effectiveOdometer),
        metadata: { ...vehicleMeta, lastOdometer: Math.floor(effectiveOdometer) },
      })
      .eq('id', params.body.vehicleId)
      .eq('project_id', params.body.projectId)

    if (odoUpdate.error && String(odoUpdate.error.message ?? '').toLowerCase().includes('last_odometer')) {
      await adminClient
        .from('vehicles')
        .update({ metadata: { ...vehicleMeta, lastOdometer: Math.floor(effectiveOdometer) } })
        .eq('id', params.body.vehicleId)
        .eq('project_id', params.body.projectId)
    }
  }

  const record = await fetchFuelLogById(String((data as Record<string, unknown>).id), params.body.projectId)
  if (!record) {
    throw new HttpError(500, 'Fuel log was created but could not be loaded.')
  }

  await insertReceiptRecord({
    projectId: record.projectId,
    fuelLogId: record.id,
    uploadedBy: params.actorUserId,
    receiptPath: receiptFilePath,
    receiptFile: receiptImage,
    totalAmount: record.cost ?? undefined,
  })

  if (anomalyFlags.includes('DUPLICATE_RECEIPT')) {
    await createTransportAlert({
      projectId: record.projectId,
      vehicleId: record.vehicleId,
      fuelLogId: record.id,
      tripId: record.tripId,
      requestedBy: params.actorUserId,
      severity: 'critical',
      alertType: 'DUPLICATE_RECEIPT',
      title: 'Duplicate fuel receipt detected',
      message: 'This receipt matches a previously submitted receipt image hash or same-day vehicle fuel entry.',
      metadata: { receiptHash, anomalyFlags },
    })
  }

  if (anomalyFlags.includes('IMPOSSIBLE_MILEAGE')) {
    await createTransportAlert({
      projectId: record.projectId,
      vehicleId: record.vehicleId,
      fuelLogId: record.id,
      tripId: record.tripId,
      requestedBy: params.actorUserId,
      severity: 'warning',
      alertType: 'IMPOSSIBLE_MILEAGE',
      title: 'Abnormal fuel mileage detected',
      message: `Computed ${calculatedMileage} km/L sits outside expected commercial bounds (3–35 km/L).`,
      metadata: { calculatedMileage, previousFillKm, effectiveOdometer },
    })
  }

  emitTransportEvent('fuel_logged', {
    projectId: record.projectId,
    entityId: record.id,
    type: 'fuel_logged',
    data: record,
  }, record.loggedBy)

  // One after the other: the verdict needs to know what the receipt says.
  void runFuelOcrValidation({
    record,
    receiptImage,
    odometerImage,
    manualCost: params.body.cost ?? null,
    manualLiters: params.body.liters ?? null,
    manualOdometerKm: effectiveOdometer,
  }).catch(ocrErr => {
    console.warn('[transport][fuel][ocr] async validation failed', {
      projectId: record.projectId,
      fuelLogId: record.id,
      error: ocrErr instanceof Error ? ocrErr.message : ocrErr,
    })
  }).then(() => runFraudEvaluation(record)).then(() => {
    // The screen showed the log as pending; now there is a result.
    emitTransportEvent('fuel_logged', {
      projectId: record.projectId,
      entityId: record.id,
      type: 'fuel_checked',
      data: { id: record.id },
    }, record.loggedBy)
  })
  return record
}

export async function reviewFuelLog(fuelLogId: string, input: FuelReviewInput, actorUserId: string): Promise<FuelLogRecord> {
  const decision = input.status ?? input.auditStatus ?? input.ocrStatus ?? 'verified'
  const nextAuditStatus: FuelLogRecord['auditStatus'] =
    decision === 'verified' || decision === 'overridden' ? 'verified' : 'mismatch'
  const nextOcrStatus: FuelLogRecord['ocrStatus'] =
    input.ocrStatus ?? (decision === 'overridden' ? 'overridden' : decision === 'fraud' ? 'mismatch' : decision === 'verified' ? 'verified' : 'mismatch')
  const nextFraudStatus: FuelLogRecord['fraudStatus'] =
    decision === 'fraud' ? 'FRAUD' : decision === 'overridden' || decision === 'verified' ? 'NORMAL' : 'SUSPICIOUS'

  const existing = await fetchFuelLogById(fuelLogId, input.projectId)
  if (!existing) {
    throw new HttpError(404, 'Fuel log not found.')
  }

  const nextMeta = {
    ...existing.metadata,
    ocrStatus: nextOcrStatus,
    reviewDecision: decision,
  }

  let { error } = await adminClient
    .from('fuel_logs')
    .update({
      audit_status: nextAuditStatus,
      ocr_status: nextOcrStatus,
      fraud_status: nextFraudStatus,
      reviewed_by: actorUserId,
      reviewed_at: new Date().toISOString(),
      approval_note: input.approvalNote ?? null,
      metadata: nextMeta,
    })
    .eq('id', fuelLogId)
    .eq('project_id', input.projectId)

  if (error && String(error.message ?? '').toLowerCase().includes('ocr_status')) {
    const retry = await adminClient
      .from('fuel_logs')
      .update({
        audit_status: nextAuditStatus,
        fraud_status: nextFraudStatus,
        reviewed_by: actorUserId,
        reviewed_at: new Date().toISOString(),
        approval_note: input.approvalNote ?? null,
        metadata: nextMeta,
      })
      .eq('id', fuelLogId)
      .eq('project_id', input.projectId)
    error = retry.error
  }

  if (error) {
    throw error
  }

  await settleFuelLogFollowUps({
    projectId: input.projectId,
    fuelLogId,
    reviewerId: actorUserId,
    decision: nextAuditStatus === 'verified' ? 'approved' : 'rejected',
    reason: input.approvalNote ?? null,
  })

  const record = await fetchFuelLogById(fuelLogId, input.projectId)
  if (!record) {
    throw new HttpError(404, 'Fuel log not found.')
  }

  emitTransportEvent('fuel_logged', {
    projectId: record.projectId,
    entityId: record.id,
    type: 'fuel_reviewed',
    data: record,
  }, record.loggedBy)

  return record
}
