// AI budget through the real API, with a scripted stand-in for Gemini. `npm test` in backend/.
const assert = require('node:assert/strict')
const path = require('node:path')
const { after, before, beforeEach, test } = require('node:test')

Object.assign(process.env, { GEMINI_API_KEY: 'test', GEMINI_MODEL: 'first', GEMINI_MODELS: 'second' })
const { loadApp } = require('./fakeSupabase')

const P = '11111111-1111-4111-8111-111111111111'
const uid = n => `${String(n).padStart(8, '0')}-4444-4444-8444-444444444444`
const user = id => ({ id, email: `${id}@test.dev`, full_name: id })
const db = {}
let server, base, client, cache, calls, answer

/** Scenes in the request, as { id, number, body }. */
const readPrompt = request => request.contents[0].parts[0].text.split('\n\n---\n\n').map(part => ({
  id: part.match(/SCENE_ID: (.*)/)[1], number: part.match(/SCENE_NUMBER: (.*)/)[1], body: part.split('BODY:\n')[1],
}))
const crowd = (sceneId, quantity, extra = {}) => ({ sceneId, department: 'Cast & Extras', itemName: 'Crowd', quantity, unitLabel: 'per day', rateCardItemKey: 'junior_artist_day', fallbackUnitPrice: 5, aiReasoning: `Needs ${quantity}.`, ...extra })
/** Reads "50 extras" out of the scene text, like the real model would. */
const readCrowds = request => readPrompt(request).flatMap(s => { const m = s.body.match(/(\d+) extras/); return m ? [crowd(s.id, Number(m[1]))] : [] })
const reply = items => ({ text: JSON.stringify({ items }) })

before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  const id = require.resolve('@google/genai')
  class ApiError extends Error { constructor(status) { super('api'); this.status = status } }
  class GoogleGenAI { constructor() { this.models = { generateContent: async request => { calls.push(request); return answer(request, calls.length, ApiError) } } } }
  require.cache[id] = { id, filename: id, loaded: true, exports: { ApiError, GoogleGenAI } }
  const app = loadApp(db)
  client = require(path.join(__dirname, '../src/config/supabaseClient.ts')).adminClient
  cache = require(path.join(__dirname, '../src/services/cache.service.ts'))
  // What approve_ai_budget_proposals does in migration 043.
  client.rpc = async (_name, args) => {
    const planning = db.project_planning_sections.find(r => r.section_type === 'expense_planning')
    if ((planning?.updated_at ?? null) !== args.p_expected_updated_at) return { error: { code: 'PT409' } }
    const rows = args.p_items.map(i => db.ai_budget_proposals.find(r => r.id === i.proposal_id && r.status === 'pending_review' && r.quantity === i.quantity && r.unit_price === i.unit_price))
    if (rows.some(r => !r)) return { error: { code: 'PT409' } }
    rows.forEach((r, n) => Object.assign(r, { status: 'approved', approved_budget_item_id: args.p_items[n].budget_item_id }))
    const updated_at = `v${Math.random()}`
    if (planning) Object.assign(planning, { payload: args.p_payload, updated_at })
    else db.project_planning_sections.push({ project_id: P, section_type: 'expense_planning', payload: args.p_payload, updated_at })
    return { data: rows.length, error: null }
  }
  await new Promise(resolve => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}/api/projects/${P}/screenplay`
})
after(() => server.close())

const scene = (n, body, over = {}) => ({ id: uid(n), project_id: P, scene_number: String(n), sort_order: n, slugline: `INT. PLACE ${n} - DAY`, int_ext: 'INT', location_name: `PLACE ${n}`, time_of_day: 'DAY', characters: [], page_eighths: 2, encrypted_body: body, status: 'drafted', last_ai_analyzed_at: null, content_hash: null, ...over })

beforeEach(async () => {
  Object.assign(db, {
    users: ['owner', 'writer', 'line'].map(user),
    projects: [{ id: P, owner_id: 'owner', name: 'Film', budget: 1200000, currency_code: 'INR', is_archived: false, project_phase: 'pre_production' }],
    project_members: [['owner', 'executive_producer'], ['writer', 'writer'], ['line', 'line_producer']].map(([user_id, role]) => ({ id: `m-${user_id}`, project_id: P, user_id, role, status: 'active' })),
    script_scenes: [scene(1, '50 extras fill the yard.'), scene(2, 'Maya sits alone.'), scene(3, '20 extras march in.')],
    scripts: [], script_audit_logs: [], ai_budget_proposals: [], budget_rate_cards: [], project_planning_sections: [],
  })
  calls = []
  answer = request => reply(readCrowds(request))
  for (const key of ['lock', 'active-job', 'daily', 'cooldown', 'scene-daily']) await cache.deleteCacheKey(`ai:budget:${key}:${P}`)
})

const api = async (method, url, body, as = 'owner') => {
  const res = await fetch(base + url, { method, headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
  return { status: res.status, body: await res.json() }
}
const finish = async res => {
  assert.equal(res.status, 202, JSON.stringify(res.body))
  for (let i = 0; i < 200; i += 1) {
    const { job } = (await api('GET', `/ai-budget/jobs/${res.body.job.jobId}`)).body
    if (job.status !== 'running') return job
    await new Promise(resolve => setTimeout(resolve, 5))
  }
  throw new Error('job did not finish')
}
const run = async () => { await cache.deleteCacheKey(`ai:budget:cooldown:${P}`); return finish(await api('POST', '/ai-budget/run')) }
const list = async () => (await api('GET', '/ai-budget/proposals')).body
const pending = async () => (await list()).proposals.filter(p => p.status === 'pending_review')

test('a run turns the script into priced proposals and totals', async () => {
  db.project_planning_sections.push(
    { project_id: P, section_type: 'crew_planning', payload: { departments: [{ roles: [{ estimatedCount: 5, shootDays: 20, dailyWage: 9000 }] }] } },
    { project_id: P, section_type: 'cast_planning', payload: { categories: [{ estimatedCount: 1, estimatedDays: 10, estimatedRate: 22500 }] } },
  )
  const job = await run()
  assert.deepEqual([job.status, job.processedScenes, job.newProposalsCount], ['completed', 3, 1])
  const { proposals, budgetSummary } = await list()
  assert.equal(proposals[0].quantity, 70)
  assert.equal(proposals[0].estimatedTotal, 126000)
  assert.deepEqual(proposals[0].sceneQuantities, { [uid(1)]: 50, [uid(3)]: 20 })
  assert.deepEqual([budgetSummary.currentLiveBudget, budgetSummary.pendingAdditionsTotal, budgetSummary.projectedTotal, budgetSummary.overBudgetBy], [1125000, 126000, 1251000, 51000])
  assert.equal(budgetSummary.deltaScenesPendingCount, 0)
})

test('a second run only reads what changed and corrects the number downwards', async () => {
  await run()
  Object.assign(db.script_scenes[0], { encrypted_body: '10 extras fill the yard.' })
  assert.equal((await list()).budgetSummary.deltaScenesPendingCount, 1)
  calls = []
  await run()
  assert.deepEqual(readPrompt(calls[0]).map(s => s.number), ['1'])
  assert.deepEqual((await pending()).map(p => p.quantity), [30])
  const again = await api('POST', '/ai-budget/run')
  assert.equal(again.body.alreadyUpToDate ?? again.status === 429, true)
})

test('approved and rejected items are not proposed again', async () => {
  await run()
  const [item] = await pending()
  assert.equal((await api('POST', '/ai-budget/proposals/approve', { proposalIds: [item.id] })).body.approvedCount, 1)
  await finish(await api('POST', `/ai-budget/scene/${uid(1)}/retry`))
  assert.equal((await pending()).length, 0)
  db.script_scenes[0].encrypted_body = '90 extras fill the yard.'
  await run()
  const [extra] = await pending()
  assert.equal(extra.quantity, 40, 'only the 40 on top of the approved 50')
  await api('POST', '/ai-budget/proposals/reject', { proposalIds: [extra.id] })
  await finish(await api('POST', `/ai-budget/scene/${uid(1)}/retry`))
  assert.equal((await list()).budgetSummary.currentLiveBudget, 126000)
  assert.equal((await pending()).length, 0)
})

test('numbers typed by a person survive the next run', async () => {
  await run()
  const [item] = await pending()
  const edit = await api('PATCH', `/ai-budget/proposals/${item.id}`, { quantity: 35, unitPrice: 1500 })
  assert.equal(edit.body.proposal.estimatedTotal, 52500)
  assert.deepEqual(edit.body.proposal.sceneQuantities, { [uid(1)]: 25, [uid(3)]: 10 })
  db.script_scenes[0].encrypted_body = '500 extras fill the yard.'
  await run()
  assert.deepEqual((await pending()).map(p => [p.quantity, p.unitPrice]), [[35, 1500]])
})

test('two people approving at once add the item once, and different items are both kept', async () => {
  answer = request => reply(readPrompt(request).flatMap(s => s.number === '2' ? [crowd(s.id, 1, { itemName: 'Camel', rateCardItemKey: 'none', department: 'Transport', fallbackUnitPrice: 7000 })] : readCrowds(request).filter(i => i.sceneId === s.id)))
  await run()
  const [a, b] = await pending()
  const same = await Promise.all([1, 2].map(() => api('POST', '/ai-budget/proposals/approve', { proposalIds: [a.id] })))
  assert.deepEqual(same.map(r => r.status).sort(), [200, 400])
  await api('POST', '/ai-budget/proposals/approve', { proposalIds: [b.id] }, 'line')
  const { payload } = db.project_planning_sections[0]
  assert.equal(payload.departments.flatMap(d => d.items).filter(i => i.isPlanned).length, 2)
  assert.equal(new Set(payload.departments.map(d => d.name)).size, payload.departments.length, 'no department twice')
  assert.equal((await list()).budgetSummary.currentLiveBudget, 133000)
})

test('omitting a scene lowers the proposal, bringing it back restores it', async () => {
  await run()
  db.script_scenes[0].status = 'omitted'
  await require(path.join(__dirname, '../src/modules/screenplay/screenplayAiBudget.service.ts')).releaseOmittedScenes(P)
  assert.deepEqual((await pending()).map(p => p.quantity), [20])
  assert.equal((await api('POST', `/ai-budget/scene/${uid(1)}/retry`)).status, 400)
  db.script_scenes[0].status = 'drafted'
  await run()
  assert.deepEqual((await pending()).map(p => p.quantity), [70])
})

test('a bad answer moves on to the next model', async () => {
  answer = (request, n) => (n === 1 ? { text: '{"items": [' } : reply(readCrowds(request)))
  assert.equal((await run()).status, 'completed')
  assert.deepEqual(calls.map(c => c.model), ['first', 'second'])
})

test('a model that failed is not tried first for the next batch', async () => {
  db.script_scenes = Array.from({ length: 13 }, (_, i) => scene(i + 1, '1 extras wait.'))
  answer = request => { if (request.model === 'first') throw new Error('overloaded'); return reply(readCrowds(request)) }
  assert.equal((await run()).status, 'completed')
  assert.deepEqual(calls.map(c => c.model), ['first', 'second', 'second', 'second'])
})

test('a failed run reads nothing, costs nothing and can be repeated at once', async () => {
  answer = () => { throw new Error('offline') }
  const job = await run()
  assert.equal(job.status, 'failed')
  const { quota, budgetSummary } = await list()
  assert.deepEqual([quota.fullRunsRemaining, quota.cooldownRemainingSeconds, budgetSummary.deltaScenesPendingCount], [3, 0, 3])
  answer = request => reply(readCrowds(request))
  assert.equal((await finish(await api('POST', '/ai-budget/run'))).status, 'completed')
})

test('a rejected key stops at once', async () => {
  answer = (_request, _n, ApiError) => { throw new ApiError(403) }
  assert.match((await run()).error, /key was rejected/)
  assert.equal(calls.length, 1)
})

test('a long script keeps the scenes that were read before a failure', async () => {
  db.script_scenes = Array.from({ length: 8 }, (_, i) => scene(i + 1, `${i + 1}0 extras wait.`))
  answer = (request, n) => { if (n > 1) throw new Error('offline'); return reply(readCrowds(request)) }
  const job = await run()
  assert.equal(job.status, 'failed')
  assert.match(job.error, /6 of 8 scenes are done and saved/)
  assert.equal((await pending())[0].quantity, 210)
  answer = request => reply(readCrowds(request))
  calls = []
  await run()
  assert.deepEqual(readPrompt(calls[0]).map(s => s.number), ['7', '8'])
  assert.equal((await pending())[0].quantity, 360)
})

test('text late in a long scene is read, and long scenes get smaller requests', async () => {
  db.script_scenes = [1, 2, 3].map(n => scene(n, `${'They talk. '.repeat(1000)}\n${n}0 extras storm in.`))
  await run()
  assert.equal(calls.length, 2)
  assert.equal((await pending())[0].quantity, 60)
})

test('answers for a scene number, a made-up scene and a zero amount', async () => {
  answer = () => reply([crowd('SC 01', 50), crowd('SC 99', 500), crowd(uid(3), 0)])
  await run()
  assert.deepEqual((await pending()).map(p => [p.quantity, p.sceneIds]), [[50, [uid(1)]]])
})

test('deleting the script during a run leaves no proposals behind', async () => {
  answer = async request => { await cache.deleteCacheKey(`ai:budget:lock:${P}`); return reply(readCrowds(request)) }
  assert.equal((await run()).status, 'failed')
  assert.equal(db.ai_budget_proposals.length, 0)
})

test('euro projects get euro prices, and prices people set are kept', async () => {
  await api('GET', '/rate-card')
  const permit = db.budget_rate_cards.find(r => r.item_key === 'heritage_location_permit')
  permit.unit_price = 20000
  db.projects[0].currency_code = 'EUR'
  const { items } = (await api('GET', '/rate-card')).body
  const price = key => { const item = items.filter(i => i.itemKey === key).at(-1); return [item.currency, item.unitPrice] }
  assert.deepEqual(price('junior_artist_day'), ['EUR', 160])
  assert.deepEqual(price('heritage_location_permit'), ['INR', 20000])
})

test('input that cannot be right is refused', async () => {
  const manual = { department: 'Transport', itemName: 'Bus', quantity: 1, unitLabel: 'per day', unitPrice: 5000, sceneIds: [] }
  assert.equal((await api('POST', '/ai-budget/proposals', manual)).status, 201)
  assert.equal((await api('POST', '/ai-budget/proposals', { ...manual, sceneIds: [uid(77)] })).status, 400)
  assert.equal((await api('POST', '/ai-budget/proposals', { ...manual, quantity: 1000000, unitPrice: 1000000000 })).status, 400)
  assert.equal((await api('POST', '/ai-budget/proposals', { ...manual, quantity: -1 })).status, 400)
  const [item] = await pending()
  await api('POST', '/ai-budget/proposals/approve', { proposalIds: [item.id] })
  assert.equal((await api('PATCH', `/ai-budget/proposals/${item.id}`, { quantity: 9 })).status, 409)
  assert.equal((await api('POST', '/ai-budget/proposals/approve', { proposalIds: [item.id] })).status, 400)
  assert.equal((await api('POST', '/ai-budget/proposals/approve', { proposalIds: [item.id] }, 'writer')).status, 403)
  db.script_scenes = []
  assert.equal((await api('POST', '/ai-budget/run')).status, 400)
})

test('the outline finds scenes by their text and lists shots', async () => {
  db.scene_director_notes = [{ id: 'n', project_id: P, scene_id: uid(1), shot_number: '1A', shot_type: 'Wide', encrypted_note: 'Crane over the yard', created_at: '1' }]
  Object.assign(db.script_scenes[0], { status: 'wrapped', characters: ['MAYA'] })
  db.script_scenes.push(scene(4, 'Cut.', { status: 'omitted', characters: ['GHOST'] }))
  const get = async query => (await api('GET', `/outline${query}`, undefined, 'writer')).body
  const all = await get('?shots=true')
  assert.deepEqual([all.totals.scenes, all.totals.pages, all.totals.byStatus, all.totals.scenesPerCharacter], [3, '6/8', { wrapped: 1, drafted: 2, omitted: 1 }, { MAYA: 1 }])
  assert.equal(all.scenes[0].shots[0].note, 'Crane over the yard')
  const march = await get('?search=EXTRAS%20march')
  assert.deepEqual(march.scenes.map(s => s.scene), ['3'])
  assert.match(march.scenes[0].text, /20 extras march in/)
  assert.equal((await get('?search=dragon')).matching, 0)
  assert.deepEqual((await get('?status=wrapped')).scenes.map(s => s.scene), ['1'])
})

test('a long script comes in pages that fit the chatbot', async () => {
  db.script_scenes = Array.from({ length: 95 }, (_, i) => scene(i + 1, 'Talk.', { synopsis: 's'.repeat(280), characters: ['MAYA', 'ARJUN', 'THE OLD KING'] }))
  await cache.deleteCacheKey(`project:${P}:scenes`)
  const pages = await Promise.all([1, 2, 3].map(async page => (await api('GET', `/outline?page=${page}`)).body))
  assert.deepEqual(pages.map(p => [p.scenes.length, p.morePages]), [[40, true], [40, true], [15, false]])
  assert.ok(JSON.stringify(pages[0]).length < 40_000)
})

/** Lets the scripted model make these calls, then returns what the chatbot was given back. */
const chat = async (as, ...requests) => {
  let step = 0
  answer = request => {
    if (step++ > 0) return { text: 'Done.', candidates: [{ content: { role: 'model', parts: [{ text: 'Done.' }] } }] }
    const functionCalls = requests.map(args => ({ name: 'api_request', args }))
    return { functionCalls, candidates: [{ content: { role: 'model', parts: functionCalls.map(functionCall => ({ functionCall })) } }] }
  }
  const res = await fetch(`${new URL(base).origin}/api/assistant/chat`, {
    method: 'POST', headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: JSON.stringify({ projectId: P, message: 'Tell me about the script' }),
  })
  assert.equal(res.status, 200)
  const results = calls.at(-1).contents.filter(content => content.parts.some(part => part.functionResponse)).at(-1)
  return results.parts.map(part => JSON.stringify(part.functionResponse.response))
}

test('the chatbot reads the script for everyone, and budget figures for producers only', async () => {
  db.assistant_conversations = []
  await run()
  const S = `/api/projects/${P}/screenplay`
  const asked = [{ method: 'GET', path: `${S}/outline`, query: { search: 'march' } }, { method: 'GET', path: `${S}/scenes/${uid(3)}/read` }, { method: 'GET', path: `${S}/ai-budget/proposals` }, { method: 'GET', path: `/api/projects/${P}/planning` }]
  const [outline, body, money, planning] = await chat('writer', ...asked)
  assert.match(outline, /20 extras march in/)
  assert.match(body, /20 extras march in/)
  assert.match(money, /Only the Executive Producer and Line Producer/)
  assert.match(planning, /403/)
  assert.doesNotMatch([outline, body, money, planning].join(), /1800|126000/)
  assert.match((await chat('line', asked[2]))[0], /126000/)
  const { systemInstruction } = calls.at(-1).config
  assert.match(systemInstruction, /Direction & Screenplay/)
})

const JPEG = '/9j/4AAQSkZJRg=='
const say = (as, body) => fetch(`${new URL(base).origin}/api/assistant/chat`, {
  method: 'POST', headers: { authorization: `Bearer ${as}`, 'content-type': 'application/json' }, body: JSON.stringify({ projectId: P, ...body }),
})
const asks = (name, args) => ({ functionCalls: [{ name, args }], candidates: [{ content: { role: 'model', parts: [{ functionCall: { name, args } }] } }] })
const says = text => ({ text, candidates: [{ content: { role: 'model', parts: [{ text }] } }] })

test('the chatbot sees attached photos, and the app saves them', async () => {
  db.assistant_conversations = []
  const args = { scene_number: '1', character_name: 'Maya' }
  answer = () => asks('save_wardrobe_photos', args)
  const first = await (await say('writer', { message: 'Add to wardrobe', attachment: '[photos]', attachmentName: 'a.jpg, b.jpg', photos: [{ number: 1, data: JPEG }, { number: 2, data: JPEG }] })).json()
  assert.deepEqual([first.pendingAction.name, first.pendingAction.input], ['save_wardrobe_photos', args])
  assert.deepEqual(calls.at(-1).contents[0].parts.slice(-5), [{ text: 'Photo 1:' }, { inlineData: { mimeType: 'image/jpeg', data: JPEG } }, { text: 'Photo 2:' }, { inlineData: { mimeType: 'image/jpeg', data: JPEG } }, { text: '[Message from the user]\nAdd to wardrobe\n[End of message. Now answer it or call a tool.]' }])
  answer = () => says('Saved.')
  const last = await (await say('writer', { toolResults: [{ tool_use_id: first.pendingAction.id, name: 'save_wardrobe_photos', content: 'Saved 2 photos.' }] })).json()
  assert.equal(last.reply, 'Saved.')
  const responses = calls.at(-1).contents.flatMap(c => c.parts).filter(part => part.functionResponse)
  assert.deepEqual(responses.map(part => part.functionResponse.response), [{ result: 'Saved 2 photos.' }])
  assert.equal(db.assistant_conversations[0].display[0].text, '📎 a.jpg, b.jpg\nAdd to wardrobe')
})

test('the chat refuses anything that is not a small JPEG', async () => {
  db.assistant_conversations = []
  answer = () => says('Hello.')
  const status = async photos => (await say('writer', { message: 'hi', photos })).status
  for (const data of ['iVBORw0KGgo=', '/9j/<script>', '', `/9j/${'A'.repeat(160_000)}`]) assert.equal(await status([{ number: 1, data }]), 400)
  assert.equal(await status(Array(6).fill({ number: 1, data: JPEG })), 400)
  assert.equal(calls.length, 0)
  // The largest allowed message still fits the server's body limit.
  assert.equal(await status([1, 2, 3, 4, 5].map(number => ({ number, data: `/9j/${'A'.repeat(159_996)}` }))), 200)
})

test('an attached script is uploaded by the app, and the AI run after it follows the role', async () => {
  db.assistant_conversations = []
  answer = () => asks('upload_script', {})
  const upload = async as => (await (await say(as, { message: 'Upload this and run it', attachment: '[script]', attachmentName: 'Film.pdf' })).json()).pendingAction
  const runRequest = { method: 'POST', path: `/api/projects/${P}/screenplay/ai-budget/run`, confirmed_by_user: true }
  const ran = {}
  for (const as of ['writer', 'line']) {
    const pending = await upload(as)
    assert.equal(pending.name, 'upload_script')
    let step = 0
    answer = request => (request.contents[0].parts[0].text.includes('SCENE_ID') ? reply([]) : step++ === 0 ? asks('api_request', runRequest) : says('Done.'))
    await say(as, { toolResults: [{ tool_use_id: pending.id, name: 'upload_script', content: 'Uploaded.' }] })
    ran[as] = JSON.stringify(calls.filter(c => !c.contents[0].parts[0].text.includes('SCENE_ID')).at(-1).contents)
    answer = () => asks('upload_script', {})
  }
  assert.match(ran.writer, /Only the Executive Producer and Line Producer/)
  assert.match(ran.line, /202/)
})

test('an empty answer from the model is asked for once more, and only once', async () => {
  db.assistant_conversations = []
  answer = () => (calls.length === 1 ? says('.') : says('Three scenes.'))
  assert.equal((await (await say('writer', { message: 'How many scenes?' })).json()).reply, 'Three scenes.')
  assert.equal(calls.length, 2)
  assert.equal(db.assistant_conversations[0].contents.length, 2)
  calls = []
  answer = () => says('.')
  await say('writer', { message: 'And now?' })
  assert.equal(calls.length, 2)
})
