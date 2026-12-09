// Approval Center decisions: `npm test` in backend/. Runs the real API against an in-memory database.
const assert = require('node:assert/strict')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const P = '11111111-1111-4111-8111-111111111111'
const PAY = '33333333-3333-4333-8333-333333333333'
const user = id => ({ id, email: `${id}@test.dev`, full_name: id })

const approval = (id, extra) => ({ id, project_id: P, type: 'other', department: 'production', requested_by: 'driver', request_title: id, status: 'pending', metadata: {}, ...extra })
const payout = (payout_id, status) => ({ payout_id, attendance_id: `att-${payout_id}`, amount: 500, type: 'Batta', status })
const attendance = payout_id => ({ attendance_id: `att-${payout_id}`, project_id: P, user_id: 'driver', created_at: new Date().toISOString() })
const batta = (id, payoutId) => approval(id, { type: 'batta', department: 'crew', approvable_table: 'wage_payouts', approvable_id: payoutId })

const ids = ['a', 'b', 'c', 'd']
const db = {
  users: ['owner', 'driver', 'pm'].map(user),
  projects: [{ id: P, owner_id: 'owner', name: 'P', is_archived: false, project_phase: 'production' }],
  project_members: [
    { id: 'm1', project_id: P, user_id: 'driver', role: 'driver', status: 'active' },
    { id: 'm2', project_id: P, user_id: 'pm', role: 'production_manager', status: 'active' },
  ],
  wage_payouts: ids.map(id => payout(id, 'Requested')),
  daily_attendance: ids.map(attendance),
  approvals: [
    ...ids.map(id => batta(`ap-${id}`, id)),
    approval('rejected-one', { status: 'rejected' }),
    approval('approved-one', { status: 'approved' }),
    approval('open-one'),
    approval('camera-one', { approvable_table: 'camera_requests', metadata: { cameraModuleType: 'camera_request', workflowStatus: 'pending_producer' } }),
  ],
}

let server
let base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  const app = loadApp(db)
  await new Promise(resolve => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const post = async (as, url) => (await fetch(base + url, { method: 'POST', headers: { Authorization: `Bearer ${as}`, 'Content-Type': 'application/json' }, body: '{}' })).status
const decide = (as, id, verb) => post(as, `/api/requests/${P}/${id}/${verb}`)
const status = (table, key, id) => db[table].find(row => row[key] === id).status

test('approving a batta request in the Approval Center approves the payout', async () => {
  assert.equal(await decide('owner', 'ap-a', 'approve'), 200)
  assert.equal(status('approvals', 'id', 'ap-a'), 'approved')
  assert.equal(status('wage_payouts', 'payout_id', 'a'), 'Approved')
  assert.equal(await post('owner', `/api/crew/batta/a/pay?projectId=${P}`), 200) // and it can now be paid
})

test('rejecting a batta request in the Approval Center rejects the payout for good', async () => {
  assert.equal(await decide('owner', 'ap-b', 'reject'), 200)
  assert.equal(status('wage_payouts', 'payout_id', 'b'), 'Rejected')
  assert.equal(await post('owner', `/api/crew/batta/b/approve?projectId=${P}`), 409) // cannot be revived in the Crew module
  assert.equal(await post('owner', `/api/crew/batta/b/pay?projectId=${P}`), 409) // or paid
  assert.equal(await decide('owner', 'ap-b', 'approve'), 409)
  assert.equal(status('wage_payouts', 'payout_id', 'b'), 'Rejected')
})

test('a payout decided in the Crew module cannot be flipped from the Approval Center', async () => {
  assert.equal(await post('owner', `/api/crew/batta/c/approve?projectId=${P}`), 200)
  assert.equal(status('approvals', 'id', 'ap-c'), 'approved')
  assert.equal(await decide('owner', 'ap-c', 'reject'), 409)
  assert.equal(status('wage_payouts', 'payout_id', 'c'), 'Approved')
})

test('a batta payout cannot be paid before it is approved', async () => {
  assert.equal(await post('owner', `/api/crew/batta/d/pay?projectId=${P}`), 409)
  assert.equal(status('wage_payouts', 'payout_id', 'd'), 'Requested')
})

test('a decided request cannot be decided again', async () => {
  assert.equal(await decide('owner', 'rejected-one', 'approve'), 409)
  assert.equal(status('approvals', 'id', 'rejected-one'), 'rejected')
  assert.equal(await decide('owner', 'approved-one', 'reject'), 409)
  assert.equal(status('approvals', 'id', 'approved-one'), 'approved')
  assert.equal(await decide('owner', 'open-one', 'approve'), 200)
  assert.equal(await decide('owner', 'open-one', 'approve'), 409)
  assert.equal(await decide('owner', 'open-one', 'reject'), 409)
  assert.equal(status('approvals', 'id', 'open-one'), 'approved')
})

test('people who are not production leadership still cannot decide', async () => {
  assert.equal(await decide('driver', 'ap-d', 'approve'), 403)
  assert.equal(status('wage_payouts', 'payout_id', 'd'), 'Requested')
})

test('camera approvals waiting for the producer still work', async () => {
  assert.equal(await decide('owner', 'camera-one', 'approve'), 200)
})
