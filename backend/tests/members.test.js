// Managing the team: list, change role, remove. `npm test` in backend/.
const assert = require('node:assert/strict')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const user = id => ({ id, email: `${id}@test.dev`, full_name: id })
const member = (project_id, user_id, role, extra) => ({ id: `${project_id}-${user_id}`, project_id, user_id, role, status: 'active', ...extra })

const db = {
  users: ['owner', 'ep', 'lp', 'pm', 'driver', 'tc', 'outsider', 'bowner', 'bdriver'].map(user),
  projects: [
    { id: A, owner_id: 'owner', name: 'A', is_archived: false, invite_enabled: true, project_code: 'CODEA', project_phase: 'production' },
    { id: B, owner_id: 'bowner', name: 'B', is_archived: false, invite_enabled: true, project_code: 'CODEB', project_phase: 'production' },
  ],
  project_members: [
    member(A, 'owner', 'executive_producer', { is_owner: true }),
    member(A, 'ep', 'executive_producer'),
    member(A, 'lp', 'line_producer'),
    member(A, 'pm', 'production_manager'),
    member(A, 'driver', 'driver'),
    member(A, 'tc', 'transport_captain'),
    member(B, 'bowner', 'executive_producer', { is_owner: true }),
    member(B, 'bdriver', 'driver'),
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

async function call(as, method, url, body) {
  const response = await fetch(base + url, { method, headers: { Authorization: `Bearer ${as}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) })
  return { status: response.status, body: await response.json().catch(() => null) }
}
const rowOf = (project, id) => db.project_members.find(row => row.project_id === project && row.user_id === id)
const members = async as => (await call(as, 'GET', `/api/projects/${A}/members`)).body.members
const setRole = (as, id, role, project = A) => call(as, 'PATCH', `/api/projects/${project}/members/${id}`, { role })
const remove = (as, id, project = A) => call(as, 'DELETE', `/api/projects/${project}/members/${id}`)
const modules = async (as, project) => (await call(as, 'GET', '/api/projects')).body.projects.find(item => item.projectId === project)?.modules

test('only producers can see or manage the team', async () => {
  for (const as of ['pm', 'driver', 'tc', 'outsider']) {
    assert.equal((await call(as, 'GET', `/api/projects/${A}/members`)).status, 403, as)
    assert.equal((await remove(as, 'driver')).status, 403, as)
    assert.equal((await setRole(as, 'driver', 'DOP')).status, 403, as)
  }
  for (const as of ['owner', 'ep', 'lp']) assert.equal((await call(as, 'GET', `/api/projects/${A}/members`)).status, 200, as)
})

test('the list shows who each person is and what the viewer may do to them', async () => {
  const list = await members('ep')
  const by = id => list.find(item => item.userId === id)
  assert.equal(list.length, 6)
  assert.deepEqual([by('owner').isOwner, by('owner').canManage], [true, false])
  assert.deepEqual([by('ep').isYou, by('ep').canManage], [true, false])
  assert.equal(by('lp').canManage, false) // only the owner may touch another producer
  assert.equal(by('driver').canManage, true)
  assert.equal(by('driver').role, 'Driver')
  assert.equal(by('driver').email, 'driver@test.dev')
  assert.equal((await members('owner')).find(item => item.userId === 'lp').canManage, true)
})

test('changing a role changes access straight away', async () => {
  assert.deepEqual((await modules('driver', A)).sort(), ['crew', 'screenplay', 'transport'])
  assert.equal((await setRole('ep', 'driver', 'DOP')).status, 200)
  const row = rowOf(A, 'driver')
  assert.deepEqual([row.role, row.access_role, row.department], ['dop', 'HOD', 'camera'])
  assert.deepEqual((await modules('driver', A)).sort(), ['camera', 'crew', 'food-beverages', 'locations', 'screenplay'])
  assert.equal((await call('driver', 'GET', `/api/vehicles?projectId=${A}`)).status, 403)
})

test('nobody can raise themselves or others to producer, or touch the owner, unless they own the project', async () => {
  assert.equal((await setRole('ep', 'pm', 'Line Producer')).status, 403)
  assert.equal((await setRole('ep', 'pm', 'Executive Producer')).status, 403)
  assert.equal((await setRole('ep', 'lp', 'Crew Member')).status, 403)
  assert.equal((await setRole('ep', 'owner', 'Crew Member')).status, 403)
  assert.equal((await setRole('lp', 'owner', 'Crew Member')).status, 403)
  assert.equal((await setRole('owner', 'owner', 'Crew Member')).status, 403)
  assert.equal((await setRole('ep', 'ep', 'Crew Member')).status, 403)
  assert.equal(rowOf(A, 'owner').role, 'executive_producer')
  assert.equal(rowOf(A, 'lp').role, 'line_producer')
  assert.equal((await setRole('owner', 'pm', 'Line Producer')).status, 200) // the owner can
  assert.equal(rowOf(A, 'pm').role, 'line_producer')
  assert.equal((await setRole('owner', 'pm', 'Production Manager')).status, 200)
})

test('an unknown role is refused', async () => {
  assert.equal((await setRole('owner', 'tc', 'Supreme Leader')).status, 400)
  assert.equal(rowOf(A, 'tc').role, 'transport_captain')
})

test('removing someone ends their access at once and keeps the record', async () => {
  assert.equal((await remove('ep', 'tc')).status, 200)
  assert.equal(rowOf(A, 'tc').status, 'suspended')
  assert.equal(await modules('tc', A), undefined)
  for (const url of ['/api/vehicles', '/api/locations', '/api/reports/summary']) assert.equal((await call('tc', 'GET', `${url}?projectId=${A}`)).status, 403)
  assert.equal((await members('owner')).some(item => item.userId === 'tc'), false)
  assert.equal((await remove('ep', 'tc')).status, 404) // already gone
  assert.equal((await setRole('ep', 'tc', 'Driver')).status, 404)
})

test('the owner and other producers cannot be removed by a non-owner; nobody removes themselves', async () => {
  for (const [as, target] of [['ep', 'owner'], ['lp', 'owner'], ['ep', 'lp'], ['lp', 'ep'], ['owner', 'owner'], ['ep', 'ep']]) {
    assert.equal((await remove(as, target)).status, 403, `${as} removing ${target}`)
  }
  assert.equal(rowOf(A, 'owner').status, 'active')
  assert.equal((await remove('owner', 'lp')).status, 200) // the owner may remove a producer
})

test("one project's producer cannot manage another project's team", async () => {
  assert.equal((await call('ep', 'GET', `/api/projects/${B}/members`)).status, 403)
  assert.equal((await remove('ep', 'bdriver', B)).status, 403)
  assert.equal((await setRole('ep', 'bdriver', 'DOP', B)).status, 403)
  assert.equal((await remove('ep', 'bdriver', A)).status, 404) // not a member of A, even though the id is real
  assert.equal(rowOf(B, 'bdriver').status, 'active')
  assert.equal(rowOf(B, 'bdriver').role, 'driver')
})

test('a removed person can ask to join again and is approved as usual', async () => {
  const joined = await call('tc', 'POST', '/api/projects/join', { codeOrToken: 'CODEA', roleRequested: 'Transport Captain' })
  assert.equal(joined.body.joinStatus, 'pending')
  assert.equal(await modules('tc', A), undefined)
  const request = db.project_join_requests.find(item => item.user_id === 'tc')
  assert.equal((await call('tc', 'PATCH', `/api/projects/join-requests/${request.id}`, { status: 'approved' })).status, 403)
  assert.equal((await call('owner', 'PATCH', `/api/projects/join-requests/${request.id}`, { status: 'approved' })).status, 200)
  assert.deepEqual((await modules('tc', A)).sort(), ['food-beverages', 'locations', 'screenplay', 'transport'])
})
