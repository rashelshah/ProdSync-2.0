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
const { checkApiCall, cooldownFor, dropOldPhotos, fromLastTurns } = require(path.join(__dirname, '..', 'src', 'modules', 'assistant', 'assistant.routes.ts'))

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

test('the Direction module is open to it, script files and other people\'s budget are not', () => {
  const base = `/api/projects/${P}/screenplay`
  const director = { projectId: P, projectRole: 'director' }
  for (const path of ['/outline', `/scenes/${OTHER}/read`, '/scripts']) assert.equal(checkApiCall({ method: 'GET', path: base + path }, driver), null)
  assert.match(checkApiCall({ method: 'GET', path: `/api/projects/${OTHER}/screenplay/outline` }, producer), /currently has open/)
  assert.match(checkApiCall({ method: 'GET', path: `${base}/outline` }, { projectId: P, projectRole: 'made_up' }), /does not include the screenplay module/)
  for (const path of ['/upload', '/upload/commit', `/scripts/${OTHER}/download`, `/scripts/${OTHER}/read`]) {
    assert.match(checkApiCall({ method: 'GET', path: base + path }, producer), /Script & Revisions/)
  }
  for (const path of ['/ai-budget/proposals', '/ai-budget/pending-count', '/rate-card']) {
    assert.match(checkApiCall({ method: 'GET', path: base + path }, director), /Only the Executive Producer and Line Producer/)
    assert.equal(checkApiCall({ method: 'GET', path: base + path }, producer), null)
  }
  for (const path of ['/ai-budget/run', '/ai-budget/proposals/approve']) assert.match(checkApiCall({ method: 'POST', path: base + path }, producer), /destructive/)
  assert.match(checkApiCall({ method: 'DELETE', path: `${base}/scripts/${OTHER}` }, producer), /destructive/)
})

test('never reaches auth or itself', () => {
  assert.match(checkApiCall({ method: 'POST', path: '/api/assistant/chat' }, producer), /not available/)
  assert.match(checkApiCall({ method: 'GET', path: '/api/auth/session' }, producer), /not available/)
})

test('the model sees whole recent turns, never a cut-off tool exchange', () => {
  const typed = text => ({ role: 'user', parts: [{ text }] })
  const call = { role: 'model', parts: [{ functionCall: { name: 'api_request' } }] }
  const reply = { role: 'model', parts: [{ text: 'ok' }] }
  const answerThenTyped = { role: 'user', parts: [{ functionResponse: { name: 'api_request' } }, { text: 'next' }] }
  const contents = [typed('a'), call, { role: 'user', parts: [{ functionResponse: { name: 'api_request' } }] }, reply, typed('b'), call, answerThenTyped, reply]

  assert.equal(fromLastTurns(contents, 5), contents)
  assert.deepEqual(fromLastTurns(contents, 2).map(c => c.parts[0].text ?? Object.keys(c.parts[0])[0]), ['b', 'functionCall', 'functionResponse', 'ok'])
  // Tool results at the start of the window belong to a call outside it, so they are dropped.
  assert.deepEqual(fromLastTurns(contents, 1), [{ role: 'user', parts: [{ text: 'next' }] }, reply])
})

test('chat history is kept per user on the server', async t => {
  for (const level of ['log', 'error', 'warn']) t.mock.method(console, level, () => {})
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)) })
  t.after(() => server.close())
  const call = (as, method, url, body) => fetch(`http://127.0.0.1:${server.address().port}/api/assistant${url}`, {
    method, headers: { Authorization: `Bearer ${as}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  })

  assert.equal((await call('outsider', 'POST', '/chat', { projectId: P, message: 'hi' })).status, 403)
  // No Gemini key in tests: the model call fails, but the question is still saved.
  assert.equal((await call('owner', 'POST', '/chat', { projectId: P, message: 'What is the budget?' })).status, 503)
  assert.deepEqual((await (await call('owner', 'GET', '/history')).json()).messages, [{ role: 'user', text: 'What is the budget?' }])
  assert.deepEqual((await (await call('outsider', 'GET', '/history')).json()).messages, [])
  const saved = db.assistant_conversations[0].contents
  assert.match(saved[0].parts[0].text, /ProdSync context note/)

  assert.equal((await call('owner', 'DELETE', '/history')).status, 200)
  assert.deepEqual((await (await call('owner', 'GET', '/history')).json()).messages, [])
})

test('a limited or failing model is rested for as long as Google says', () => {
  const quota = (status, message) => Object.assign(new Error(message), { status })
  // The per-day free-tier limit: Google gives the wait in RetryInfo.
  assert.equal(cooldownFor(quota(429, '{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"39791s"}')), 39_791_000)
  assert.equal(cooldownFor(quota(429, 'Please retry in 7.5s.')), 7_500)
  assert.equal(cooldownFor(quota(429, 'Resource exhausted')), 60_000)
  assert.equal(cooldownFor(quota(503, 'high demand')), 30_000)
  assert.equal(cooldownFor(quota(504, 'Deadline expired')), 30_000)
  assert.equal(cooldownFor(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'AbortError' })), 30_000)
  assert.equal(cooldownFor(quota(404, 'model not found')), 24 * 60 * 60_000)
  // Not the model's fault: switching would not help.
  assert.equal(cooldownFor(quota(400, 'invalid argument')), null)
  assert.equal(cooldownFor(new Error('missing GEMINI_API_KEY')), null)
})

test('only the newest photos are kept, and only for a few messages', () => {
  const photo = data => ({ inlineData: { mimeType: 'image/jpeg', data } })
  const typed = (...parts) => ({ role: 'user', parts: [{ text: 'hi' }, ...parts] })
  const reply = { role: 'model', parts: [{ text: 'A red coat.' }] }
  const kept = contents => dropOldPhotos(contents).flatMap(c => c.parts).filter(part => part.inlineData).map(part => part.inlineData.data)
  const older = [typed(photo('1'), photo('2')), reply, typed(photo('3'), photo('4')), reply]
  assert.deepEqual(kept(older), ['3', '4'])
  assert.deepEqual(kept([...older, ...Array(4).fill(typed())]), ['3', '4'])
  assert.deepEqual(kept([...older, ...Array(5).fill(typed())]), [])
  assert.deepEqual(kept([typed(), reply]), [])
  assert.equal(dropOldPhotos(older)[0].parts.length, 3)
})
