/** One made-up production, shared by every demo on the landing page. Nothing here is fetched or saved. */
import type { CameraAssetLog, CameraRequest } from '@/modules/camera/types'
import type { CrewShiftRulesConfig, EnrichedHistoryItem } from '@/modules/crew/utils/crewAttendanceAdapter'
import type { LocationDashboardRecord } from '@/modules/locations/types'
import type { CrewPlanningDepartment } from '@/modules/projects/planningTemplates'
import type { FuelLogUI, LiveTrackingMeta, LiveVehicleLocation, TripUI, Vehicle } from '@/modules/transport/types'
import type { ActivityEvent, AlertItem, ApprovalRequest, CrewMember, DashboardKpis, ProjectRecord, ReportBurnChartPoint, ReportDepartmentRow, WagePayout } from '@/types'
import { formatCurrency } from '@/utils'

const projectId = ''
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

/* ---------- crew ---------- */

export const SHIFT_RULES: CrewShiftRulesConfig = {
  shiftCutoffTime: '18:00', otMultiplier: 1.5, gpsAccuracyThresholdMeters: 75,
  requireLiveSelfie: false, requireDailyPin: true, dailyPinCode: '', dailyPinDate: '', dailyPinUpdatedAt: '',
}

const DAY_RATE = 2500
const ROLL: [name: string, role: string, department: string, inAt: string, outAt: string | null, hours: number, ot: number, metres: number, flag?: 'GPS Jump'][] = [
  ['Meena Krishnan', 'Focus Puller', 'Camera', '05:52', null, 11.5, 90, 18],
  ['Arjun Das', 'Gaffer', 'Lighting', '05:58', null, 11.4, 84, 42],
  ['Ravi Kumar', 'Driver', 'Transport', '05:20', '16:05', 10.8, 45, 27],
  ['Divya Nair', 'Costume Assistant', 'Wardrobe', '06:31', null, 10.1, 0, 164, 'GPS Jump'],
  ['Karthik Subramanian', 'Set Dresser', 'Art', '06:12', '16:20', 10.1, 0, 35],
  ['Farah Sheikh', 'Makeup Artist', 'Makeup', '06:05', null, 10.4, 0, 22],
]

export const CREW: CrewMember[] = ROLL.map(([name, role, department, checkInTime, checkOutTime, shiftHours, otMinutes, , flag], index) => ({
  id: `crew-${index}`, attendanceId: `att-${index}`, userId: `user-${index}`,
  name, role, department, checkInTime, checkOutTime: checkOutTime ?? undefined, shiftHours, otMinutes,
  verification: 'gps', status: otMinutes > 0 ? 'ot' : 'active', geoVerified: !flag,
  state: checkOutTime ? 'checked_out' : 'checked_in',
}))

export const CREW_HISTORY: EnrichedHistoryItem[] = CREW.map((member, index) => {
  const [metres, flag] = ROLL[index].slice(7) as [number, 'GPS Jump'?]
  const otMinutes = member.otMinutes ?? 0
  const otPay = Math.round((otMinutes / 60) * (DAY_RATE / 10) * SHIFT_RULES.otMultiplier)
  return {
    id: member.attendanceId!, userId: member.userId, name: member.name, role: member.role, department: member.department,
    state: member.state!, checkInTime: ago(member.shiftHours * 60), checkOutTime: null, shiftStatus: member.status,
    durationMinutes: member.shiftHours * 60, otMinutes, geoVerified: !flag, location: null, mapLink: null,
    dateKey: ago(0).slice(0, 10), distanceMeters: metres, accuracyMeters: 12, selfieDataUrl: null, pinVerified: true,
    offlinePending: false, anomalies: flag ? [flag] : [], verificationState: flag ? 'Flagged' : 'Verified',
    resolutionStatus: null, adjustedOutTime: null, estimatedBasePay: DAY_RATE, estimatedOtPay: otPay,
    estimatedTotalPay: DAY_RATE + otPay, dailyRateUsed: DAY_RATE,
  }
})

const payout = (id: string, index: number, amount: number, method: WagePayout['method'], status: WagePayout['status']): WagePayout => ({
  id, crewMemberId: `user-${index}`, crewName: ROLL[index][0], department: ROLL[index][2], amount, method, type: 'batta', status, timestamp: ago(60 + index * 35),
})
export const BATTA: WagePayout[] = [
  payout('batta-1', 2, 450, 'UPI', 'requested'),
  payout('batta-2', 1, 600, 'UPI', 'requested'),
  payout('batta-3', 4, 450, 'CASH', 'paid'),
]

/* ---------- transport ---------- */

const vehicle = (id: string, name: string, vehicleType: string, registrationNumber: string, assignedDriverName: string, status: Vehicle['status'], baseLocation: string): Vehicle => ({
  id, projectId, name, vehicleType, registrationNumber, assignedDriverName, status, baseLocation, capacity: null, assignedDriverUserId: null, gpsStatus: 'offline',
})
export const VEHICLES: Vehicle[] = [
  vehicle('v1', 'Camera Van', 'van', 'TN 09 CB 4471', 'Ravi Kumar', 'active', 'Thiruvanmiyur'),
  vehicle('v2', 'Generator Truck', 'truck', 'TN 22 AK 1180', 'Senthil Murugan', 'active', 'T. Nagar'),
  vehicle('v3', 'Cast Car', 'car', 'TN 07 DF 2093', 'Imran Ali', 'active', 'Egmore'),
  vehicle('v4', 'Art Tempo', 'tempo', 'TN 10 BR 7716', 'Joseph Raj', 'idle', 'Guindy'),
  vehicle('v5', 'Unit Bus', 'bus', 'TN 01 AN 5502', 'Mani Selvam', 'maintenance', 'Guindy'),
]

// Real Chennai roads, [lng, lat].
const ROUTES: [number, number][][] = [
  [[80.2594, 12.983], [80.2525, 12.9369], [80.2499, 12.9082], [80.2434, 12.875], [80.2409, 12.8477]],
  [[80.22, 13.0498], [80.2159, 13.0416], [80.2161, 13.0343], [80.2202, 13.0317], [80.2198, 13.0249], [80.2299, 13.0252], [80.2245, 13.0192], [80.2284, 13.0093], [80.2473, 13.0065], [80.2527, 12.9827], [80.2526, 12.9788], [80.2483, 12.9674], [80.2396, 12.946]],
  [[80.2502, 13.0601], [80.251, 13.059], [80.2482, 13.0587], [80.2491, 13.056], [80.2533, 13.0495], [80.2577, 13.0458], [80.269, 13.0446], [80.2798, 13.0434], [80.2773, 13.0336], [80.2786, 13.0332]],
]
const SPEEDS = [42, 31, 0]
export const LIVE_LOCATIONS: LiveVehicleLocation[] = ROUTES.map((route, index) => {
  const [longitude, latitude] = route[route.length - 1]
  const { id, name, vehicleType, registrationNumber, assignedDriverName } = VEHICLES[index]
  return {
    projectId, tripId: `trip-${id}`, vehicleId: id, vehicleName: name, vehicleType, registrationNumber, driverUserId: null, driverName: assignedDriverName,
    latitude, longitude, speedKph: SPEEDS[index], heading: 180, accuracyMeters: 9, capturedAt: ago(index), source: 'cache',
    gpsStatus: SPEEDS[index] ? 'live' : 'static', isActiveTrip: SPEEDS[index] > 0, previousLatitude: null, previousLongitude: null, previousCapturedAt: null,
    routeCoordinates: route, routeProvider: 'mapbox', updateIntervalMs: null, expectedNextUpdateAt: null, distanceRemainingKm: null,
    trackingMode: 'short_trip', movingStatus: SPEEDS[index] ? 'enroute' : 'arrived',
  }
})
/** OpenStreetMap only: the Mapbox path calls the API to check the map quota. */
export const LIVE_META: LiveTrackingMeta = { mapEnabled: false, provider: 'osm', mode: 'live', fallback: false }
export const TRIPS: TripUI[] = LIVE_LOCATIONS.filter(location => location.isActiveTrip).map(location => ({
  id: location.tripId, projectId, vehicleId: location.vehicleId, vehicleName: location.vehicleName, driverUserId: null, driverName: location.driverName,
  startTime: ago(46), endTime: null, startLocation: null, endLocation: null, startOdometerKm: null, endOdometerKm: null, distanceKm: 18,
  durationMinutes: 46, status: 'active', outstationFlag: false, abnormalityScore: 0, efficiencyFlag: 'normal', durationLabel: '46m',
}))

const fuel = (id: string, index: number, liters: number, cost: number, odometerKm: number, mileage: number, ocrStatus: FuelLogUI['ocrStatus'], anomalyFlags: string[] = []): FuelLogUI => ({
  id, projectId, vehicleId: VEHICLES[index].id, vehicleName: VEHICLES[index].name, tripId: null, loggedBy: '', loggedByName: VEHICLES[index].assignedDriverName,
  logDate: ago(index * 600 + 90), fuelType: 'diesel', liters, cost, expectedMileage: 11, actualMileage: mileage, calculatedMileage: mileage,
  auditStatus: ocrStatus === 'mismatch' ? 'mismatch' : 'verified', ocrStatus, anomalyFlags, fraudStatus: anomalyFlags.length ? 'SUSPICIOUS' : 'NORMAL', fraudScore: 0, fraudReason: null,
  odometerKm, receiptFilePath: null, receiptUrl: null, odometerUrl: null, odometerImagePath: null, efficiencyRating: 'good', variancePercent: 0,
})
export const FUEL_LOGS: FuelLogUI[] = [
  fuel('f1', 0, 42, 3906, 48210, 10.7, 'verified'),
  fuel('f2', 1, 65, 6045, 91342, 7, 'mismatch', ['IMPOSSIBLE_MILEAGE']),
  fuel('f3', 2, 28, 2604, 30118, 14.2, 'verified'),
  fuel('f4', 3, 35, 3255, 62077, 9.8, 'mismatch', ['DUPLICATE_RECEIPT']),
  fuel('f5', 4, 80, 7440, 120455, 5.1, 'overridden'),
]

/* ---------- approvals ---------- */

const request = (id: string, type: string, sourceModule: string, requestedBy: string, amountINR: number, minutes: number, priority: ApprovalRequest['priority'], workflowStatus: ApprovalRequest['workflowStatus'], description: string): ApprovalRequest => ({
  id, type, department: sourceModule, sourceModule, requestedBy, requestedByInitials: '', amountINR, timestamp: ago(minutes), status: 'pending', priority, workflowStatus, description,
  canAct: workflowStatus === 'pending_producer', canOverride: workflowStatus !== 'pending_producer',
})
export const APPROVALS: ApprovalRequest[] = [
  request('a1', 'Extra crane day', 'camera', 'Vikram Shah', 38000, 12, 'emergency', 'pending_producer', 'Rooftop sequence, scene 31'),
  request('a2', 'Generator hire', 'transport', 'Senthil Murugan', 14500, 34, 'high', 'pending_producer', '125 kVA, two nights'),
  request('a3', 'Kitchen set timber', 'art', 'Karthik Subramanian', 22400, 58, 'normal', 'pending_art_director', 'Quote attached'),
  request('a4', 'Anamorphic lens set', 'camera', 'Meena Krishnan', 27000, 95, 'normal', 'pending_dop', 'Three days from Monday'),
  request('a5', 'Saree alterations', 'wardrobe', 'Divya Nair', 6200, 140, 'normal', 'pending_producer', 'Scene 24 continuity'),
]

/* ---------- camera ---------- */

const gearRequest = (id: string, itemName: string, quantity: number, requestedByName: string, status: CameraRequest['status'], minutes: number, notes: string): CameraRequest => ({
  id, projectId, itemName, quantity, requestedById: null, requestedByName, department: 'camera', status, notes, createdAt: ago(minutes), updatedAt: null,
})
export const GEAR_REQUESTS: CameraRequest[] = [
  gearRequest('g1', 'Anamorphic lens set', 1, 'Meena Krishnan', 'pending_dop', 25, 'For the harbour night scenes.'),
  gearRequest('g2', 'SkyPanel S60', 2, 'Arjun Das', 'pending_producer', 70, 'One unit is flickering, need a spare.'),
  gearRequest('g3', 'Wireless follow focus', 1, 'Meena Krishnan', 'approved', 190, 'Gimbal shots, scene 24.'),
  gearRequest('g4', 'Second drone battery kit', 1, 'Vikram Shah', 'rejected', 420, 'Current kit covers the day.'),
]

export const gearLog = (id: string, assetId: string, assetName: string, scannedByName: string, status: CameraAssetLog['status'], at: string, notes: string | null): CameraAssetLog => ({
  id, projectId, assetId, assetName, scannedById: null, scannedByName, status, notes, checkInTime: at, checkOutTime: at, createdAt: at,
})
/** The log prints clock times, so scans belong to the last finished afternoon, not to whenever the visitor drops by. */
const scanTime = (minutesBefore: number) => {
  const evening = new Date()
  evening.setHours(17, 30, 0, 0)
  if (evening.getTime() > Date.now()) evening.setDate(evening.getDate() - 1)
  return new Date(evening.getTime() - minutesBefore * 60_000).toISOString()
}
export const GEAR_LOGS: CameraAssetLog[] = [
  gearLog('l1', 'CAM-A-001', 'ARRI Alexa Mini LF', 'Meena Krishnan', 'checked_out', scanTime(12), 'Scene 31, rooftop'),
  gearLog('l2', 'LNS-050', 'Cooke S7 50mm', 'Meena Krishnan', 'checked_out', scanTime(14), 'Scene 31, rooftop'),
  gearLog('l3', 'LGT-014', 'SkyPanel S60', 'Arjun Das', 'checked_in', scanTime(48), 'Flicker reported'),
  gearLog('l4', 'GRP-007', 'Dana dolly', 'Joseph Raj', 'checked_in', scanTime(95), null),
  gearLog('l5', 'AUD-003', 'Sennheiser MKH 416', 'Vikram Shah', 'checked_out', scanTime(130), 'Scene 24, interior'),
  gearLog('l6', 'DRN-002', 'DJI Inspire 3', 'Vikram Shah', 'checked_in', scanTime(171), 'Batteries on charge'),
]

/* ---------- budget ---------- */

const department = (id: string, name: string, moduleKey: string, roles: [role: string, count: number, days: number, wage: number, notes: string][]): CrewPlanningDepartment => ({
  id, name, moduleKey, isCustom: false, sortOrder: 0,
  roles: roles.map(([role, estimatedCount, shootDays, dailyWage, notes], index) => ({
    id: `${id}-${index}`, role, estimatedCount, shootDays, dailyWage, notes, sortOrder: index, isPlanned: index === 0, isPreset: false,
  })),
})
export const CREW_PLAN: CrewPlanningDepartment[] = [
  department('camera', 'Camera', 'camera', [['Director of Photography', 1, 42, 18000, ''], ['Focus Puller', 2, 42, 5500, 'Two units'], ['Camera Assistant', 4, 42, 2500, '']]),
  department('lighting', 'Lighting', 'camera', [['Gaffer', 1, 42, 7000, ''], ['Light Boys', 8, 40, 1800, 'Night shoots extra']]),
  department('transport', 'Transport', 'transport', [['Transport Captain', 1, 45, 3500, ''], ['Drivers', 6, 45, 1600, '']]),
]

const report = (key: string, label: string, budget: number, spent: number, pendingApprovals: number, overtimeLiability: number): ReportDepartmentRow => ({
  department: key, label, budget, spent, variance: spent - budget, pendingApprovals, overtimeLiability, share: 0,
  status: spent > budget ? 'red' : spent > budget * 0.85 ? 'yellow' : 'green',
})
export const REPORT_DEPARTMENTS: ReportDepartmentRow[] = [
  report('camera', 'Camera', 3600000, 2240000, 65000, 18000),
  report('crew', 'Crew', 3200000, 1980000, 0, 64000),
  report('art', 'Art', 2400000, 2110000, 22400, 12000),
  report('transport', 'Transport', 1400000, 1462000, 14500, 9500),
  report('wardrobe', 'Wardrobe', 1100000, 540000, 6200, 4000),
]
export const BURN: ReportBurnChartPoint[] = [
  ['Week 1', 950000, 820000], ['Week 2', 2100000, 1980000], ['Week 3', 3500000, 3640000],
  ['Week 4', 5200000, 5410000], ['Week 5', 7100000, 6950000], ['Week 6', 8800000, 8332000],
].map(([date, planned, actual]) => ({
  date: String(date), planned: Number(planned), actual: Number(actual), transport: 0, crew: 0, camera: 0, art: 0, wardrobe: 0, post: 0, production: 0,
}))

/* ---------- dashboard ---------- */

/** The empty id keeps the budget history query switched off, so the dashboard never calls the API from here. */
export const PROJECT: ProjectRecord = {
  id: projectId, name: 'Monsoon Harbour', ownerId: '', ownerName: '', location: 'Chennai', status: 'shooting', projectPhase: 'production', projectType: '',
  productionHouse: '', client: '', director: '', language: '', description: '', progressPercent: 58, spentAmount: 8332000, isOverBudget: false,
  budgetUSD: 13000000, currency: 'INR', activeCrew: 96, startDate: '', endDate: '', enabledDepartments: [], otRulesLabel: '',
}
const { budgetUSD: budget, spentAmount: spent } = PROJECT
export const BURN_KPIS = [
  { id: 'spend', label: 'Total Spend & Burn', value: formatCurrency(spent, 'INR'), subtext: `${Math.round((spent / budget) * 100)}% of budget used` },
  { id: 'cash', label: 'Available Cash Flow', value: formatCurrency(budget - spent, 'INR'), subtext: 'Remaining budget' },
  { id: 'variance', label: 'Budget Variance', value: formatCurrency(BURN[5].actual - BURN[5].planned, 'INR'), subtext: 'Against plan, week 6' },
]

export const KPIS: DashboardKpis = {
  budgetActualUSD: 8332000, budgetTotalUSD: 13000000, budgetPercent: 64, todaySpendUSD: 70130, todaySpendDelta: 0, cashFlowUSD: 0, cashFlowReservePercent: 0,
  otCostTodayUSD: 1369, otStatus: 'ok', activeCrew: 96, crewCheckInPercent: 94, activeFleet: 3,
}
export const LOCATIONS: LocationDashboardRecord = {
  activeLocations: 7, shootReadyLocations: 5, pendingPermissions: 2, expiringPermissions30Days: 3, expiringPermissions7Days: 1, expiredPermissions: 0, recentActivity: [],
}
const alert = (id: string, severity: AlertItem['severity'], source: AlertItem['source'], title: string, message: string): AlertItem => ({ id, severity, source, title, message, timestamp: ago(20), acknowledged: false })
export const ALERTS: AlertItem[] = [
  alert('s1', 'critical', 'transport', 'Mileage does not match the receipt', 'Generator Truck logged 65 L at 7 km/L. It normally runs at 11.'),
  alert('s2', 'warning', 'crew', 'Check-in flagged for review', 'GPS jumped while Divya Nair was checking in at Harbour Road.'),
  alert('s3', 'warning', 'locations', 'Police permit expires in 7 days', 'Old harbour, night shoot permission.'),
  alert('s4', 'warning', 'camera', 'SkyPanel S60 reported damaged', 'Flicker on one unit. A spare is waiting for approval.'),
]
const event = (id: string, module: string, title: string, description: string, minutes: number): ActivityEvent => ({ id, type: module, module, title, description, timestamp: ago(minutes) })
export const EVENTS: ActivityEvent[] = [
  event('e1', 'Camera', 'Alexa Mini LF checked out', 'Meena Krishnan, scene 31', 12),
  event('e2', 'Transport', 'Cast Car reached set', 'Imran Ali, 6 km', 31),
  event('e3', 'Approvals', 'Wireless follow focus approved', 'Executive producer sign-off', 64),
  event('e4', 'Crew', 'Batta settled', 'Karthik Subramanian, ₹450', 88),
]
