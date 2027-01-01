// Live trip tracking over the real API and socket. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const { io: connect } = require(path.join(__dirname, '../../prodsync-app/node_modules/socket.io-client'))
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const P = id(1), VEHICLE = id(2), OWNER = id(10), CAPTAIN = id(11), PM = id(12), DRIVER = id(13), OTHER = id(14)
const ROLES = { [OWNER]: 'executive_producer', [CAPTAIN]: 'transport_captain', [PM]: 'production_manager', [DRIVER]: 'driver', [OTHER]: 'driver' }
const START = { latitude: 17.44, longitude: 78.38 }, DEST = { latitude: 17.49, longitude: 78.48 }

const db = {
  users: Object.keys(ROLES).map(user => ({ id: user, email: `${user}@test.dev`, full_name: user })),
  projects: [{ id: P, owner_id: OWNER, name: 'P', is_archived: false }],
  project_members: Object.entries(ROLES).map(([user_id, role]) => ({ id: user_id, project_id: P, user_id, role, status: 'active' })),
  vehicles: [{ id: VEHICLE, project_id: P, name: 'Innova', vehicle_type: 'car', assigned_driver_user_id: DRIVER, metadata: {} }],
  trips: [], gps_logs: [],
}

let server, url, trip
const sockets = {}
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  const app = loadApp(db)
  server = http.createServer(app)
  require(path.join(__dirname, '../src/realtime/socket.ts')).initializeRealtimeServer(server)
  await new Promise(resolve => server.listen(0, resolve))
  url = `http://127.0.0.1:${server.address().port}`
  for (const user of Object.keys(ROLES)) {
    const socket = connect(url, { auth: { token: user }, transports: ['websocket'] })
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject) })
    sockets[user] = { socket, moves: [], changes: 0 }
    socket.on('vehicle_location_update', payload => sockets[user].moves.push(payload.data))
    socket.on('tracking_changed', () => { sockets[user].changes += 1 })
    sockets[user].joined = (await socket.emitWithAck('tracking:subscribe', P)).ok
  }
})
after(() => { for (const { socket } of Object.values(sockets)) socket.close(); server.close() })

const settle = () => new Promise(resolve => setTimeout(resolve, 100))
const call = async (user, method, route, body) => {
  const response = await fetch(`${url}/api${route}`, { method, headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  return { status: response.status, body: await response.json() }
}
const live = async user => (await call(user, 'GET', `/tracking/live?projectId=${P}`)).body.data
const move = (point, extra = {}, user = DRIVER) => sockets[user].socket.emitWithAck('vehicle_location_update', { projectId: P, tripId: trip.id, vehicleId: VEHICLE, speedKph: 40, heading: 90, ...point, ...extra })
const startTrip = async () => { trip = (await call(DRIVER, 'POST', '/trips/start', { projectId: P, vehicleId: VEHICLE, startLocation: START, destinationLocation: DEST })).body.trip }

test('the live feed is for people who manage the fleet, not for other drivers', () => {
  assert.deepEqual([OWNER, CAPTAIN, PM, DRIVER, OTHER].map(user => sockets[user].joined), [true, true, true, false, false])
})

test('a vehicle is on the map as soon as its trip starts', async () => {
  assert.equal((await live(OWNER)).length, 0)
  await startTrip()
  await settle()
  const [vehicle] = await live(OWNER)
  assert.equal(vehicle.isActiveTrip, true)
  assert.equal(vehicle.latitude, START.latitude)
  assert.equal(sockets[PM].changes, 1)
})

test('updates keep coming every few seconds, including close to the destination', async () => {
  const near = { latitude: 17.489, longitude: 78.479 }
  for (const point of [{ latitude: 17.45, longitude: 78.4 }, near]) {
    const reply = await move(point)
    assert.equal(reply.ok, true)
    assert.ok(reply.data.updateIntervalMs <= 10_000, `next update in ${reply.data.updateIntervalMs} ms`)
  }
  await settle()
  for (const user of [OWNER, CAPTAIN, PM]) {
    const last = sockets[user].moves.at(-1)
    assert.deepEqual([last.latitude, last.isActiveTrip, last.gpsStatus], [near.latitude, true, 'live'])
  }
  assert.equal(sockets[OTHER].moves.length, 0)
  assert.equal((await live(CAPTAIN))[0].latitude, near.latitude)
})

test('bad positions and other people\'s trips are refused', async () => {
  assert.equal((await move({ latitude: 0, longitude: 0 })).ok, false)
  assert.equal((await move(DEST, {}, OTHER)).ok, false)
})

test('a phone with the wrong time is still tracked', async () => {
  for (const offset of [3_600_000, -3_600_000]) {
    const reply = await move(DEST, { capturedAt: new Date(Date.now() + offset).toISOString() })
    assert.ok(Math.abs(Date.parse(reply.data.capturedAt) - Date.now()) < 5_000)
    assert.notEqual(reply.data.movingStatus, 'stale')
  }
})

test('an ended trip stops tracking and shows as parked; the next trip starts clean', async () => {
  await call(DRIVER, 'POST', '/trips/end', { projectId: P, tripId: trip.id, odometerKm: 20, endLocation: DEST })
  await settle()
  assert.equal(sockets[OWNER].changes, 2)
  assert.equal((await move(START)).ok, false)
  const [vehicle] = await live(OWNER)
  assert.deepEqual([vehicle.isActiveTrip, vehicle.gpsStatus], [false, 'static'])

  await startTrip()
  assert.equal((await live(OWNER))[0].latitude, START.latitude)
  assert.equal((await move({ latitude: 17.441, longitude: 78.381 })).data.previousLatitude, null)
})

test('frequent updates in slow traffic still add up to the distance driven', () => {
  const { calculateTrackDistanceKm } = require('../src/utils/location.ts')
  // 30 m per update: each hop is below the 60 m drift limit on its own.
  const track = Array.from({ length: 101 }, (_, i) => ({ latitude: 17.4 + (i * 30) / 111_195, longitude: 78.4 }))
  assert.ok(Math.abs(calculateTrackDistanceKm(track) - 3) < 0.1)
  const parked = Array.from({ length: 100 }, (_, i) => ({ latitude: 17.4 + ((i % 3) * 10) / 111_195, longitude: 78.4 }))
  assert.equal(calculateTrackDistanceKm(parked), 0)
})
