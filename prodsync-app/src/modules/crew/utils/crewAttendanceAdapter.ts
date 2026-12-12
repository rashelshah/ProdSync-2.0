import type { CrewAttendanceHistoryItem, CrewMember, CrewProjectLocation, WagePayout } from '@/types'

export type ShiftAnomalyType =
  | 'Outside Radius'
  | 'GPS Jump'
  | 'Missed Check-Out'
  | 'Clock Mismatch'
  | 'Pending Sync'

export interface CrewShiftRulesConfig {
  shiftCutoffTime: string // HH:mm in 24h local time, e.g. '18:00'
  otMultiplier: number // e.g. 1.5
  gpsAccuracyThresholdMeters: number // e.g. 75
  requireLiveSelfie: boolean
  requireDailyPin: boolean
  dailyPinCode: string
  dailyPinDate: string
  dailyPinUpdatedAt: string
}

export interface AttendanceProofRecord {
  attendanceId: string
  userId: string
  projectId: string
  dateKey: string
  distanceMeters: number | null
  accuracyMeters: number | null
  insideRadius: boolean | null
  selfieDataUrl: string | null
  pinVerified: boolean
  clockSkewSeconds: number | null
  offlineQueuedAt: string | null
  syncedAt: string | null
  anomalies: ShiftAnomalyType[]
  resolutionStatus?: 'resolved' | 'adjusted' | null
  adjustedOutTime?: string | null
  resolutionNote?: string | null
  resolvedByName?: string | null
  resolvedAt?: string | null
}

export interface OfflinePunchItem {
  id: string
  projectId: string
  userId: string
  action: 'check_in' | 'check_out'
  lat: number
  lng: number
  accuracy: number | null
  timestamp: string
  distanceMeters: number | null
  selfieDataUrl: string | null
  pinVerified: boolean
  createdAt: string
  lastError?: string | null
}

export interface BattaResolutionRecord {
  payoutId: string
  status: 'rejected' | 'settled'
  reason?: string
  paymentMethod?: 'UPI' | 'CASH' | 'BANK'
  paymentReference?: string
  updatedByName?: string
  updatedAt: string
}

export interface ManualWrapRecord {
  userId: string
  dateKey: string
  wrappedAt: string
  wrappedByName?: string
}

export type AttendanceViewMode = 'shoot_day' | 'crew_member' | 'muster_grid'

export interface EnrichedHistoryItem extends CrewAttendanceHistoryItem {
  dateKey: string
  distanceMeters: number | null
  accuracyMeters: number | null
  selfieDataUrl: string | null
  pinVerified: boolean
  offlinePending: boolean
  anomalies: ShiftAnomalyType[]
  verificationState: 'Verified' | 'Flagged' | 'Offline Sync'
  resolutionStatus: 'resolved' | 'adjusted' | null
  adjustedOutTime: string | null
  estimatedBasePay: number
  estimatedOtPay: number
  estimatedTotalPay: number
  dailyRateUsed: number
}

const DEFAULT_PIN_SEED = '4829'

function todayKey() {
  return new Date().toISOString().slice(0, 10)
}

function generateFourDigitPin() {
  return String(Math.floor(1000 + Math.random() * 9000))
}

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function safeWriteJson<T>(key: string, value: T) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // ignore storage quota errors
  }
}

export function calculateHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const earthRadiusM = 6_371_000
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return Math.round(earthRadiusM * c)
}

export function getShiftRulesKey(projectId: string) {
  return `prodsync.crew.rules.${projectId}`
}

export function loadCrewShiftRules(projectId: string | null): CrewShiftRulesConfig {
  const today = todayKey()
  const defaults: CrewShiftRulesConfig = {
    shiftCutoffTime: '18:00',
    otMultiplier: 1.5,
    gpsAccuracyThresholdMeters: 75,
    requireLiveSelfie: false,
    requireDailyPin: false,
    dailyPinCode: DEFAULT_PIN_SEED,
    dailyPinDate: today,
    dailyPinUpdatedAt: new Date().toISOString(),
  }
  if (!projectId) return defaults

  const saved = safeReadJson<Partial<CrewShiftRulesConfig>>(getShiftRulesKey(projectId), {})
  const needsDailyRotate = saved.dailyPinDate && saved.dailyPinDate !== today
  const next: CrewShiftRulesConfig = {
    ...defaults,
    ...saved,
    dailyPinCode: needsDailyRotate
      ? generateFourDigitPin()
      : saved.dailyPinCode && /^\d{4}$/.test(saved.dailyPinCode)
        ? saved.dailyPinCode
        : defaults.dailyPinCode,
    dailyPinDate: today,
    dailyPinUpdatedAt: needsDailyRotate ? new Date().toISOString() : saved.dailyPinUpdatedAt ?? defaults.dailyPinUpdatedAt,
  }
  if (needsDailyRotate) {
    safeWriteJson(getShiftRulesKey(projectId), next)
  }
  return next
}

export function saveCrewShiftRules(projectId: string, config: CrewShiftRulesConfig) {
  safeWriteJson(getShiftRulesKey(projectId), config)
  return config
}

export function regenerateDailySetPin(projectId: string): CrewShiftRulesConfig {
  const current = loadCrewShiftRules(projectId)
  const next: CrewShiftRulesConfig = {
    ...current,
    dailyPinCode: generateFourDigitPin(),
    dailyPinDate: todayKey(),
    dailyPinUpdatedAt: new Date().toISOString(),
  }
  saveCrewShiftRules(projectId, next)
  return next
}

export function buildSetQrPayload(projectId: string, pin: string, dateKey = todayKey()) {
  return `PRODSYNC-SET:${projectId}:${dateKey}:${pin}`
}

// Local Proof Store
function getProofStoreKey(projectId: string) {
  return `prodsync.crew.proofs.${projectId}`
}

export function loadAttendanceProofMap(projectId: string | null): Record<string, AttendanceProofRecord> {
  if (!projectId) return {}
  return safeReadJson<Record<string, AttendanceProofRecord>>(getProofStoreKey(projectId), {})
}

export function saveAttendanceProof(projectId: string, proof: AttendanceProofRecord) {
  const map = loadAttendanceProofMap(projectId)
  const keys = [proof.attendanceId, `${proof.userId}:${proof.dateKey}`].filter(Boolean)
  for (const key of keys) {
    map[key] = proof
  }
  safeWriteJson(getProofStoreKey(projectId), map)
}

export function resolveAttendanceProof(
  projectId: string,
  attendanceId: string,
  userId: string,
  dateKey: string,
): AttendanceProofRecord | null {
  const map = loadAttendanceProofMap(projectId)
  return map[attendanceId] ?? map[`${userId}:${dateKey}`] ?? null
}

// Offline Queue
function getOfflineQueueKey(projectId: string, userId?: string | null) {
  return `prodsync.crew.offline_queue.${projectId}.${userId ?? 'anon'}`
}

export function loadOfflinePunchQueue(projectId: string | null, userId?: string | null): OfflinePunchItem[] {
  if (!projectId) return []
  return safeReadJson<OfflinePunchItem[]>(getOfflineQueueKey(projectId, userId), [])
}

export function saveOfflinePunchQueue(projectId: string, userId: string | null | undefined, queue: OfflinePunchItem[]) {
  safeWriteJson(getOfflineQueueKey(projectId, userId), queue)
}

// Batta Resolutions & Settlement References
function getBattaResolutionKey(projectId: string) {
  return `prodsync.crew.batta_resolutions.${projectId}`
}

export function loadBattaResolutions(projectId: string | null): Record<string, BattaResolutionRecord> {
  if (!projectId) return {}
  return safeReadJson<Record<string, BattaResolutionRecord>>(getBattaResolutionKey(projectId), {})
}

export function saveBattaResolution(projectId: string, record: BattaResolutionRecord) {
  const current = loadBattaResolutions(projectId)
  current[record.payoutId] = record
  safeWriteJson(getBattaResolutionKey(projectId), current)
}

// Manual Wrap Overrides (for Bulk Mark Wrap / Individual Pack-up)
function getManualWrapKey(projectId: string) {
  return `prodsync.crew.manual_wrap.${projectId}`
}

export function loadManualWraps(projectId: string | null): Record<string, ManualWrapRecord> {
  if (!projectId) return {}
  return safeReadJson<Record<string, ManualWrapRecord>>(getManualWrapKey(projectId), {})
}

export function saveManualWraps(projectId: string, records: ManualWrapRecord[]) {
  const current = loadManualWraps(projectId)
  for (const r of records) {
    current[`${r.userId}:${r.dateKey}`] = r
  }
  safeWriteJson(getManualWrapKey(projectId), current)
}

export function parseCutoffMinutes(cutoffTime: string): number {
  const [hStr, mStr] = cutoffTime.split(':')
  const h = Number(hStr)
  const m = Number(mStr)
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 18 * 60
  return Math.max(0, Math.min(23, h)) * 60 + Math.max(0, Math.min(59, m))
}

export function getOtCountdownLabel(cutoffTime: string, now = new Date()): {
  inOt: boolean
  label: string
} {
  const cutoffMinutes = parseCutoffMinutes(cutoffTime)
  const currentMinutes = now.getHours() * 60 + now.getMinutes()
  const diff = currentMinutes - cutoffMinutes

  if (diff >= 0) {
    const h = Math.floor(diff / 60)
    const m = diff % 60
    return {
      inOt: true,
      label: `In OT · +${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`,
    }
  }

  const remaining = Math.abs(diff)
  const h = Math.floor(remaining / 60)
  const m = remaining % 60
  const cutoffHour = Math.floor(cutoffMinutes / 60)
  const cutoffMin = cutoffMinutes % 60
  const ampm = cutoffHour >= 12 ? 'PM' : 'AM'
  const hour12 = cutoffHour % 12 === 0 ? 12 : cutoffHour % 12
  const formattedCutoff = `${hour12}:${String(cutoffMin).padStart(2, '0')} ${ampm}`

  return {
    inOt: false,
    label: `Regular shift until ${formattedCutoff} (${h}h ${m}m left)`,
  }
}

export function formatDurationSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const minutes = Math.floor((safe % 3600) / 60)
  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m`
}

export function detectRowAnomalies(params: {
  distanceMeters: number | null
  radiusMeters: number | null
  geoVerified: boolean
  checkInTime: string | null
  checkOutTime: string | null
  offlineQueuedAt: string | null
  clockSkewSeconds: number | null
  state: 'not_checked_in' | 'checked_in' | 'checked_out'
}): ShiftAnomalyType[] {
  const anomalies: ShiftAnomalyType[] = []
  if (params.offlineQueuedAt) {
    anomalies.push('Pending Sync')
  }
  if (!params.geoVerified || (params.distanceMeters !== null && params.radiusMeters !== null && params.distanceMeters > params.radiusMeters)) {
    anomalies.push('Outside Radius')
  }
  if (params.clockSkewSeconds !== null && Math.abs(params.clockSkewSeconds) > 120) {
    anomalies.push('Clock Mismatch')
  }
  if (params.state === 'checked_in' && !params.checkOutTime && params.checkInTime) {
    const startMs = new Date(params.checkInTime).getTime()
    if (Number.isFinite(startMs) && (Date.now() - startMs) / 3_600_000 > 16) {
      anomalies.push('Missed Check-Out')
    }
  }
  return anomalies
}

export function enrichAttendanceHistory(params: {
  projectId: string
  records: CrewAttendanceHistoryItem[]
  projectLocation: CrewProjectLocation | null
  shiftRules: CrewShiftRulesConfig
  crewRatesByUserId?: Map<string, number>
}): EnrichedHistoryItem[] {
  const proofMap = loadAttendanceProofMap(params.projectId)

  return params.records.map((item) => {
    const dateKey = (item.checkInTime ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10)
    const userId = item.userId ?? 'self'
    const proof = proofMap[item.id] ?? proofMap[`${userId}:${dateKey}`] ?? null

    let distanceMeters: number | null = proof?.distanceMeters ?? null
    if (distanceMeters === null && item.location && params.projectLocation) {
      distanceMeters = calculateHaversineMeters(
        item.location.lat,
        item.location.lng,
        params.projectLocation.latitude,
        params.projectLocation.longitude,
      )
    }

    const accuracyMeters = proof?.accuracyMeters ?? item.location?.accuracy ?? null
    const anomalies = proof?.anomalies?.length
      ? proof.anomalies
      : detectRowAnomalies({
          distanceMeters,
          radiusMeters: params.projectLocation?.radiusMeters ?? null,
          geoVerified: item.geoVerified,
          checkInTime: item.checkInTime,
          checkOutTime: item.checkOutTime,
          offlineQueuedAt: proof?.offlineQueuedAt ?? null,
          clockSkewSeconds: proof?.clockSkewSeconds ?? null,
          state: item.state,
        })

    const resolved = proof?.resolutionStatus ?? null
    const effectiveAnomalies = resolved ? [] : anomalies

    const verificationState: EnrichedHistoryItem['verificationState'] = proof?.offlineQueuedAt && !proof.syncedAt
      ? 'Offline Sync'
      : effectiveAnomalies.length > 0
        ? 'Flagged'
        : 'Verified'

    const dailyRateUsed = params.crewRatesByUserId?.get(userId) ?? 2500
    const hourlyRate = dailyRateUsed / 10
    const otHours = (item.otMinutes ?? 0) / 60
    const estimatedOtPay = Math.round(otHours * hourlyRate * params.shiftRules.otMultiplier)
    const estimatedBasePay = item.durationMinutes > 0 ? dailyRateUsed : 0
    const estimatedTotalPay = estimatedBasePay + estimatedOtPay

    return {
      ...item,
      dateKey,
      distanceMeters,
      accuracyMeters,
      selfieDataUrl: proof?.selfieDataUrl ?? null,
      pinVerified: Boolean(proof?.pinVerified),
      offlinePending: Boolean(proof?.offlineQueuedAt && !proof.syncedAt),
      anomalies: effectiveAnomalies,
      verificationState,
      resolutionStatus: resolved,
      adjustedOutTime: proof?.adjustedOutTime ?? null,
      estimatedBasePay,
      estimatedOtPay,
      estimatedTotalPay,
      dailyRateUsed,
    }
  })
}

export function buildCrewPayrollRows(params: {
  crew: CrewMember[]
  history: EnrichedHistoryItem[]
  payouts: WagePayout[]
  battaResolutions: Record<string, BattaResolutionRecord>
  shiftRules: CrewShiftRulesConfig
}) {
  const byUser = new Map<
    string,
    {
      userId: string
      name: string
      role: string
      department: string
      daysWorked: number
      totalMinutes: number
      otMinutes: number
      basePay: number
      otPay: number
      battaRequested: number
      battaPaid: number
      flaggedCount: number
      verifiedCount: number
      payoutIds: string[]
      settlementStatus: 'Settled' | 'Pending Batta' | 'Ready to Settle'
    }
  >()

  const getOrCreate = (userId: string, name: string, role: string, department: string) => {
    const existing = byUser.get(userId)
    if (existing) return existing
    const next = {
      userId,
      name,
      role,
      department,
      daysWorked: 0,
      totalMinutes: 0,
      otMinutes: 0,
      basePay: 0,
      otPay: 0,
      battaRequested: 0,
      battaPaid: 0,
      flaggedCount: 0,
      verifiedCount: 0,
      payoutIds: [] as string[],
      settlementStatus: 'Ready to Settle' as const,
    }
    byUser.set(userId, next)
    return next
  }

  for (const row of params.history) {
    const userId = row.userId ?? row.id
    const entry = getOrCreate(
      userId,
      row.name ?? 'Crew Member',
      row.role ?? 'Crew Member',
      row.department ?? 'Production',
    )
    entry.daysWorked += 1
    entry.totalMinutes += row.durationMinutes
    entry.otMinutes += row.otMinutes
    entry.basePay += row.estimatedBasePay
    entry.otPay += row.estimatedOtPay
    if (row.verificationState === 'Flagged') {
      entry.flaggedCount += 1
    } else {
      entry.verifiedCount += 1
    }
  }

  for (const member of params.crew) {
    const memberUserId = member.userId ?? member.attendanceId ?? member.id
    const otMin = member.otMinutes ?? 0
    const entry = getOrCreate(memberUserId, member.name, member.role, member.department)
    if (entry.daysWorked === 0) {
      entry.daysWorked = 1
      entry.totalMinutes = Math.round(member.shiftHours * 60)
      entry.otMinutes = otMin
      entry.basePay = 2500
      entry.otPay = Math.round((otMin / 60) * (2500 / 10) * params.shiftRules.otMultiplier)
      if (member.geoVerified) entry.verifiedCount += 1
      else entry.flaggedCount += 1
    }
  }

  for (const payout of params.payouts) {
    const resolution = params.battaResolutions[payout.id]
    if (resolution?.status === 'rejected' || payout.status === 'rejected') continue

    const target = Array.from(byUser.values()).find(
      (item) =>
        item.name.toLowerCase() === payout.crewName.toLowerCase() ||
        item.userId === payout.crewMemberId,
    )
    if (!target) continue

    target.payoutIds.push(payout.id)
    if (payout.status === 'paid' || resolution?.status === 'settled') {
      target.battaPaid += payout.amount
    } else {
      target.battaRequested += payout.amount
    }
  }

  return Array.from(byUser.values())
    .map((entry) => {
      const netPayable = entry.basePay + entry.otPay + entry.battaRequested
      const settlementStatus: 'Settled' | 'Pending Batta' | 'Ready to Settle' =
        entry.battaRequested > 0
          ? 'Pending Batta'
          : entry.battaPaid > 0
            ? 'Settled'
            : 'Ready to Settle'
      return {
        ...entry,
        netPayable,
        settlementStatus,
      }
    })
    .sort((a, b) => b.netPayable - a.netPayable)
}

function escapeCsvCell(value: string | number | null | undefined) {
  const str = value == null ? '' : String(value)
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function downloadCsvFile(filename: string, headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  if (typeof window === 'undefined') return
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ]
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  const url = window.URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.URL.revokeObjectURL(url)
}
