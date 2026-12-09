// AI assistant guard: `npm test` in backend/. The API enforces permissions too; this checks the assistant's own scoping.
const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const P0 = '11111111-1111-4111-8111-111111111111'
const db = {
  users: [{ id: 'owner', email: 'o@test.dev', full_name: 'Owner' }, { id: 'outsider', email: 'x@test.dev', full_name: 'X' }],
  projects: [{ id: P0, owner_id: 'owner', name: 'Film', is_archived: false, project_phase: 'production' }],
  project_members: [{ id: 'm1', project_id: P0, user_id: 'owner', role: 'executive_producer', status: 'active' }],
}
// Empty before dotenv runs, so a local .env key is never used: these tests call no model and cost nothing.
process.env.GEMINI_API_KEY = ''
const app = loadApp(db)
const { checkApiCall } = require(path.join(__dirname, '..', 'src', 'modules', 'assistant', 'assistant.routes.ts'))

const P = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const driver = { projectId: P, projectRole: 'driver' }
const producer = { projectId: P, projectRole: 'executive_producer' }

test('allows calls inside the open project and the role\'s modules', () => {
  assert.equal(checkApiCall({ method: 'GET', path: '/api/vehicles' }, driver), null)
  assert.equal(checkApiCall({ method: 'GET', path: `/api/projects/${P}` }, driver), null)
  assert.equal(checkApiCall({ method: 'GET', path: `/api/requests/${P}` }, producer), null)
  assert.equal(checkApiCall({ method: 'POST', path: '/api/projects', body: { name: 'New' } }, { projectId: null, projectRole: null }), null)
})

test('blocks modules outside the role', () => {
  assert.match(checkApiCall({ method: 'GET', path: '/api/reports/summary' }, driver), /does not include the reports module/)
  assert.match(checkApiCall({ method: 'GET', path: `/api/requests/${P}` }, driver), /approvals/)
})

test('blocks other projects', () => {
  assert.match(checkApiCall({ method: 'GET', path: `/api/projects/${OTHER}` }, producer), /currently has open/)
  assert.match(checkApiCall({ method: 'GET', path: '/api/crew', query: { projectId: OTHER } }, producer), /currently has open/)
  assert.match(checkApiCall({ method: 'POST', path: '/api/camera/requests', body: { projectId: OTHER } }, producer), /currently has open/)
  assert.match(checkApiCall({ method: 'GET', path: '/api/crew' }, { projectId: null, projectRole: null }), /No project is open/)
})

test('destructive calls need explicit confirmation', () => {
  assert.match(checkApiCall({ method: 'DELETE', path: '/api/art/props/x' }, producer), /destructive/)
  assert.match(checkApiCall({ method: 'POST', path: `/api/requests/${P}/r1/approve` }, producer), /destructive/)
  assert.equal(checkApiCall({ method: 'DELETE', path: '/api/art/props/x', confirmed_by_user: true }, producer), null)
})

test('never reaches auth or itself', () => {
  assert.match(checkApiCall({ method: 'POST', path: '/api/assistant/chat' }, producer), /not available/)
  assert.match(checkApiCall({ method: 'GET', path: '/api/auth/session' }, producer), /not available/)
})

test('chat endpoint: membership, large histories and a missing key', async t => {
  for (const level of ['log', 'error', 'warn']) t.mock.method(console, level, () => {})
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)) })
  t.after(() => server.close())
  const chat = (as, body) => fetch(`http://127.0.0.1:${server.address().port}/api/assistant/chat`, {
    method: 'POST', headers: { Authorization: `Bearer ${as}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

  assert.equal((await chat('outsider', { projectId: P, messages: [], message: 'hi' })).status, 403)
  // Past the app-wide 1mb limit; the context note loads, then the missing key is reported instead of a 500.
  const big = [{ role: 'user', parts: [{ text: 'x'.repeat(2_000_000) }] }, { role: 'model', parts: [{ text: 'ok' }] }]
  const response = await chat('owner', { projectId: P, messages: big, message: 'hi' })
  assert.equal(response.status, 503, JSON.stringify(await response.clone().json()))
})
