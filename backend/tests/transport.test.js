// Vehicles, trips, fuel and alerts over the real API. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const { after, before, beforeEach, test } = require('node:test')

// What the receipt and the odometer photo "say". Real OCR is slow and not what is under test.
let receiptText = '', odometerText = ''
const tesseract = require.resolve('tesseract.js')
require.cache[tesseract] = { id: tesseract, filename: tesseract, loaded: true, exports: { recognize: async image => ({ data: { text: String(image).startsWith('odometer') ? odometerText : receiptText } }) } }
const { loadApp } = require('./fakeSupabase')

const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const P = id(1), P2 = id(2), CAR = id(21), VAN = id(22), ELSEWHERE = id(23)
const OWNER = id(10), CAPTAIN = id(11), PM = id(12), DRIVER = id(13), OTHER = id(14), STRANGER = id(15), ART = id(16)
const ROLES = { [OWNER]: 'executive_producer', [CAPTAIN]: 'transport_captain', [PM]: 'production_manager', [DRIVER]: 'driver', [OTHER]: 'driver', [ART]: 'art_director' }
const HERE = { latitude: 17.44, longitude: 78.38 }, THERE = { latitude: 17.49, longitude: 78.48 }

const db = {
  // The unique indexes of the real database.
  __unique: {
    trips: row => (row.status === 'active' ? row.vehicle_id : null),
    vehicles: row => (row.registration_number == null ? null : `${row.project_id}:${row.registration_number}`),
  },
}
const reset = () => {
  for (const key of Object.keys(db)) if (key !== '__unique') delete db[key]
  Object.assign(db, {
    users: [...Object.keys(ROLES), STRANGER].map(user => ({ id: user, email: `${user}@test.dev`, full_name: user })),
    projects: [{ id: P, owner_id: OWNER, name: 'P', is_archived: false, currency_code: 'USD' }, { id: P2, owner_id: STRANGER, name: 'P2', is_archived: false, currency_code: 'INR' }],
    project_members: [...Object.entries(ROLES).map(([user_id, role]) => ({ id: user_id, project_id: P, user_id, role, status: 'active' })), { id: STRANGER, project_id: P2, user_id: STRANGER, role: 'executive_producer', status: 'active' }],
    vehicles: [
      { id: CAR, project_id: P, name: 'Innova', vehicle_type: 'car', status: 'idle', registration_number: 'TS01', assigned_driver_user_id: DRIVER, last_odometer: 1000, base_location: 'Studio 4', capacity: 7, notes: 'AC', metadata: {} },
      { id: VAN, project_id: P, name: 'Van', vehicle_type: 'camera_van', status: 'maintenance', registration_number: 'TS02', assigned_driver_user_id: OTHER, last_odometer: 500, metadata: {} },
      { id: ELSEWHERE, project_id: P2, name: 'Not ours', vehicle_type: 'car', status: 'idle', metadata: {} },
    ],
    trips: [], gps_logs: [], fuel_logs: [], transport_alerts: [], approvals: [], project_settings: [{ project_id: P, fuel_allowance_per_km: 0.1 }],
  })
  receiptText = 'HP PETROL PUMP\nVolume: 40.00 L\nTotal Amount: 3600.00'
  odometerText = ''
}

let server, url
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  reset()
  const app = loadApp(db)
  server = http.createServer(app)
  require(path.join(__dirname, '../src/realtime/socket.ts')).initializeRealtimeServer(server)
  await new Promise(resolve => server.listen(0, resolve))
  url = `http://127.0.0.1:${server.address().port}/api`
})
after(() => server.close())
beforeEach(reset)

const call = async (user, method, route, body) => {
  const form = body instanceof FormData
  const response = await fetch(url + route, { method, headers: { Authorization: `Bearer ${user}`, ...(!form && { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 60))
const start = (user, extra = {}) => call(user, 'POST', '/trips/start', { projectId: P, vehicleId: CAR, startLocation: HERE, ...extra })
const end = (user, tripId, extra = {}) => call(user, 'POST', '/trips/end', { projectId: P, tripId, endLocation: THERE, odometerKm: 1020, ...extra })
let photo = 0
const fuel = async (user, fields = {}, files = {}) => {
  const form = new FormData()
  for (const [key, value] of Object.entries({ projectId: P, vehicleId: CAR, liters: 40, cost: 3600, ...fields })) if (value !== undefined) form.append(key, String(value))
  const receipt = files.receipt === undefined ? `receipt ${++photo}` : files.receipt
  if (receipt !== null) form.append('receiptImage', new Blob([receipt], { type: files.type ?? 'image/png' }), 'r.png')
  if (files.odometer) form.append('odometerImage', new Blob(['odometer'], { type: 'image/png' }), 'o.png')
  const reply = await call(user, 'POST', `/fuel?projectId=${P}`, form)
  await settle() // receipt reading and fraud checks run after the answer
  return { ...reply, row: db.fuel_logs.find(row => row.id === reply.body.fuelLog?.id) }
}
const vehicle = key => db.vehicles.find(row => row.id === key)
const openAlerts = () => db.transport_alerts.filter(row => (row.status ?? 'open') === 'open')

// ---- Who may do what -------------------------------------------------------------------------

test('each role reaches exactly what it should', async () => {
  const q = `?projectId=${P}`
  const routes = { vehicles: `/vehicles${q}`, trips: `/trips${q}`, fuel: `/fuel${q}`, alerts: `/transport-alerts${q}`, drivers: `/vehicles/assignable-drivers${q}`, gps: `/gps-logs${q}` }
  const want = { [OWNER]: '200 200 200 200 200 200', [CAPTAIN]: '200 200 200 200 200 200', [PM]: '200 200 200 403 403 403', [DRIVER]: '200 200 200 403 403 403', [ART]: '403 403 403 403 403 403', [STRANGER]: '403 403 403 403 403 403' }
  for (const [user, expected] of Object.entries(want)) {
    const got = []
    for (const route of Object.values(routes)) got.push((await call(user, 'GET', route)).status)
    assert.equal(got.join(' '), expected, ROLES[user] ?? 'stranger')
  }
  assert.equal((await fetch(`${url}/vehicles${q}`)).status, 401)
  for (const user of [PM, DRIVER, ART, STRANGER]) {
    assert.equal((await call(user, 'POST', '/vehicles', { projectId: P, name: 'Mine', vehicleType: 'car' })).status, 403)
    assert.equal((await call(user, 'PATCH', `/vehicles/${CAR}`, { projectId: P, name: 'Mine' })).status, 403)
    assert.equal((await call(user, 'PATCH', `/fuel/${id(99)}/review`, { projectId: P, status: 'verified' })).status, 403)
  }
  assert.equal((await start(PM)).status, 403)
})

test('a driver sees only their own vehicle, trips and fuel', async () => {
  await start(CAPTAIN)
  db.trips.push({ id: id(50), project_id: P, vehicle_id: VAN, driver_user_id: OTHER, status: 'completed', start_time: '2026-01-01T00:00:00Z' })
  db.fuel_logs.push({ id: id(51), project_id: P, vehicle_id: VAN, logged_by: OTHER, litres: 5, metadata: {} })
  for (const [route, count] of [['vehicles', 1], ['trips', 1], ['fuel', 0]]) assert.equal((await call(DRIVER, 'GET', `/${route}?projectId=${P}`)).body.data.length, count, route)
})

// ---- Vehicles --------------------------------------------------------------------------------

test('editing one detail of a vehicle leaves the others alone', async () => {
  assert.equal((await call(CAPTAIN, 'PATCH', `/vehicles/${VAN}`, { projectId: P, notes: 'New tyres' })).status, 200)
  assert.equal(vehicle(VAN).status, 'maintenance')
  assert.equal(vehicle(VAN).notes, 'New tyres')
  assert.equal(vehicle(VAN).last_odometer, 500)
})

test('details of a vehicle can be cleared', async () => {
  const reply = await call(CAPTAIN, 'PATCH', `/vehicles/${CAR}`, { projectId: P, registrationNumber: '', baseLocation: '', notes: '', capacity: null, assignedDriverUserId: null })
  assert.equal(reply.status, 200)
  const { registration_number, base_location, notes, capacity, assigned_driver_user_id } = vehicle(CAR)
  assert.deepEqual([registration_number, base_location, notes, capacity, assigned_driver_user_id], [null, null, null, null, null])
})

test('two vehicles without a number plate are fine, two with the same one are not', async () => {
  const add = registrationNumber => call(CAPTAIN, 'POST', '/vehicles', { projectId: P, name: 'Bus', vehicleType: 'bus', registrationNumber })
  assert.equal((await add('')).status, 201)
  assert.equal((await add('')).status, 201)
  const clash = await add('TS01')
  assert.equal(clash.status, 409)
  assert.match(clash.body.error, /TS01/)
})

test('a vehicle with unusable details is refused', async () => {
  const bad = [{ name: 'A' }, { name: '  ' }, { capacity: -1 }, { capacity: 2.5 }, { lastOdometer: -5 }, { status: 'flying' }, { assignedDriverUserId: 'bob' }, { assignedDriverUserId: STRANGER }]
  for (const extra of bad) assert.equal((await call(CAPTAIN, 'POST', '/vehicles', { projectId: P, name: 'Bus', vehicleType: 'bus', ...extra })).status, 400, JSON.stringify(extra))
  assert.equal(db.vehicles.length, 3)
})

test("another project's vehicle cannot be changed or driven", async () => {
  assert.equal((await call(CAPTAIN, 'PATCH', `/vehicles/${ELSEWHERE}`, { projectId: P, name: 'Ours now' })).status, 404)
  assert.equal((await start(CAPTAIN, { vehicleId: ELSEWHERE })).status, 404)
  assert.equal((await fuel(CAPTAIN, { vehicleId: ELSEWHERE })).status, 404)
})

test('a database failure is reported, not shown as an empty fleet', async () => {
  const { adminClient } = require(path.join(__dirname, '../src/config/supabaseClient.ts'))
  const { from } = adminClient
  for (const [route, table] of [['vehicles', 'vehicles'], ['trips', 'trips'], ['fuel', 'fuel_logs']]) {
    adminClient.from = name => {
      if (name !== table) return from(name)
      const broken = new Proxy({}, { get: (_t, key) => (key === 'then' ? resolve => resolve({ data: null, error: { message: 'connection lost' } }) : () => broken) })
      return broken
    }
    try { assert.equal((await call(OWNER, 'GET', `/${route}?projectId=${P}`)).status, 500, route) } finally { adminClient.from = from }
  }
})

// ---- Trips -----------------------------------------------------------------------------------

test('a trip from start to finish', async () => {
  const { status, body: { trip } } = await start(DRIVER, { odometerKm: 1000, destination: 'Set', purpose: 'Cast Pickup' })
  assert.equal(status, 201)
  assert.deepEqual([trip.status, trip.driverUserId, vehicle(CAR).status, db.gps_logs.length], ['active', DRIVER, 'active', 1])
  db.trips[0].start_time = new Date(Date.now() - 60 * 60_000).toISOString()
  const done = (await end(DRIVER, trip.id, { odometerKm: 1012.5 })).body.trip
  assert.deepEqual([done.status, done.distanceKm, done.durationMinutes, done.outstationFlag], ['completed', 12.5, 60, false])
  assert.deepEqual([vehicle(CAR).status, vehicle(CAR).last_odometer], ['idle', 1012])
})

test('a busy, broken or unknown vehicle or driver cannot start a trip, and the reason is clear', async () => {
  assert.equal((await start(DRIVER)).status, 201)
  const again = await start(CAPTAIN)
  assert.equal(again.status, 409)
  assert.match(again.body.error, /already on a trip/i)
  const broken = await start(CAPTAIN, { vehicleId: VAN })
  assert.equal(broken.status, 409)
  assert.match(broken.body.error, /maintenance/i)
  assert.equal(vehicle(VAN).status, 'maintenance')
  vehicle(VAN).status = 'idle'
  assert.equal((await start(DRIVER, { vehicleId: VAN })).status, 403)
  assert.equal((await start(CAPTAIN, { vehicleId: VAN, driverId: STRANGER })).status, 400)
})

test('a trip cannot start in the future, end before it began, or run the odometer backwards', async () => {
  assert.equal((await start(DRIVER, { startTime: new Date(Date.now() + 86_400_000).toISOString() })).status, 400)
  const low = await start(DRIVER, { odometerKm: 900 })
  assert.equal(low.status, 400)
  assert.match(low.body.error, /1,?000/)
  const { body: { trip } } = await start(DRIVER, { odometerKm: 1000 })
  assert.equal((await end(DRIVER, trip.id, { endTime: '2020-01-01T00:00:00.000Z' })).status, 400)
  assert.equal((await end(DRIVER, trip.id, { odometerKm: 999 })).status, 400)
  assert.equal(db.trips[0].status, 'active')
})

test('ending a trip never lowers the odometer of the vehicle', async () => {
  const { body: { trip } } = await start(DRIVER) // opening reading left blank
  assert.equal((await end(DRIVER, trip.id, { odometerKm: 12 })).status, 200)
  assert.equal(vehicle(CAR).last_odometer, 1000)
})

test('tapping End twice ends the trip once', async () => {
  vehicle(CAR).last_odometer = 0
  const { body: { trip } } = await start(DRIVER, { odometerKm: 10 })
  const replies = await Promise.all([1, 2, 3].map(() => end(DRIVER, trip.id, { odometerKm: 900 })))
  assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 409, 409])
  assert.equal(db.transport_alerts.filter(row => row.alert_type === 'odometer_mismatch').length, 1)
})

test('only the driver of a trip, or a manager, can end it', async () => {
  const { body: { trip } } = await start(DRIVER)
  assert.equal((await end(OTHER, trip.id)).status, 403)
  assert.equal((await end(STRANGER, trip.id)).status, 403)
  assert.equal((await end(CAPTAIN, trip.id)).status, 200)
})

test('a trip ending far away raises an alert and frees the vehicle', async () => {
  const { body: { trip } } = await start(DRIVER, { odometerKm: 1000 })
  const done = await end(DRIVER, trip.id, { odometerKm: 1150, endLocation: { latitude: 18.5, longitude: 79.3 } })
  assert.equal(done.body.trip.outstationFlag, true)
  assert.deepEqual(db.transport_alerts.map(row => row.alert_type).includes('outstation_trip'), true)
  assert.equal(vehicle(CAR).status, 'idle')
})

test('trips can be started with an address only, but not with nowhere or a half position', async () => {
  for (const startLocation of [{}, { address: '  ' }, { latitude: 17 }, { latitude: 91, longitude: 0 }]) assert.equal((await start(DRIVER, { startLocation })).status, 400)
  assert.equal((await start(DRIVER, { startLocation: { address: 'Studio 4' } })).status, 201)
  assert.equal(db.gps_logs.length, 0)
})

// ---- Fuel ------------------------------------------------------------------------------------

const fill = { litres: 40, cost_amount: 3500, logged_by: DRIVER, log_date: '2026-01-01', audit_status: 'verified', fraud_status: 'NORMAL', metadata: {} }

test('a genuine fill is verified and raises nothing', async () => {
  db.fuel_logs.push({ ...fill, id: id(60), project_id: P, vehicle_id: CAR, odometer_km: 600 })
  const { status, row } = await fuel(DRIVER, { odometerReading: 1000 })
  assert.equal(status, 201)
  assert.deepEqual([row.calculated_mileage, row.ocr_status, row.audit_status, row.fraud_status], [10, 'verified', 'verified', 'NORMAL'])
  assert.deepEqual(openAlerts(), [])
  assert.equal(row.currency_code, 'USD')
})

test('mileage is measured from the last fill, not from the trip that ended on the way to the pump', async () => {
  db.fuel_logs.push({ ...fill, id: id(60), project_id: P, vehicle_id: CAR, odometer_km: 600 })
  vehicle(CAR).last_odometer = 998
  const { row } = await fuel(DRIVER, { odometerReading: 1000 })
  assert.equal(row.calculated_mileage, 10)
  assert.deepEqual(row.anomaly_flags, [])
})

test('the first fill of a vehicle has nothing to compare with and is not called fraud', async () => {
  const { row } = await fuel(DRIVER, { odometerReading: 1400 })
  assert.equal(row.calculated_mileage, null)
  assert.notEqual(row.fraud_status, 'FRAUD')
  assert.equal(openAlerts().filter(alert => alert.severity === 'critical').length, 0)
})

test('using far more fuel than expected is flagged, with one approval request', async () => {
  db.fuel_logs.push({ ...fill, id: id(60), project_id: P, vehicle_id: CAR, odometer_km: 800 })
  const { row } = await fuel(DRIVER, { odometerReading: 1000 })
  assert.deepEqual([row.fraud_status, row.audit_status], ['FRAUD', 'mismatch'])
  assert.equal(db.approvals.length, 1)
})

test('the same receipt twice stays flagged after the background checks', async () => {
  db.fuel_logs.push({ ...fill, id: id(60), project_id: P, vehicle_id: CAR, odometer_km: 600 })
  await fuel(DRIVER, { odometerReading: 1000 }, { receipt: 'same photo' })
  const { row } = await fuel(DRIVER, { odometerReading: 1400, cost: 3601 }, { receipt: 'same photo' })
  assert.deepEqual(row.anomaly_flags, ['DUPLICATE_RECEIPT'])
  assert.deepEqual([row.fraud_status, row.audit_status], ['FRAUD', 'mismatch'])
})

test('a receipt that says something else is a mismatch', async () => {
  db.fuel_logs.push({ ...fill, id: id(60), project_id: P, vehicle_id: CAR, odometer_km: 600 })
  receiptText = 'Volume: 20.00 L\nTotal Amount: 1800.00'
  const { row } = await fuel(DRIVER, { odometerReading: 1000 })
  assert.deepEqual([row.ocr_status, row.audit_status], ['mismatch', 'mismatch'])
  assert.ok(openAlerts().some(alert => alert.alert_type === 'fuel_mismatch'))
})

test('the phone cannot vouch for its own receipt', async () => {
  receiptText = ''
  for (const ocrStatus of ['verified', 'overridden']) {
    const { status, row } = await fuel(DRIVER, { ocrStatus, cost: 3600 + photo })
    if (status === 201) assert.equal(row.ocr_status, 'unreadable', ocrStatus)
    else assert.equal(status, 400)
  }
})

test('a photo of the odometer is compared with what was typed', async () => {
  odometerText = 'ODO 1400 km'
  await fuel(DRIVER, { odometerReading: 1403 }, { odometer: true })
  assert.equal(openAlerts().filter(alert => alert.title === 'Fuel log odometer mismatch').length, 0)
  vehicle(CAR).last_odometer = 1000
  db.fuel_logs.length = 0
  await fuel(DRIVER, { odometerReading: 1900, cost: 3700 }, { odometer: true })
  assert.equal(openAlerts().filter(alert => alert.title === 'Fuel log odometer mismatch').length, 1)
})

test('a fuel log needs a receipt photo, sensible numbers, and a trip of that vehicle', async () => {
  assert.equal((await fuel(DRIVER, {}, { receipt: null })).status, 400)
  assert.equal((await fuel(DRIVER, {}, { type: 'application/pdf' })).status, 400)
  const tomorrow = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10)
  for (const extra of [{ liters: 0 }, { liters: 0.001 }, { liters: -4 }, { liters: 'lots' }, { cost: -1 }, { odometerReading: 999 }, { logDate: 'yesterday' }, { logDate: tomorrow }]) assert.equal((await fuel(DRIVER, extra)).status, 400, JSON.stringify(extra))
  db.trips.push({ id: id(50), project_id: P, vehicle_id: VAN, driver_user_id: OTHER, status: 'completed', start_time: '2026-01-01T00:00:00Z' })
  assert.equal((await fuel(DRIVER, { tripId: id(50) })).status, 400)
  assert.equal((await fuel(OTHER)).status, 403)
  assert.equal(db.fuel_logs.length, 0)
})

test('a mistyped odometer can be corrected by the captain', async () => {
  db.fuel_logs.push({ ...fill, id: id(60), project_id: P, vehicle_id: CAR, odometer_km: 900 })
  const typo = await fuel(DRIVER, { odometerReading: 1400000 })
  assert.equal(typo.status, 201)
  assert.ok(typo.row.calculated_mileage < 10_000, 'fits the database column')
  assert.equal((await fuel(DRIVER, { odometerReading: 1400, cost: 3700 })).status, 400)
  assert.equal((await call(CAPTAIN, 'PATCH', `/vehicles/${CAR}`, { projectId: P, lastOdometer: 1390 })).status, 200)
  assert.equal((await fuel(DRIVER, { odometerReading: 1400, cost: 3700 })).status, 201)
})

test("a captain's decision settles the log, its alerts and its approval request", async () => {
  db.fuel_logs.push({ ...fill, id: id(60), project_id: P, vehicle_id: CAR, odometer_km: 800 })
  const { row } = await fuel(DRIVER, { odometerReading: 1000 })
  assert.equal(db.approvals[0].status, 'pending')
  const reply = await call(CAPTAIN, 'PATCH', `/fuel/${row.id}/review`, { projectId: P, status: 'verified', approvalNote: 'Slip seen' })
  assert.equal(reply.status, 200)
  assert.deepEqual([row.audit_status, row.fraud_status, row.reviewed_by, row.approval_note], ['verified', 'NORMAL', CAPTAIN, 'Slip seen'])
  assert.deepEqual(openAlerts(), [])
  assert.equal(db.approvals[0].status, 'approved')
  assert.equal((await call(CAPTAIN, 'PATCH', `/fuel/${id(99)}/review`, { projectId: P, status: 'verified' })).status, 404)
  assert.equal((await call(CAPTAIN, 'PATCH', `/fuel/${row.id}/review`, { projectId: P })).status, 400)
})

// ---- Receipt reading -------------------------------------------------------------------------

test('amount and litres are read from common pump receipts', async () => {
  const scan = async text => {
    receiptText = text
    const form = new FormData()
    form.append('projectId', P)
    form.append('receiptImage', new Blob(['receipt'], { type: 'image/png' }), 'r.png')
    const { amount, liters, date, status } = (await call(DRIVER, 'POST', `/fuel/ocr-receipt?projectId=${P}`, form)).body.ocr
    return [amount, liters, date, status]
  }
  assert.deepEqual(await scan('INDIAN OIL\nDate: 05/01/2026\nRate: 89.62 /L\nVolume: 35.50 L\nAmount: 3181.51'), [3181.51, 35.5, '2026-01-05', 'verified'])
  assert.deepEqual(await scan('BPCL\n2026-1-5\nQty (Ltrs) 12.90\nTOTAL Rs 12500'), [12500, 12.9, '2026-01-05', 'verified'])
  assert.deepEqual(await scan('HPCL Vol. 20 Ltr\nTotal 1,850.00\nDate 45/19/2026'), [1850, 20, null, 'verified'])
  assert.deepEqual(await scan(''), [null, null, null, 'unreadable'])
})

// ---- Alerts ----------------------------------------------------------------------------------

test('alerts can be resolved and then leave the open list', async () => {
  const { body: { trip } } = await start(DRIVER, { odometerKm: 1000 })
  await end(DRIVER, trip.id, { odometerKm: 1900 })
  const list = async () => (await call(CAPTAIN, 'GET', `/transport-alerts?projectId=${P}&status=open`)).body.data
  db.transport_alerts.forEach(row => { row.status ??= 'open' })
  const [alert] = await list()
  assert.equal((await call(DRIVER, 'PATCH', `/transport-alerts/${alert.id}/resolve`, { projectId: P })).status, 403)
  assert.equal((await call(CAPTAIN, 'PATCH', `/transport-alerts/${alert.id}/resolve`, { projectId: P })).status, 200)
  assert.equal((await list()).some(item => item.id === alert.id), false)
  assert.equal(db.transport_alerts.find(row => row.id === alert.id).resolved_by, CAPTAIN)
  assert.equal((await call(CAPTAIN, 'PATCH', `/transport-alerts/${id(99)}/resolve`, { projectId: P })).status, 404)
})
