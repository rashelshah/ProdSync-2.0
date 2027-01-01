import assert from 'node:assert/strict'
import test from 'node:test'
import { filterByGps, filterTrips, glideDurationMs, mergeLiveLocations, shouldSendFix, toGpsFix } from '@/modules/transport/live-tracking'

const at = seconds => new Date(1_800_000_000_000 + seconds * 1000).toISOString()
const fix = (seconds, metersEast = 0, extra = {}) => ({ latitude: 0, longitude: 78 + metersEast / 111_195, speedKph: 40, heading: 90, accuracyMeters: 8, capturedAt: seconds * 1000, ...extra })
const due = { now: 100_000, attemptedAt: 90_000, intervalMs: 10_000 }

test('a moving vehicle is sent on schedule, all the way to the destination', () => {
  assert.equal(shouldSendFix(fix(1), null, due), true)
  assert.equal(shouldSendFix(fix(20, 100), fix(10), due), true)
  assert.equal(shouldSendFix(fix(20, 100), fix(10), { ...due, attemptedAt: 95_000 }), false)
})

test('a parked vehicle only sends a heartbeat, and never repeats an old position as new', () => {
  assert.equal(shouldSendFix(fix(20, 5), fix(10), due), false)
  assert.equal(shouldSendFix(fix(41, 5), fix(10), due), true)
  assert.equal(shouldSendFix(fix(10), fix(10), due), false)
})

test('rough fixes do not throw the marker around', () => {
  assert.equal(shouldSendFix(fix(20, 900, { accuracyMeters: 1500 }), fix(10), due), false)
  assert.equal(shouldSendFix(fix(20, 0, { accuracyMeters: 9000 }), null, due), false)
})

test('speed and heading are worked out when the device does not report them', () => {
  const coords = { latitude: 0, longitude: 78 + 100 / 111_195, speed: null, heading: null, accuracy: 8 }
  const next = toGpsFix({ coords, timestamp: 20_000 }, fix(10))
  assert.equal(Math.round(next.speedKph), 36)
  assert.equal(Math.round(next.heading), 90)
  assert.equal(toGpsFix({ coords: { ...coords, longitude: 78 }, timestamp: 20_000 }, fix(10)).speedKph, 0)
  assert.equal(toGpsFix({ coords: { ...coords, speed: 500 }, timestamp: 20_000 }, null).speedKph, 300)
})

const place = (tripId, seconds, extra = {}) => ({ vehicleId: 'v', tripId, capturedAt: at(seconds), latitude: seconds, isActiveTrip: Boolean(tripId), ...extra })
const live = (location, receivedAt) => ({ location, receivedAt })

test('the newest position of a trip wins and the planned route is kept', () => {
  const route = [[1, 1], [2, 2]]
  const [merged] = mergeLiveLocations([place('t', 10, { plannedRouteCoordinates: route })], 5, [live(place('t', 20), 1)])
  assert.equal(merged.latitude, 20)
  assert.deepEqual(merged.plannedRouteCoordinates, route)
  assert.equal(mergeLiveLocations([place('t', 30)], 5, [live(place('t', 20), 9)])[0].latitude, 30)
})

test('an ended trip leaves the map, a brand new one appears before the next refresh', () => {
  assert.equal(mergeLiveLocations([place('', 25)], 100, [live(place('t', 20), 50)])[0].tripId, '')
  assert.deepEqual(mergeLiveLocations([], 100, [live(place('t', 20), 50)]), [])
  assert.equal(mergeLiveLocations([place('', 25)], 100, [live(place('t2', 30), 150)])[0].tripId, 't2')
})

test('map filters put every vehicle in exactly one group', () => {
  const all = [place('t', 1, { gpsStatus: 'live' }), place('', 1, { gpsStatus: 'static' }), place('t', 1, { gpsStatus: 'stale' })]
  assert.deepEqual(['all', 'live', 'static', 'stale'].map(filter => filterByGps(all, filter).length), [3, 1, 1, 1])
})

test('markers glide for as long as the vehicle took, and catch up quickly after a gap', () => {
  assert.equal(glideDurationMs(at(0), at(10)), 10_000)
  assert.equal(glideDurationMs(at(0), at(0)), 900)
  assert.equal(glideDurationMs(at(0), at(300)), 900)
})

test('trips are filtered by the day where the viewer is, not by the day in London', () => {
  process.env.TZ = 'Asia/Kolkata'
  const trips = [{ status: 'completed', startTime: '2026-03-09T23:30:00Z' }, { status: 'active', startTime: '2026-03-10T19:00:00Z' }]
  const count = filters => filterTrips(trips, filters).length
  assert.equal(count({ dateFrom: '2026-03-10', dateTo: '2026-03-10' }), 1) // 5 am on the 10th; the other is 00:30 on the 11th
  assert.equal(count({ dateFrom: '2026-03-11' }), 1)
  assert.equal(count({ dateTo: '2026-03-09' }), 0)
  assert.deepEqual([count({}), count({ status: 'active' }), count({ status: '' })], [2, 1, 2])
})
