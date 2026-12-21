// Live updates: each person gets only the transport events their role may see. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const { io: connect } = require(path.join(__dirname, '../../prodsync-app/node_modules/socket.io-client'))
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const user = id => ({ id, email: `${id}@test.dev`, full_name: id })
const member = (project_id, user_id, role) => ({ id: `${project_id}-${user_id}`, project_id, user_id, role, status: 'active' })
const PEOPLE = { owner: 'executive_producer', lp: 'line_producer', tc: 'transport_captain', pm: 'production_manager', driver1: 'driver', driver2: 'driver', crew: 'crew_member', dop: 'dop' }

const db = {
  users: [...Object.keys(PEOPLE), 'stranger', 'bowner'].map(user),
  projects: [
    { id: A, owner_id: 'owner', name: 'A', is_archived: false },
    { id: B, owner_id: 'bowner', name: 'B', is_archived: false },
  ],
  project_members: Object.entries(PEOPLE).map(([id, role]) => member(A, id, role)),
}

let server, url, realtime
const clients = {}
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  const app = loadApp(db)
  realtime = require(path.join(__dirname, '../src/realtime/socket.ts'))
  server = http.createServer(app)
  realtime.initializeRealtimeServer(server)
  await new Promise(resolve => server.listen(0, resolve))
  url = `http://127.0.0.1:${server.address().port}`

  for (const name of [...Object.keys(PEOPLE), 'stranger']) {
    const socket = connect(url, { auth: { token: name }, transports: ['websocket'] })
    const got = []
    for (const event of ['trip_started', 'trip_ended', 'fuel_logged', 'alert_created', 'project_updated']) socket.on(event, payload => got.push([event, payload.entityId]))
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject) })
    clients[name] = { socket, got }
    await new Promise(resolve => socket.emit('project:subscribe', A, response => { clients[name].ack = response; resolve() }))
  }
})
after(() => { for (const { socket } of Object.values(clients)) socket.close(); server.close() })

const settle = () => new Promise(resolve => setTimeout(resolve, 150))
const reset = () => Object.values(clients).forEach(client => { client.got.length = 0 })
const who = event => Object.entries(clients).filter(([, client]) => client.got.some(([name]) => name === event)).map(([name]) => name).sort()
const send = (event, ownerUserId, projectId = A, entityId = 'x') => realtime.emitTransportEvent(event, { projectId, entityId, type: event, data: { cost: 100, receiptUrl: 'https://signed' } }, ownerUserId)

test('non-members cannot subscribe', () => {
  assert.equal(clients.stranger.ack.ok, false)
  assert.equal(clients.owner.ack.ok, true)
})

test('an alert reaches producers and the Transport Captain only', async () => {
  reset(); send('alert_created'); await settle()
  assert.deepEqual(who('alert_created'), ['lp', 'owner', 'tc'])
})

test('fuel and trip events reach managers and the driver they belong to, nobody else', async () => {
  for (const event of ['fuel_logged', 'trip_started', 'trip_ended']) {
    reset(); send(event, 'driver1'); await settle()
    assert.deepEqual(who(event), ['driver1', 'lp', 'owner', 'tc'], event)
  }
})

test('a record with no owner goes to managers only', async () => {
  reset(); send('fuel_logged', null); await settle()
  assert.deepEqual(who('fuel_logged'), ['lp', 'owner', 'tc'])
})

test('an event for another project reaches nobody here', async () => {
  reset(); send('fuel_logged', 'driver1', B); await settle()
  assert.deepEqual(who('fuel_logged'), [])
})

test('project updates still reach every member', async () => {
  reset(); realtime.emitProjectEvent('project_updated', { projectId: A, data: {} }); await settle()
  assert.deepEqual(who('project_updated'), Object.keys(PEOPLE).sort())
})

test('AI budget changes are announced to the budget roles only', async () => {
  reset(); realtime.emitFinanceEvent(A, 'project_updated', { type: 'ai_budget_proposals_updated' }); await settle()
  assert.deepEqual(who('project_updated'), ['lp', 'owner'])
})

test('demoting a driver stops their transport events straight away', async () => {
  db.project_members.find(row => row.user_id === 'driver2').role = 'crew_member'
  await realtime.revokeProjectRealtime(A, 'driver2', false)
  reset(); send('fuel_logged', 'driver2'); await settle()
  assert.equal(who('fuel_logged').includes('driver2'), false)
})

test('removing a producer stops everything, including alerts', async () => {
  db.project_members.find(row => row.user_id === 'lp').status = 'suspended'
  await realtime.revokeProjectRealtime(A, 'lp', true)
  reset(); send('alert_created'); realtime.emitProjectEvent('project_updated', { projectId: A, data: {} }); await settle()
  assert.equal(who('alert_created').includes('lp'), false)
  assert.equal(who('project_updated').includes('lp'), false)
})
