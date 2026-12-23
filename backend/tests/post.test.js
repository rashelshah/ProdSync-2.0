// Post Production: who may do what, vendors kept apart, outsiders kept out of the rest. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const { io: connect } = require(path.join(__dirname, '../../prodsync-app/node_modules/socket.io-client'))

// Access tokens are user ids here, and the API checks that ids are uuids.
const names = {}
const id = name => (names[name] ??= `00000000-0000-4000-8000-${String(Object.keys(names).length + 1).padStart(12, '0')}`)
const A = id('project A')
const B = id('project B')
const VFX_A = id('vendor VFX A')
const VFX_B = id('vendor VFX B')

const member = (project_id, name, role, post_role = null, vendor_id = null) =>
  ({ id: id(`${project_id} ${name}`), project_id, user_id: id(name), role, post_role, vendor_id, status: 'active' })
const project = (key, name, owner) => ({
  id: key, owner_id: id(owner), name, is_archived: false, project_phase: 'production', budget: 750000, client: 'Secret Client', description: 'Secret plot', project_code: `CODE${name}`, invite_enabled: true,
})

const PEOPLE = [
  member(A, 'owner', 'executive_producer'),
  member(A, 'ep', 'executive_producer'),
  member(A, 'lp', 'line_producer'),
  member(A, 'supervisor', 'post_member', 'post_supervisor'),
  member(A, 'vfx head', 'post_member', 'vfx_supervisor'),
  member(A, 'chief editor', 'editor', 'chief_editor'),
  member(A, 'vfx crew', 'post_member', 'vfx_coordinator'),
  member(A, 'vendor A', 'post_member', 'vfx_vendor', VFX_A),
  member(A, 'vendor A2', 'post_member', 'vfx_vendor', VFX_A),
  member(A, 'vendor B', 'post_member', 'vfx_vendor', VFX_B),
  member(A, 'qc', 'post_member', 'qc_operator'),
  member(A, 'showrunner', 'post_member', 'showrunner'),
  member(A, 'ott exec', 'post_member', 'ott_post_executive'),
  member(A, 'accountant', 'post_member', 'post_accountant'),
  member(A, 'ott auditor', 'post_member', 'external_ott_auditor'),
  member(A, 'driver', 'driver'),
  member(A, 'camera', 'camera_operator'),
  // Rows that must never grant anything.
  member(A, 'vendor without vendor', 'post_member', 'vfx_vendor', null),
  member(A, 'crew posing as vendor', 'driver', 'vfx_vendor', VFX_A),
  member(A, 'bogus role', 'post_member', 'constructor'),
  member(B, 'b owner', 'executive_producer'),
  member(B, 'b supervisor', 'post_member', 'post_supervisor'),
]
const db = {
  projects: [project(A, 'A', 'owner'), project(B, 'B', 'b owner')],
  project_members: PEOPLE,
  users: [...new Set(PEOPLE.map(row => row.user_id)), ...['new vendor', 'new editor', 'new auditor', 'late', 'outsider', 'busy'].map(id)].map(key => ({ id: key, email: `${key}@test.dev`, full_name: null })),
  project_vendors: [
    { id: VFX_A, project_id: A, name: 'VFX House A', phone: '999', bank_upi_ref: 'bank', default_rate: 5000, post_vendor_type: 'vfx_vendor' },
    { id: VFX_B, project_id: A, name: 'VFX House B', post_vendor_type: 'vfx_vendor' },
    { id: id('ledger vendor'), project_id: A, name: 'Dub Studio' },
  ],
  post_units: [], post_audit_logs: [], post_flags: [], post_invites: [],
}
for (const user of db.users) user.full_name = Object.keys(names).find(name => names[name] === user.id)

let server, base, roles, access
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  const app = loadApp(db)
  roles = require(path.join(__dirname, '../src/utils/postRoles.ts'))
  access = require(path.join(__dirname, '../src/services/project-access.service.ts'))
  server = http.createServer(app)
  require(path.join(__dirname, '../src/realtime/socket.ts')).initializeRealtimeServer(server)
  await new Promise(resolve => server.listen(0, resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

async function call(as, method, url, body) {
  const response = await fetch(base + url, { method, headers: { Authorization: `Bearer ${id(as)}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) })
  const text = await response.text()
  let json = null
  try { json = JSON.parse(text) } catch { /* csv */ }
  return { status: response.status, body: json, text }
}
const post = (as, method, url, body) => call(as, method, `/api/projects/${A}/post${url}`, body)

// The client's sheet, written out on purpose: changing what a tier may do must also change this.
const AREAS = ['setup', 'media', 'pipeline', 'deliverables', 'legal', 'finance', 'overheads', 'audit']
const MATRIX = {
  admin: ['read manage team', 'read write manage', 'read write manage', 'read write submit approve manage', 'read write approve manage', 'read write submit verify approve manage', 'read approve lock', 'read'],
  dept_head: ['read team', 'read write manage', 'read write manage', 'read submit', 'read write', 'read submit verify', 'read verify', 'read'],
  crew: ['', 'read write', 'read write', 'read write', '', '', 'read submit', ''],
  vendor: ['', 'read', 'read write', 'read write', 'read write', 'read submit', 'read submit', ''],
  qc: ['', 'read', 'read', 'read approve', 'read approve', '', '', 'read'],
  executive: ['read team', 'read', 'read comment', 'read sign_off', 'read approve', 'read approve', 'read', 'read'],
  auditor: ['read', 'read', 'read', 'read', 'read flag', 'read flag', 'read flag', 'read export flag'],
}
const TIER_OF = {
  admin: ['supervisor', 'lp'], dept_head: ['vfx head', 'chief editor'], crew: ['vfx crew'], vendor: ['vendor A', 'vendor B'],
  qc: ['qc'], executive: ['ep', 'showrunner'], auditor: ['accountant', 'ott auditor'],
}

test('all 7 tiers have exactly the access in the client\'s sheet, across all 8 sub-modules', async () => {
  assert.equal(Object.keys(MATRIX).length, 7)
  for (const [tier, people] of Object.entries(TIER_OF)) {
    for (const name of people) {
      const { status, body } = await post(name, 'GET', '')
      assert.equal(status, 200, name)
      assert.equal(body.me.tier, tier, name)
      AREAS.forEach((area, index) => assert.equal((body.me.areas[area] ?? []).join(' '), MATRIX[tier][index], `${name}: ${area}`))
    }
  }
})

test('an OTT executive gets sign-off but no team, vendors or money', async () => {
  const { areas } = (await post('ott exec', 'GET', '')).body.me
  assert.deepEqual(Object.keys(areas).sort(), ['audit', 'deliverables', 'legal', 'media', 'pipeline'])
  assert.ok(areas.deliverables.includes('sign_off'))
  assert.equal((await post('ott exec', 'GET', '/team')).status, 403)
  assert.equal((await post('ott exec', 'GET', '/units')).status, 200)
})

test('every role in the sheet belongs to a known tier, and vendor keys match the database rule', () => {
  for (const [key, role] of Object.entries(roles.POST_ROLES)) {
    assert.ok(MATRIX[role.tier], key)
    assert.equal(key.endsWith('_vendor'), role.tier === 'vendor', key)
    if (['dept_head', 'crew', 'vendor'].includes(role.tier)) assert.ok(role.department, key)
  }
})

test('broken or mismatched rows open nothing', async () => {
  for (const name of ['vendor without vendor', 'crew posing as vendor', 'bogus role', 'driver', 'b supervisor', 'outsider']) {
    for (const url of ['', '/units', '/team', '/audit', '/flags']) assert.equal((await post(name, 'GET', url)).status, 403, `${name} ${url}`)
  }
})

test('Post-only people cannot open anything else on the project, read it, or get its live updates', async () => {
  const elsewhere = [
    `/api/projects/${A}/invite-info`, `/api/projects/${A}/phase-history`, `/api/projects/${A}/progress`, `/api/projects/${A}/asset-wrap-check`,
    `/api/projects/${A}/members`, `/api/projects/${A}/vendors`, `/api/projects/${A}/access`, `/api/projects/${A}/screenplay/scenes`,
    `/api/alerts?projectId=${A}`, `/api/activity?projectId=${A}`, `/api/files/${A}/signed?path=x`, `/api/requests/${A}`, `/api/reports/summary?projectId=${A}`,
    ...['vehicles', 'trips', 'fuel', 'transport-alerts'].map(name => `/api/${name}?projectId=${A}`),
    `/api/camera/wishlist?projectId=${A}`, `/api/crew/dashboard?projectId=${A}`, `/api/art/expenses?projectId=${A}`, `/api/actors/juniors?projectId=${A}`,
    `/api/wardrobe/inventory?projectId=${A}`, `/api/accommodation/hotels?projectId=${A}`, `/api/food-beverages/forecasts?projectId=${A}`, `/api/locations?projectId=${A}`,
  ]
  for (const name of ['vendor A', 'ott exec', 'ott auditor', 'supervisor']) {
    for (const url of elsewhere) assert.equal((await call(name, "GET", url)).status, 403, `${name} ${url}`)

    const [row] = (await call(name, 'GET', '/api/projects')).body.projects
    assert.deepEqual(row.modules, ['post'])
    // The sidebar goes by this, so it has to be what the overview says.
    const { tier, areas } = (await call(name, 'GET', `/api/projects/${A}/post`)).body.me
    assert.deepEqual(row.post, { tier, areas })
    assert.equal(row.project.budgetUSD, 0)
    assert.equal(row.project.client, '')
    assert.equal(row.project.description, '')

    const socket = connect(base, { auth: { token: id(name) }, transports: ['websocket'] })
    const got = []
    socket.on('project_updated', payload => got.push(payload))
    await new Promise((resolve, reject) => { socket.on('connect', resolve); socket.on('connect_error', reject) })
    await new Promise(resolve => socket.emit('project:subscribe', A, resolve))
    require(path.join(__dirname, '../src/realtime/socket.ts')).emitProjectEvent('project_updated', { projectId: A })
    await new Promise(resolve => setTimeout(resolve, 100))
    socket.close()
    assert.deepEqual(got, [], name)
  }
})

test('nothing of vendor B reaches vendor A', async () => {
  for (const url of ['', '/units', '/team', '/audit', '/flags', '/audit/export']) {
    const { text } = await post('vendor A', 'GET', url)
    assert.ok(!text.includes('VFX House B') && !text.includes(VFX_B) && !text.includes(id('vendor B')), url)
  }
  assert.equal((await post('vendor A', 'GET', '')).body.me.vendorName, 'VFX House A')
  assert.equal((await access.getProjectAccess(A, id('vendor A'))).post.vendorId, VFX_A)
})

test('episodes: admins manage them, dates must be in order, others only read', async () => {
  const unit = { kind: 'episode', number: 1, title: 'Pilot', pictureLockDate: '2027-01-10', finishingDate: '2027-02-10', deliveryDate: '2027-03-10' }
  for (const name of ['vfx head', 'vfx crew', 'vendor A', 'qc', 'ep', 'accountant']) assert.equal((await post(name, 'POST', '/units', unit)).status, 403, name)
  const created = await post('supervisor', 'POST', '/units', unit)
  assert.equal(created.status, 201)
  const url = `/units/${created.body.unit.id}`
  assert.equal((await post('supervisor', 'POST', '/units', { ...unit, number: 2, deliveryDate: '2027-01-01' })).status, 400)
  assert.equal((await post('supervisor', 'POST', '/units', { ...unit, number: 2, deliveryDate: '2027-02-31x' })).status, 400)
  // The check covers dates that were saved earlier, not just the one being sent.
  assert.equal((await post('supervisor', 'PATCH', url, { pictureLockDate: '2027-05-01' })).status, 400)
  assert.equal((await post('lp', 'PATCH', url, { title: 'Pilot, part 1' })).status, 200)
  assert.equal((await post('qc', 'GET', '/units')).body.units[0].title, 'Pilot, part 1')
  assert.deepEqual((await post('vendor A', 'GET', '/units')).body.units, [])
  assert.equal((await call('b supervisor', 'PATCH', `/api/projects/${B}/post${url}`, { title: 'x' })).status, 404)
  assert.equal((await post('owner', 'DELETE', url)).status, 200)
  assert.deepEqual((await post('qc', 'GET', '/units')).body.units, [])
})

test('heads run only their own department\'s crew; only in-house executives name admins and approvers', async () => {
  const give = (as, name, postRole) => post(as, 'POST', '/team', { userId: id(name), postRole }).then(response => response.status)
  assert.equal(await give('vfx head', 'camera', 'dialogue_editor'), 403)
  assert.equal(await give('vfx head', 'camera', 'vfx_supervisor'), 403)
  assert.equal(await give('vfx head', 'camera', 'vfx_coordinator'), 200)
  assert.equal(await give('chief editor', 'camera', 'offline_editor'), 403, 'cannot take another department\'s person')
  assert.equal((await post('chief editor', 'DELETE', `/team/${id('camera')}`)).status, 403)
  assert.equal(await give('supervisor', 'camera', 'post_supervisor'), 403)
  assert.equal(await give('supervisor', 'camera', 'showrunner'), 403)
  assert.equal(await give('supervisor', 'camera', 'vfx_vendor'), 400)
  assert.equal(await give('ott exec', 'camera', 'post_supervisor'), 403)
  assert.equal(await give('ep', 'camera', 'post_supervisor'), 403, 'an executive does not run the crew')
  assert.equal(await give('ep', 'driver', 'assistant_post_head'), 200)
  assert.equal(await give('supervisor', 'supervisor', 'post_accountant'), 403)
  assert.equal(await give('supervisor', 'lp', 'qc_operator'), 409)
  assert.equal(await give('supervisor', 'vendor A', 'vfx_coordinator'), 409)
  for (const name of ['vfx crew', 'vendor A', 'qc', 'accountant']) assert.equal(await give(name, 'camera', 'vfx_coordinator'), 403, name)

  const team = (await post('vfx head', 'GET', '/team')).body
  assert.deepEqual(team.members.map(row => row.name).sort(), ['camera', 'vfx crew', 'vfx head'])
  assert.deepEqual(team.vendors, [])
  assert.equal((await post('vfx head', 'DELETE', `/team/${id('camera')}`)).status, 200)
  assert.equal((await call('camera', 'GET', `/api/camera/wishlist?projectId=${A}`)).status, 200, 'keeps their production role')
  assert.equal((await post('ep', 'DELETE', `/team/${id('driver')}`)).status, 200)
  assert.equal((await post('supervisor', 'DELETE', `/team/${id('owner')}`)).status, 403)
})

test('vendor details stay in the producers\' ledger', async () => {
  const { text, body } = await post('supervisor', 'GET', '/team')
  assert.ok(!text.includes('bank') && !text.includes('999') && !text.includes('5000'))
  assert.deepEqual(body.ledgerVendors.map(vendor => vendor.name), ['Dub Studio'])
})

test('a vendor link works once, lands the person inside that vendor only, and leaves no usable token behind', async () => {
  assert.equal((await post('supervisor', 'POST', '/invites', { postRole: 'vfx_vendor' })).status, 400)
  assert.equal((await post('supervisor', 'POST', '/invites', { postRole: 'sound_vendor', vendorId: VFX_A })).status, 400)
  assert.equal((await post('vfx head', 'POST', '/invites', { postRole: 'vfx_vendor', vendorId: VFX_A })).status, 403)
  const { status, body: { token } } = await post('supervisor', 'POST', '/invites', { postRole: 'vfx_vendor', vendorId: VFX_A })
  assert.equal(status, 201)
  assert.ok(!JSON.stringify(db.post_invites).includes(token) && !JSON.stringify(db.post_audit_logs).includes(token))

  const preview = await call('new vendor', 'GET', `/api/post-invites/${token}`)
  assert.deepEqual([preview.body.projectName, preview.body.vendorName], ['A', 'VFX House A'])
  assert.equal((await call('driver', 'POST', `/api/post-invites/${token}/accept`)).status, 409, 'crew cannot become a vendor')
  assert.equal((await call('vendor B', 'POST', `/api/post-invites/${token}/accept`)).status, 409, 'nor can another vendor switch')
  const both = await Promise.all(['new vendor', 'late'].map(name => call(name, 'POST', `/api/post-invites/${token}/accept`)))
  assert.deepEqual(both.map(response => response.status).sort(), [201, 410])
  const winner = both[0].status === 201 ? 'new vendor' : 'late'
  assert.equal((await post(winner, 'GET', '')).body.me.vendorName, 'VFX House A')
  assert.equal((await call('outsider', 'POST', `/api/post-invites/${token}/accept`)).status, 410)
})

test('expired and cancelled links are refused', async () => {
  const { body: { token } } = await post('vfx head', 'POST', '/invites', { postRole: 'vfx_coordinator' })
  const invite = db.post_invites.at(-1)
  assert.equal((await post('chief editor', 'DELETE', `/invites/${invite.id}`)).status, 403)
  const expiry = invite.expires_at
  invite.expires_at = new Date(Date.now() - 1000).toISOString()
  assert.equal((await call('new editor', 'POST', `/api/post-invites/${token}/accept`)).status, 410)
  invite.expires_at = expiry
  assert.equal((await post('vfx head', 'DELETE', `/invites/${invite.id}`)).status, 200)
  assert.equal((await call('new editor', 'POST', `/api/post-invites/${token}/accept`)).status, 410)
})

test('auditors do not use up a Free plan, in-house staff do', async () => {
  const other = key => ({ id: key, owner_id: id('b owner'), name: 'X', is_archived: false })
  for (const name of ['p1', 'p2']) {
    db.projects.push(other(id(name)))
    db.project_members.push(member(id(name), 'busy', 'driver'))
  }
  const invite = async postRole => (await post('supervisor', 'POST', '/invites', { postRole })).body.token
  assert.equal((await call('busy', 'POST', `/api/post-invites/${await invite('qc_operator')}/accept`)).status, 403)
  assert.equal((await call('busy', 'POST', `/api/post-invites/${await invite('post_accountant')}/accept`)).status, 201)
  assert.equal((await call('busy', 'GET', '/api/projects')).body.projectQuota.used, 2)
})

test('ending a vendor\'s access removes all its people and links', async () => {
  const { body: { vendor } } = await post('supervisor', 'POST', '/vendors', { type: 'sound_vendor', vendorId: id('ledger vendor') })
  assert.equal(vendor.name, 'Dub Studio')
  const link = async () => (await post('supervisor', 'POST', '/invites', { postRole: 'sound_vendor', vendorId: vendor.id })).body.token
  const [used, unused] = [await link(), await link()]
  assert.equal((await call('outsider', 'POST', `/api/post-invites/${used}/accept`)).status, 201)
  assert.equal((await post('outsider', 'GET', '')).status, 200)
  assert.equal((await post('supervisor', 'DELETE', `/vendors/${vendor.id}`)).status, 200)
  assert.equal((await post('outsider', 'GET', '')).status, 403)
  assert.equal((await call('late', 'POST', `/api/post-invites/${unused}/accept`)).status, 410)
})

test('the project team screen leaves Post-only people to Post Production', async () => {
  assert.ok(!(await call('lp', 'GET', `/api/projects/${A}/members`)).text.includes(id('vendor A')))
  assert.equal((await call('lp', 'PATCH', `/api/projects/${A}/members/${id('vendor A')}`, { role: 'Driver' })).status, 409)
})

test('removing someone from the whole project also ends their post role', async () => {
  db.project_members.push(member(A, 'new editor', 'editor', 'offline_editor'))
  assert.equal((await call('lp', 'DELETE', `/api/projects/${A}/members/${id('new editor')}`)).status, 200)
  const row = db.project_members.find(item => item.user_id === id('new editor'))
  assert.deepEqual([row.status, row.post_role], ['suspended', null])
})

test('the audit trail: heads see their department, QC its own logs, crew and vendors nothing, and nobody can write to it', async () => {
  const entries = async name => (await post(name, 'GET', '/audit')).body.entries
  assert.ok((await entries('supervisor')).some(entry => entry.action === 'invited'))
  const head = await entries('vfx head')
  assert.ok(head.length > 0 && head.every(entry => entry.department === 'vfx'))
  assert.deepEqual(await entries('qc'), [])
  assert.deepEqual(await entries('ott exec'), [], 'setup entries name the team and vendors')
  for (const name of ['vfx crew', 'vendor A']) assert.equal((await post(name, 'GET', '/audit')).status, 403)
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) assert.equal((await post('supervisor', method, '/audit', {})).status, 404)
})

test('only auditors export, and the file cannot run formulas', async () => {
  for (const name of ['supervisor', 'ep', 'vfx head']) assert.equal((await post(name, 'GET', '/audit/export')).status, 403, name)
  db.post_audit_logs.push({ id: id('evil'), project_id: A, actor_name: '=HYPERLINK("x")', actor_role: 'r', area: 'setup', action: 'a', entity: 'e', entity_label: 'l', details: {}, created_at: '2026-01-01T00:00:00Z' })
  const { status, text } = await post('accountant', 'GET', '/audit/export')
  assert.equal(status, 200)
  assert.ok(text.includes('"\'=HYPERLINK(""x"")"'))
  assert.equal(db.post_audit_logs.at(-1).action, 'exported the audit trail for')
})

test('auditors flag, admins resolve once', async () => {
  const flag = { area: 'finance', note: 'Invoice total does not match the PO' }
  for (const name of ['supervisor', 'ep', 'vfx head', 'vfx crew', 'vendor A', 'qc']) assert.equal((await post(name, 'POST', '/flags', flag)).status, 403, name)
  assert.equal((await post('accountant', 'POST', '/flags', { ...flag, area: 'pipeline' })).status, 403)
  const { status, body } = await post('accountant', 'POST', '/flags', flag)
  assert.equal(status, 201)
  assert.equal((await post('ott auditor', 'POST', '/flags', { auditLogId: db.post_audit_logs[0].id, note: 'Who approved this?' })).status, 201)
  assert.equal((await post('supervisor', 'GET', '')).body.openFlags, 2)
  assert.equal((await post('vfx head', 'GET', '/flags')).status, 403)
  assert.equal((await post('accountant', 'POST', `/flags/${body.id}/resolve`, { note: 'Fixed it' })).status, 403)
  assert.equal((await post('supervisor', 'POST', `/flags/${body.id}/resolve`, { note: 'Vendor sent a corrected bill' })).status, 200)
  assert.equal((await post('supervisor', 'POST', `/flags/${body.id}/resolve`, { note: 'Again' })).status, 409)
})

// ─── Edge cases ──────────────────────────────────────────────────────────────

const addPerson = (name, role, postRole, vendorId) => {
  db.users.push({ id: id(name), email: `${id(name)}@test.dev`, full_name: name })
  if (role) db.project_members.push(member(A, name, role, postRole, vendorId))
}
const link = async (as, body) => (await post(as, 'POST', '/invites', body)).body.token
const accept = (name, token) => call(name, 'POST', `/api/post-invites/${token}/accept`)

test('episodes: awkward input is refused with a clear answer, never a crash', async () => {
  const good = { kind: 'reel', number: 5 }
  const bad = [
    {}, { number: 5 }, { kind: 'reel' }, { kind: 'season', number: 1 }, { kind: 'reel', number: 0 }, { kind: 'reel', number: -1 }, { kind: 'reel', number: 1000 },
    { kind: 'reel', number: 1.5 }, { kind: 'reel', number: 'five' }, { ...good, title: 'x'.repeat(201) }, { ...good, title: null },
    { ...good, deliveryDate: '2027-02-31' }, { ...good, deliveryDate: '2027-13-01' }, { ...good, deliveryDate: '01/02/2027' }, { ...good, deliveryDate: '' }, { ...good, deliveryDate: 5 },
    { ...good, pictureLockDate: '2027-05-02', deliveryDate: '2027-05-01' }, { ...good, pictureLockDate: '2027-05-02', finishingDate: '2027-05-01' },
  ]
  for (const body of bad) assert.equal((await post('supervisor', 'POST', '/units', body)).status, 400, JSON.stringify(body))
  assert.equal((await post('supervisor', 'POST', '/units')).status, 400, 'no body at all')
  assert.equal(db.post_units.filter(unit => !unit.deleted_at).length, 0)

  // Same day for every milestone, a leap day, and the largest number are all fine.
  const { status, body } = await post('supervisor', 'POST', '/units', { kind: 'reel', number: '999', title: '  Climax  ', pictureLockDate: '2028-02-29', finishingDate: '2028-02-29', deliveryDate: '2028-02-29' })
  assert.equal(status, 201)
  assert.deepEqual([body.unit.number, body.unit.title], [999, 'Climax'])

  const url = `/units/${body.unit.id}`
  assert.equal((await post('supervisor', 'PATCH', url, { deliveryDate: null })).body.unit.deliveryDate, null, 'a date can be cleared')
  // Fields that are not part of the form cannot be slipped in.
  await post('supervisor', 'PATCH', url, { project_id: B, projectId: undefined, deleted_at: 'x', created_by: id('qc'), title: 'Kept' })
  const row = db.post_units.find(unit => unit.id === body.unit.id)
  assert.deepEqual([row.project_id, row.deleted_at ?? null, row.created_by, row.title], [A, null, id('supervisor'), 'Kept'])

  const entries = db.post_audit_logs.length
  assert.equal((await post('supervisor', 'PATCH', url, { title: 'Kept' })).status, 200)
  assert.equal(db.post_audit_logs.length, entries, 'saving without a change is not an event')

  assert.equal((await post('supervisor', 'DELETE', url)).status, 200)
  assert.equal((await post('supervisor', 'DELETE', url)).status, 404, 'removing twice')
  assert.equal((await post('supervisor', 'PATCH', url, { title: 'x' })).status, 404)
  assert.equal((await post('supervisor', 'DELETE', '/units/not-an-id')).status, 400)
})

test('an unused link dies with the access of the person who made it', async () => {
  addPerson('rogue head', 'post_member', 'vfx_supervisor')
  addPerson('friend')
  const token = await link('rogue head', { postRole: 'vfx_coordinator' })
  assert.equal((await call('friend', 'GET', `/api/post-invites/${token}`)).status, 200)
  assert.equal((await post('supervisor', 'DELETE', `/team/${id('rogue head')}`)).status, 200)
  assert.equal((await call('friend', 'GET', `/api/post-invites/${token}`)).status, 410)
  assert.equal((await accept('friend', token)).status, 410)
  assert.equal((await accept('rogue head', token)).status, 410, 'nor can they let themselves back in')
})

test('a link stops working when its maker moves to a role that could not have made it', async () => {
  addPerson('moved head', 'camera_operator', 'vfx_supervisor')
  addPerson('friend 2')
  const token = await link('moved head', { postRole: 'vfx_coordinator' })
  assert.equal((await post('supervisor', 'POST', '/team', { userId: id('moved head'), postRole: 'chief_editor' })).status, 200)
  assert.equal((await accept('friend 2', token)).status, 410)
})

test('leaving and coming back: the new link decides, nothing is left over from before', async () => {
  addPerson('returner')
  assert.equal((await accept('returner', await link('supervisor', { postRole: 'vfx_vendor', vendorId: VFX_A }))).status, 201)
  assert.equal((await post('supervisor', 'DELETE', `/team/${id('returner')}`)).status, 200)
  assert.equal((await post('returner', 'GET', '')).status, 403)
  assert.deepEqual((await call('returner', 'GET', '/api/projects')).body.projects, [])
  assert.equal((await accept('returner', await link('supervisor', { postRole: 'qc_operator' }))).status, 201)
  const { me } = (await post('returner', 'GET', '')).body
  assert.deepEqual([me.tier, me.vendorName], ['qc', null])
  assert.equal(db.project_members.filter(row => row.user_id === id('returner')).length, 1, 'one membership, not two')
})

test('someone removed from the shoot who joins Post gets Post only, not their old role', async () => {
  addPerson('old producer', 'line_producer')
  db.project_members.at(-1).status = 'suspended'
  assert.equal((await accept('old producer', await link('supervisor', { postRole: 'qc_operator' }))).status, 201)
  assert.deepEqual((await call('old producer', 'GET', '/api/projects')).body.projects[0].modules, ['post'])
  assert.equal((await call('old producer', 'GET', `/api/projects/${A}/vendors`)).status, 403)
})

test('crew who join with an in-house link keep their production role', async () => {
  addPerson('dual', 'driver')
  assert.equal((await accept('dual', await link('supervisor', { postRole: 'post_runner' }))).status, 201)
  const row = (await call('dual', 'GET', '/api/projects')).body.projects[0]
  assert.deepEqual([row.role, row.modules], ['Driver', ['screenplay', 'transport', 'crew', 'post']])
  assert.equal((await accept('dual', await link('supervisor', { postRole: 'qc_operator' }))).status, 409, 'a second link does not swap roles')
})

test('two open links and one person: only the first counts, the second stays usable by someone else', async () => {
  addPerson('collector')
  addPerson('friend 3')
  const [first, second] = [await link('supervisor', { postRole: 'qc_operator' }), await link('supervisor', { postRole: 'vfx_vendor', vendorId: VFX_B })]
  assert.equal((await accept('collector', first)).status, 201)
  assert.equal((await accept('collector', second)).status, 409)
  assert.equal((await accept('friend 3', second)).status, 201)
})

test('producers cannot be turned into something else by a link, and nonsense links are refused', async () => {
  const token = await link('supervisor', { postRole: 'qc_operator' })
  for (const name of ['owner', 'ep', 'lp']) assert.equal((await accept(name, token)).status, 409, name)
  for (const bad of ['x', 'a'.repeat(64), 'a'.repeat(3000), '%00', "' or 1=1"]) assert.equal((await call('outsider', 'GET', `/api/post-invites/${encodeURIComponent(bad)}`)).status, 410, bad.slice(0, 10))
  assert.equal((await fetch(`${base}/api/post-invites/${token}`)).status, 401, 'signing in comes first')
})

test('links to an archived project are closed', async () => {
  addPerson('friend 4')
  const token = await link('supervisor', { postRole: 'qc_operator' })
  db.projects[0].is_archived = true
  assert.equal((await accept('friend 4', token)).status, 410)
  db.projects[0].is_archived = false
  assert.equal((await accept('friend 4', token)).status, 201)
})

test('a project id or role smuggled into the body changes nothing', async () => {
  addPerson('friend 5')
  assert.equal((await post('supervisor', 'POST', '/units', { kind: 'reel', number: 7, projectId: B })).status, 400)
  const token = await link('supervisor', { postRole: 'qc_operator' })
  await call('friend 5', 'POST', `/api/post-invites/${token}/accept`, { postRole: 'post_supervisor', role: 'executive_producer', vendor_id: VFX_A })
  assert.equal((await post('friend 5', 'GET', '')).body.me.tier, 'qc')
  for (const postRole of ['__proto__', 'constructor', 'toString', '', null, 7, ['qc_operator']]) {
    assert.equal((await post('supervisor', 'POST', '/invites', { postRole })).status, 400, String(postRole))
    assert.equal((await post('supervisor', 'POST', '/team', { userId: id('driver'), postRole })).status, 400, String(postRole))
  }
})

test('nothing on one project can be reached through another', async () => {
  const other = (method, url, body) => call('b supervisor', method, `/api/projects/${B}/post${url}`, body)
  await post('accountant', 'POST', '/flags', { area: 'legal', note: 'Licence missing' })
  const flag = db.post_flags.at(-1)
  await link('supervisor', { postRole: 'qc_operator' })
  const invite = db.post_invites.at(-1)
  assert.equal((await other('POST', `/flags/${flag.id}/resolve`, { note: 'Not mine' })).status, 409)
  assert.equal((await other('DELETE', `/invites/${invite.id}`)).status, 404)
  assert.equal((await other('DELETE', `/vendors/${VFX_A}`)).status, 404)
  assert.equal((await other('DELETE', `/team/${id('vfx crew')}`)).status, 404)
  assert.equal((await other('POST', '/team', { userId: id('vfx crew'), postRole: 'qc_operator' })).status, 404)
  assert.equal((await other('POST', '/invites', { postRole: 'vfx_vendor', vendorId: VFX_A })).status, 404)
  assert.equal((await other('POST', '/vendors', { type: 'vfx_vendor', vendorId: VFX_A })).status, 404)
  assert.equal(flag.status, 'open')
  assert.equal((await other('GET', '/audit')).body.entries.length, 0)
  db.project_members.push(member(B, 'b auditor', 'post_member', 'post_accountant'))
  db.users.push({ id: id('b auditor'), email: 'b@test.dev', full_name: 'b auditor' })
  assert.equal((await call('b auditor', 'POST', `/api/projects/${B}/post/flags`, { auditLogId: db.post_audit_logs[0].id, note: 'Peeking' })).status, 404)
})

test('vendors: bad input, double adding, and coming back after access ended', async () => {
  const add = body => post('supervisor', 'POST', '/vendors', body)
  for (const body of [{}, { type: 'vfx_vendor' }, { type: 'vfx_vendor', name: '   ' }, { type: 'qc_operator', name: 'X' }, { type: 'vfx_vendor', name: 'x'.repeat(161) }]) assert.equal((await add(body)).status, 400, JSON.stringify(body))
  for (const name of ['vfx head', 'ep', 'accountant', 'qc', 'vendor A']) assert.equal((await post(name, 'POST', '/vendors', { type: 'vfx_vendor', name: 'X' })).status, 403, name)
  assert.equal((await add({ type: 'vfx_vendor', vendorId: VFX_A })).status, 409)
  const { body: { vendor } } = await add({ type: 'music_vendor', name: '  Composer  ' })
  assert.equal(vendor.name, 'Composer')

  addPerson('composer')
  assert.equal((await accept('composer', await link('supervisor', { postRole: 'music_vendor', vendorId: vendor.id }))).status, 201)
  assert.equal((await post('supervisor', 'DELETE', `/vendors/${vendor.id}`)).status, 200)
  assert.equal((await post('supervisor', 'DELETE', `/vendors/${vendor.id}`)).status, 404, 'ending twice')
  assert.equal((await post('supervisor', 'POST', '/invites', { postRole: 'music_vendor', vendorId: vendor.id })).status, 400, 'no links for a vendor that is out')
  assert.equal((await add({ type: 'sound_vendor', vendorId: vendor.id })).status, 201, 'back, for different work')
  assert.equal((await post('composer', 'GET', '')).status, 403, 'its old people do not come back with it')
  assert.equal((await accept('composer', await link('supervisor', { postRole: 'sound_vendor', vendorId: vendor.id }))).status, 201)
})

test('flags and audit filters: bad input is refused', async () => {
  for (const body of [{}, { area: 'legal' }, { note: 'No subject here' }, { area: 'legal', note: '  a  ' }, { area: 'nope', note: 'Hello there' }, { area: 'legal', note: 'x'.repeat(2001) }, { auditLogId: 'x', note: 'Hello there' }]) {
    assert.equal((await post('accountant', 'POST', '/flags', body)).status, 400, JSON.stringify(body))
  }
  assert.equal((await post('accountant', 'POST', '/flags', { auditLogId: id('no such entry'), note: 'Hello there' })).status, 404)
  assert.equal((await post('supervisor', 'POST', `/flags/${id('no such flag')}/resolve`, { note: 'Hello there' })).status, 409)
  assert.equal((await post('supervisor', 'POST', `/flags/${id('no such flag')}/resolve`, { note: ' ' })).status, 400)
  for (const query of ['?area=nope', '?offset=-1', '?offset=x', '?area=setup&area=legal']) assert.equal((await post('accountant', 'GET', `/audit${query}`)).status, 400, query)
  const { entries } = (await post('accountant', 'GET', '/audit?area=legal')).body
  assert.ok(entries.length > 0 && entries.every(entry => entry.area === 'legal'))
})

test('QC sees compliance entries, and an area someone may not read stays empty when asked for by name', async () => {
  assert.ok((await post('qc', 'GET', '/audit?area=legal')).body.entries.length > 0)
  assert.deepEqual((await post('qc', 'GET', '/audit?area=setup')).body.entries, [])
  assert.deepEqual((await post('ott exec', 'GET', '/audit?area=finance')).body.entries, [])
  assert.deepEqual((await post('vfx head', 'GET', '/audit?area=legal')).body.entries, [])
})

test('role changes on the shoot carry over: a new Line Producer runs Post, a former one does not', async () => {
  addPerson('riser', 'camera_operator', 'vfx_coordinator')
  const role = (as, name, value) => call(as, 'PATCH', `/api/projects/${A}/members/${id(name)}`, { role: value })
  assert.equal((await role('owner', 'riser', 'Line Producer')).status, 200)
  assert.equal((await post('riser', 'GET', '')).body.me.tier, 'admin')
  assert.equal((await role('owner', 'riser', 'Camera Operator')).status, 200)
  assert.equal((await post('riser', 'GET', '')).body.me.tier, 'crew')
})

test('the assistant cannot touch Post Production, however the address is written', () => {
  const { checkApiCall } = require(path.join(__dirname, '../src/modules/assistant/assistant.routes.ts'))
  const scope = { projectId: A, projectRole: 'executive_producer' }
  for (const url of [`/api/projects/${A}/post`, `/api/projects/${A}/POST/team`, '/api/post-invites/x/accept', '/api/Post-Invites/x/accept']) {
    assert.ok(checkApiCall({ method: 'POST', path: url, confirmed_by_user: true }, scope), url)
  }
})

test('an invite token never reaches the server log', async () => {
  addPerson('logged')
  const token = await link('supervisor', { postRole: 'vfx_vendor', vendorId: VFX_A })
  const lines = []
  const { error } = console
  console.error = (...args) => lines.push(JSON.stringify(args))
  await accept('driver', token)
  console.error = error
  assert.ok(lines.length > 0 && !lines.join().includes(token))
})

test('links that no longer work are not listed as open', async () => {
  addPerson('listed head', 'camera_operator', 'vfx_supervisor')
  const open = async () => (await post('supervisor', 'GET', '/team')).body.invites.length
  const earlier = await open()
  await link('listed head', { postRole: 'vfx_coordinator' })
  assert.equal(await open(), earlier + 1)
  await post('supervisor', 'DELETE', `/team/${id('listed head')}`)
  assert.equal(await open(), earlier)
})

test('a vendor name is used once per project, so its payments stay together', async () => {
  const add = name => post('supervisor', 'POST', '/vendors', { type: 'di_vendor', name })
  assert.equal((await add('Colour Lab')).status, 201)
  assert.equal((await add('  colour LAB ')).status, 409)
  assert.equal((await add('Dub Studio 2')).status, 201)
})

test('an edit writes only the fields that changed', async () => {
  const { body: { unit } } = await post('supervisor', 'POST', '/units', { kind: 'reel', number: 41, title: 'Before' })
  await post('supervisor', 'PATCH', `/units/${unit.id}`, { title: 'After' })
  const entry = db.post_audit_logs.findLast(row => row.entity_id === unit.id)
  assert.deepEqual(entry.details, { title: { from: 'Before', to: 'After' } })
  // Moving two dates together is judged on the result, not one at a time.
  await post('supervisor', 'PATCH', `/units/${unit.id}`, { pictureLockDate: '2027-01-01', deliveryDate: '2027-02-01' })
  assert.equal((await post('supervisor', 'PATCH', `/units/${unit.id}`, { pictureLockDate: '2027-03-01' })).status, 400)
  assert.equal((await post('supervisor', 'PATCH', `/units/${unit.id}`, { pictureLockDate: '2027-03-01', deliveryDate: '2027-04-01' })).status, 200)
})

test('the audit trail pages without losing entries that share a moment', async () => {
  const created_at = '2026-01-01T00:00:00.000Z'
  for (let n = 0; n < 250; n++) db.post_audit_logs.push({ id: id(`bulk ${n}`), project_id: A, actor_name: 'x', actor_role: 'x', area: 'overheads', action: 'added', entity: 'claim', entity_label: `Claim ${n}`, details: {}, created_at })
  const seen = new Set()
  let offset = 0
  do {
    const { body } = await post('accountant', 'GET', `/audit?area=overheads&offset=${offset}`)
    body.entries.forEach(entry => seen.add(entry.label))
    offset = body.nextOffset
  } while (offset)
  assert.equal(seen.size, 250 + db.post_audit_logs.filter(row => row.area === 'overheads' && row.project_id === A && row.entity !== 'claim').length)
})

test('an old crew request cannot turn an outside company into crew', async () => {
  addPerson('early asker')
  const request = { id: id('early request'), project_id: A, user_id: id('early asker'), role_requested: 'driver', access_role_requested: 'DRIVER', department: 'transport', status: 'pending' }
  db.project_join_requests = [request]
  assert.equal((await accept('early asker', await link('supervisor', { postRole: 'vfx_vendor', vendorId: VFX_A }))).status, 201)
  const approve = () => call('owner', 'PATCH', `/api/projects/join-requests/${request.id}`, { status: 'approved' })
  assert.equal((await approve()).status, 409)
  assert.equal(request.status, 'pending')
  assert.deepEqual((await call('early asker', 'GET', '/api/projects')).body.projects[0].modules, ['post'])
})
