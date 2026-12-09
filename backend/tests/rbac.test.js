// Role-based access: `npm test` in backend/. Runs the real API against an in-memory database.
const assert = require('node:assert/strict')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const ALL = ['dashboard', 'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe', 'accommodation', 'food-beverages', 'locations', 'approvals', 'reports', 'settings']

const DEPARTMENTS = ['transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe', 'accommodation', 'food-beverages', 'locations']

// Written out on purpose, not imported: changing what a role can open must also change this.
const EXPECTED = {
  executive_producer: ALL,
  line_producer: ALL,
  production_manager: ALL,
  production_coordinator: ['transport', 'accommodation', 'food-beverages'],
  first_ad: DEPARTMENTS, // every department, none of the screens that show the budget
  dop: ['camera', 'crew', 'food-beverages', 'locations', 'reports'],
  first_ac: DEPARTMENTS,
  camera_operator: ['camera', 'crew'],
  data_wrangler: ['camera', 'crew'],
  art_director: ['expenses', 'crew', 'food-beverages', 'locations', 'reports'],
  art_assistant: ['expenses', 'crew'],
  transport_captain: ['transport', 'food-beverages', 'locations', 'reports'],
  driver: ['transport', 'crew'],
  editor: ['camera', 'crew', 'food-beverages', 'locations', 'reports'],
  colorist: ['camera', 'crew'],
  costume_supervisor: ['wardrobe', 'crew', 'food-beverages', 'locations', 'reports'],
  wardrobe_stylist: ['wardrobe', 'crew'],
  actor_coordinator: ['actors', 'accommodation', 'crew', 'food-beverages', 'locations'],
  junior_artist_coordinator: ['actors', 'accommodation', 'crew'],
  crew_member: ['crew'],
}

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

// What each module's screen loads first.
const SCREENS = {
  dashboard: p => [`/api/activity?projectId=${p}`],
  transport: p => ['vehicles', 'trips', 'fuel'].map(name => `/api/${name}?projectId=${p}`),
  camera: p => ['wishlist', 'requests', 'logs', 'damage', 'alerts'].map(name => `/api/camera/${name}?projectId=${p}`),
  crew: p => ['dashboard', 'my-attendance', 'location'].map(name => `/api/crew/${name}?projectId=${p}`),
  expenses: p => ['expenses', 'props', 'set', 'alerts'].map(name => `/api/art/${name}?projectId=${p}`),
  actors: p => ['juniors', 'call-sheets', 'payments', 'look', 'alerts'].map(name => `/api/actors/${name}?projectId=${p}`),
  wardrobe: p => ['continuity', 'laundry', 'inventory', 'accessories', 'alerts'].map(name => `/api/wardrobe/${name}?projectId=${p}`),
  accommodation: p => ['hotels', 'allocations', 'reminders', 'travel-sync', 'alerts'].map(name => `/api/accommodation/${name}?projectId=${p}`),
  'food-beverages': p => [`/api/food-beverages/forecasts?projectId=${p}`],
  locations: p => [`/api/locations?projectId=${p}`, `/api/locations/dashboard?projectId=${p}`],
  approvals: p => [`/api/requests/${p}`, `/api/requests/${p}/history`, `/api/requests/${p}/kpis`],
  reports: p => ['summary', 'departments', 'burn-chart'].map(name => `/api/reports/${name}?projectId=${p}`),
  settings: p => [`/api/projects/${p}/planning`, `/api/projects/${p}/budget-allocation`],
}

const user = id => ({ id, email: `${id}@test.dev`, full_name: id })
const member = (project_id, user_id, role, extra) => ({ id: `${project_id}-${user_id}`, project_id, user_id, role, status: 'active', ...extra })
const project = (id, owner_id) => ({ id, owner_id, name: `Project ${id[0]}`, is_archived: false, invite_enabled: true, project_code: `CODE${id[0]}`, project_phase: 'production', budget: 750000 })

const roles = Object.keys(EXPECTED)
const db = {
  users: [...roles, 'owner', 'outsider', 'removed', 'both', 'liar', 'bogus', 'newcomer', 'founder'].map(user),
  projects: [project(A, 'owner'), project(B, 'founder')],
  project_members: [
    ...roles.map(role => member(A, role, role)),
    member(A, 'removed', 'executive_producer', { status: 'suspended' }),
    member(A, 'both', 'line_producer'),
    member(B, 'both', 'driver'),
    // Stored access level and department disagree with the role.
    member(A, 'liar', 'driver', { access_role: 'EP', department: 'production' }),
    member(A, 'bogus', 'made_up_role', { access_role: 'EP', department: 'production' }),
  ],
  project_join_requests: [{ id: 'old', project_id: A, user_id: 'removed', role_requested: 'executive_producer', status: 'approved' }],
  alerts: ['system', 'transport', 'camera', 'approvals'].map(source => ({ id: source, project_id: A, source, status: 'open', severity: 'info' })),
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

async function call(as, url, method = 'GET', body) {
  const response = await fetch(base + url, {
    method,
    headers: { ...(as && { Authorization: `Bearer ${as}` }), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

const membershipOf = async (as, projectId) => (await call(as, '/api/projects')).body.projects.find(item => item.projectId === projectId)

/** Every screen in `allowed` loads; every other one is refused. */
async function assertAccess(as, projectId, allowed) {
  for (const [module, urls] of Object.entries(SCREENS)) {
    for (const url of urls(projectId)) {
      const { status } = await call(as, url)
      if (allowed.includes(module)) assert.notEqual(status, 403, `${as} should open ${url}`)
      else assert.equal(status, 403, `${as} must not open ${url}`)
    }
  }
}

for (const role of roles) {
  test(`${role} opens exactly its modules`, async () => {
    assert.deepEqual([...(await membershipOf(role, A)).modules].sort(), [...EXPECTED[role]].sort())
    await assertAccess(role, A, EXPECTED[role])
  })
}

test('no access without an active membership', async () => {
  assert.equal((await call(null, `/api/camera/logs?projectId=${A}`)).status, 401)
  await assertAccess('outsider', A, [])
  await assertAccess('removed', A, []) // suspended, with an old approved join request
  await assertAccess('transport_captain', B, []) // member of A only
})

test('the owner is the producer even without a membership row', async () => {
  await assertAccess('owner', A, ALL)
})

test('a role on one project gives nothing on another', async () => {
  await assertAccess('both', A, ALL)
  await assertAccess('both', B, EXPECTED.driver)
  assert.equal((await membershipOf('both', B)).role, 'Driver')
})

test('access follows the role, not stored access level or department', async () => {
  await assertAccess('liar', A, EXPECTED.driver)
  const row = await membershipOf('liar', A)
  assert.deepEqual([row.accessRole, row.department], ['DRIVER', 'transport'])
  await assertAccess('bogus', A, [])
})

test('conflicting project ids are rejected', async () => {
  assert.equal((await call('both', `/api/vehicles?projectId=${A}`, 'POST', { projectId: B })).status, 400)
  assert.equal((await call('both', `/api/projects/${A}/planning?projectId=${B}`)).status, 400)
})

test('alerts are limited to the modules a role can open', async () => {
  const { body } = await call('transport_captain', `/api/alerts?projectId=${A}`)
  assert.deepEqual(body.alerts.map(alert => alert.source).sort(), ['system', 'transport'])
  assert.equal((await call('transport_captain', `/api/alerts/camera/acknowledge?projectId=${A}`, 'POST')).status, 404)
})

test('new account joins as Transport Captain and is approved by the producer', async () => {
  const joined = await call('newcomer', '/api/projects/join', 'POST', { codeOrToken: 'CODE1', roleRequested: 'Transport Captain', department: 'camera' })
  assert.equal(joined.body.joinStatus, 'pending')
  // Not approved yet: no budget or crew numbers.
  const pending = (await call('newcomer', '/api/projects/join-requests')).body.requests[0]
  for (const shown of [joined.body.project, pending.projectDetails]) {
    assert.deepEqual(Object.keys(shown).filter(key => !['id', 'location', 'name', 'ownerName', 'status'].includes(key)), [])
  }
  const request = db.project_join_requests.find(item => item.user_id === 'newcomer')
  assert.deepEqual([request.department, request.access_role_requested], ['transport', 'HOD'])
  await assertAccess('newcomer', A, [])

  for (const reviewer of ['newcomer', 'transport_captain', 'production_manager']) {
    assert.equal((await call(reviewer, `/api/projects/join-requests/${request.id}`, 'PATCH', { status: 'approved' })).status, 403)
  }
  assert.equal((await call('owner', `/api/projects/join-requests/${request.id}`, 'PATCH', { status: 'approved' })).status, 200)
  await assertAccess('newcomer', A, EXPECTED.transport_captain)
})

test('anyone can start a project and leads it, with no change elsewhere', async () => {
  const created = await call('crew_member', '/api/projects', 'POST', { name: 'My short film', budgetUSD: 100 })
  assert.ok(created.status < 300, `create returned ${created.status}`)
  const mine = (await call('crew_member', '/api/projects')).body.projects.find(item => item.projectId !== A)
  assert.equal(mine.role, 'Executive Producer')
  await assertAccess('crew_member', A, EXPECTED.crew_member)
})

test('the account carries no role', async () => {
  const { body } = await call('dop', '/api/auth/me')
  assert.deepEqual(Object.keys(body.user).filter(key => /role|department/i.test(key)), [])
})

test('1st AD sees every department but never the project budget; the producer still does', async () => {
  const listed = async as => (await membershipOf(as, A)).project
  const single = async as => (await call(as, `/api/projects/${A}`)).body.project
  const progress = async as => (await call(as, `/api/projects/${A}/progress`)).body

  for (const view of [await listed('first_ad'), await single('first_ad')]) {
    assert.deepEqual([view.budgetUSD, view.spentAmount, view.progressPercent, view.isOverBudget, view.budgetHidden], [0, 0, 0, false, true])
  }
  assert.deepEqual(await progress('first_ad'), { progress: 0, spent: 0, budget: 0, isOverBudget: false, overBudgetAmount: 0, budgetHidden: true })
  assert.doesNotMatch(JSON.stringify([await listed('first_ad'), await single('first_ad'), await progress('first_ad')]), /750000/)

  for (const viewer of ['executive_producer', 'first_ac', 'crew_member']) {
    assert.equal((await single(viewer)).budgetUSD, 750000, `${viewer} is not a budget-hidden role`)
    assert.equal((await single(viewer)).budgetHidden, undefined)
  }
  assert.equal((await progress('executive_producer')).budget, 750000)
})
