// Free plan: each person can be in 2 live projects, created or joined; Enterprise emails have no limit. `npm test` in backend/.
const assert = require('node:assert/strict')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

process.env.PROJECT_LIMIT_EXEMPT_EMAILS = ' Big@Studio.test , other@studio.test'
const user = (id, email = `${id}@test.dev`) => ({ id, email, full_name: id })
const db = { users: ['free', 'host', 'crew', 'late'].map(id => user(id)).concat(user('big', 'big@studio.test')), projects: [], project_members: [] }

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
const create = (as, name) => call(as, 'POST', '/api/projects', { name, budgetUSD: 1000 })
const quota = async as => (await call(as, 'GET', '/api/projects')).body.projectQuota
const codeOf = name => db.projects.find(row => row.name === name).project_code
const joinByCode = (as, name) => call(as, 'POST', '/api/projects/join', { codeOrToken: codeOf(name), roleRequested: 'Driver' })
const requestOf = (as, name) => db.project_join_requests.find(row => row.user_id === as && row.project_id === db.projects.find(p => p.name === name).id)
const review = (as, request, status) => call(as, 'PATCH', `/api/projects/join-requests/${request.id}`, { status })

test('a free account can create 2 projects, and the 3rd is refused with a clear reason', async () => {
  assert.deepEqual(await quota('free'), { used: 0, limit: 2 })
  assert.equal((await create('free', 'First film')).status, 201)
  assert.equal((await create('free', 'Second film')).status, 201)
  assert.deepEqual(await quota('free'), { used: 2, limit: 2 })

  const third = await create('free', 'Third film')
  assert.equal(third.status, 403)
  assert.match(JSON.stringify(third.body), /Free plan includes 2 projects/)
  assert.equal(db.projects.filter(row => row.owner_id === 'free').length, 2)
})

test('deleting a project frees a slot', async () => {
  const owned = db.projects.find(row => row.owner_id === 'free')
  assert.equal((await call('free', 'DELETE', `/api/projects/${owned.id}`)).status, 200)
  assert.deepEqual(await quota('free'), { used: 1, limit: 2 })
  assert.equal((await create('free', 'Replacement film')).status, 201)
  assert.equal((await create('free', 'One too many')).status, 403)
})

test('joined projects count too: at 2, joining and creating are both refused', async () => {
  for (const name of ['Host A', 'Host B']) assert.equal((await create('host', name)).status, 201)
  assert.equal((await create('big', 'Big C')).status, 201)
  db.projects.forEach(row => { row.invite_enabled ??= true }) // the database's default for new projects

  assert.equal((await joinByCode('crew', 'Host A')).status, 200)
  assert.equal((await review('host', requestOf('crew', 'Host A'), 'approved')).status, 200)
  assert.deepEqual(await quota('crew'), { used: 1, limit: 2 })
  await create('crew', 'Crew own film')
  assert.deepEqual(await quota('crew'), { used: 2, limit: 2 })

  const join = await joinByCode('crew', 'Host B')
  assert.equal(join.status, 403)
  assert.match(JSON.stringify(join.body), /created or joined/)
  const target = db.projects.find(row => row.name === 'Big C')
  assert.equal((await call('crew', 'POST', `/api/projects/${target.id}/join-requests`, { roleRequested: 'Driver' })).status, 403)
  assert.equal((await create('crew', 'Crew second film')).status, 403)
})

test('a producer cannot approve someone who has filled their plan since asking', async () => {
  await create('late', 'Late own film')
  assert.equal((await joinByCode('late', 'Host A')).status, 200)
  assert.equal((await joinByCode('late', 'Host B')).status, 200)
  assert.equal((await review('host', requestOf('late', 'Host A'), 'approved')).status, 200)

  const refused = await review('host', requestOf('late', 'Host B'), 'approved')
  assert.equal(refused.status, 403)
  assert.match(JSON.stringify(refused.body), /already in 2 projects/)
  assert.equal(requestOf('late', 'Host B').status, 'pending')
  assert.deepEqual(await quota('late'), { used: 2, limit: 2 })
  // turning it down still works
  assert.equal((await review('host', requestOf('late', 'Host B'), 'rejected')).status, 200)
})

test('an Enterprise email has no limit, matched without case or spaces', async () => {
  for (const name of ['One', 'Two', 'Three']) assert.equal((await create('big', name)).status, 201, name)
  assert.equal((await joinByCode('big', 'Host A')).status, 200)
  assert.deepEqual(await quota('big'), { used: 4, limit: null })
})
