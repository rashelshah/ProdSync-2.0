// What Post keeps between requests: never shown to someone else, never after a change. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const names = {}
const id = name => (names[name] ??= `00000000-0000-4000-8000-${String(Object.keys(names).length + 1).padStart(12, '0')}`)
const A = id('project A')
const B = id('project B')
const [VA, VB] = [id('vendor A'), id('vendor B')]
const member = (project_id, name, role, post_role = null, vendor_id = null) => ({ id: id(`${project_id} ${name}`), project_id, user_id: id(name), role, post_role, vendor_id, status: 'active' })
const task = (code, vendor_id) => ({ id: id(code), project_id: A, code, kind: 'vfx_shot', title: '', brief: '', status: 'in_progress', version: 0, vendor_id, deleted_at: null })
const db = {
  projects: [A, B].map(key => ({ id: key, owner_id: id('owner'), name: key, is_archived: false, project_phase: 'post_production' })),
  project_members: [
    ...[A, B].flatMap(key => [member(key, 'owner', 'executive_producer'), member(key, 'supervisor', 'post_member', 'post_supervisor')]),
    member(A, 'a1', 'post_member', 'vfx_vendor', VA), member(A, 'b1', 'post_member', 'vfx_vendor', VB), member(A, 'exec', 'post_member', 'showrunner'),
  ],
  project_vendors: [{ id: VA, project_id: A, name: 'House A', post_vendor_type: 'vfx_vendor' }, { id: VB, project_id: A, name: 'House B', post_vendor_type: 'vfx_vendor' }],
  post_units: [], post_tasks: [task('SHOT_A', VA), task('SHOT_B', VB)], post_task_events: [], post_audit_logs: [], post_flags: [], post_invites: [], post_orders: [], post_invoices: [], post_claims: [], budget_allocations: [],
}
db.users = [...new Set(db.project_members.map(row => row.user_id))].map(key => ({ id: key, email: `${key}@test.dev`, full_name: Object.keys(names).find(name => names[name] === key) }))

let server, base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  server = http.createServer(loadApp(db))
  await new Promise(resolve => server.listen(0, resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

async function call(as, method, url, body) {
  const response = await fetch(base + url, { method, headers: { Authorization: `Bearer ${id(as)}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  const text = await response.text()
  return { status: response.status, hit: response.headers.get('x-post-cache') === 'hit', type: response.headers.get('content-type'), text, body: JSON.parse(text) }
}
const post = (as, method, url, body, project = A) => call(as, method, `/api/projects/${project}/post${url}`, body)
const get = (as, url, project) => post(as, 'GET', url, undefined, project)
const newUnit = number => post('supervisor', 'POST', '/units', { kind: 'episode', number, title: `Part ${number}` })

test('the second look is the same answer from memory, and each address has its own', async () => {
  const [first, second] = [await get('owner', '/pipeline'), await get('owner', '/pipeline')]
  assert.deepEqual([first.hit, second.hit, second.text, second.type, second.status], [false, true, first.text, first.type, 200])
  assert.deepEqual((await get('owner', '/pipeline?status=approved')).body.tasks, [])
  assert.equal((await get('owner', '/pipeline')).body.tasks.length, 2)
})

test('nobody is ever given what someone else was shown', async () => {
  await get('owner', '/pipeline')
  const codes = async as => { const result = await get(as, '/pipeline'); return [result.hit, result.body.tasks.map(row => row.code).join()] }
  assert.deepEqual([await codes('a1'), await codes('b1'), await codes('a1'), await codes('b1')], [[false, 'SHOT_A'], [false, 'SHOT_B'], [true, 'SHOT_A'], [true, 'SHOT_B']])
  assert.equal((await get('owner', '/finance')).status, 200)
  assert.equal((await get('b1', `/pipeline/${id('SHOT_A')}`)).status, 404)
})

test('a change shows at once, for the person who made it and for everyone else', async () => {
  for (const as of ['owner', 'supervisor', 'exec']) { await get(as, '/units'); assert.equal((await get(as, '/units')).hit, true) }
  assert.equal((await newUnit(1)).status, 201)
  for (const as of ['owner', 'supervisor', 'exec']) assert.deepEqual([(await get(as, '/units')).body.units.map(unit => unit.number)], [[1]], as)
})

test('a change on one project leaves the other one\'s answers in place', async () => {
  await get('owner', '/units', B)
  await newUnit(2)
  assert.deepEqual([(await get('owner', '/units', B)).hit, (await get('owner', '/units')).hit], [true, false])
})

test('someone removed, or given another role, never gets their old answers', async () => {
  const row = db.project_members.find(entry => entry.user_id === id('a1'))
  await get('a1', '/pipeline')
  assert.equal((await get('a1', '/pipeline')).hit, true)
  row.vendor_id = VB
  assert.deepEqual((await get('a1', '/pipeline')).body.tasks.map(entry => entry.code), ['SHOT_B'])
  row.status = 'removed'
  assert.equal((await get('a1', '/pipeline')).status, 403)
  Object.assign(row, { status: 'active', vendor_id: VA })
})

test('changes made outside Post count too', async () => {
  await get('owner', '/finance')
  assert.equal((await get('owner', '/finance')).hit, true)
  const saved = await call('owner', 'POST', `/api/projects/${A}/budget-allocation`, { allocations: [{ department: 'post', allocatedAmount: 100 }] })
  assert.ok(saved.status < 500, saved.text)
  assert.equal((await get('owner', '/finance')).hit, false)
})

test('refusals and searches are not kept', async () => {
  for (const url of ['/team', '/pipeline?search=shot']) {
    await get('a1', url)
    assert.equal((await get('a1', url)).hit, false, url)
  }
  assert.equal((await get('a1', '/team')).status, 403)
})

test('an answer that a change overtakes is never used', async () => {
  // Every round, a look and a change at the same moment. The look after it must have the change.
  for (let number = 10; number < 30; number += 1) {
    await Promise.all([get('owner', '/units'), newUnit(number), get('owner', '/units')])
    assert.ok((await get('owner', '/units')).body.units.some(unit => unit.number === number), String(number))
  }
})

test('when the shared cache fails, Post still answers and still shows changes', async t => {
  const cache = require('../src/services/cache.service')
  await get('owner', '/units')
  const real = { ...cache }
  t.after(() => Object.assign(cache, real))
  const down = async () => { throw new Error('connection lost') }
  t.mock.method(cache, 'getCacheString', down)
  t.mock.method(cache, 'setCacheString', down)
  assert.equal((await get('owner', '/units')).status, 200)
  assert.equal((await newUnit(40)).status, 201)
  t.mock.restoreAll()
  assert.ok((await get('owner', '/units')).body.units.some(unit => unit.number === 40))
})
