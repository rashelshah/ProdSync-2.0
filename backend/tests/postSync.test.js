// Post Production Phase 5: production formats, and what Post shares with the script, delivery and the budget. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const { after, before, beforeEach, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const names = {}
const id = name => (names[name] ??= `00000000-0000-4000-8000-${String(Object.keys(names).length + 1).padStart(12, '0')}`)
const A = id('project A')
const B = id('project B')
const [VFX, LAB, SONGS] = ['VFX House', 'Grading Lab', 'Song House'].map(id)
const [EP1, EP2, B_EP] = ['ep 1', 'ep 2', 'b ep'].map(id)
const [SC1, SC2, SC3, B_SC] = ['scene 1', 'scene 2', 'scene 3', 'b scene'].map(id)

const member = (project_id, name, role, post_role = null, vendor_id = null) => ({ id: id(`${project_id} ${name}`), project_id, user_id: id(name), role, post_role, vendor_id, status: 'active' })
const PEOPLE = [
  member(A, 'owner', 'executive_producer'),
  member(A, 'supervisor', 'post_member', 'post_supervisor'),
  member(A, 'vfx head', 'post_member', 'vfx_supervisor'),
  member(A, 'di head', 'post_member', 'di_producer'),
  member(A, 'vfx crew', 'post_member', 'vfx_coordinator'),
  member(A, 'dit', 'camera_operator', 'dit'),
  member(A, 'data head', 'post_member', 'lead_data_manager'),
  member(A, 'vfx vendor', 'post_member', 'vfx_vendor', VFX),
  member(A, 'lab', 'post_member', 'di_vendor', LAB),
  member(A, 'qc', 'post_member', 'qc_operator'),
  member(A, 'director', 'post_member', 'director'),
  member(A, 'ott exec', 'post_member', 'ott_post_executive'),
  member(A, 'accountant', 'post_member', 'post_accountant'),
  member(A, 'driver', 'driver'),
  member(B, 'b owner', 'executive_producer'),
]
const vendor = (key, name, post_vendor_type) => ({ id: key, project_id: A, name, post_vendor_type, deleted_at: null })
const db = {
  project_members: PEOPLE,
  users: [...new Set(PEOPLE.map(row => row.user_id))].map(key => ({ id: key, email: `${key}@test.dev`, full_name: Object.keys(names).find(name => names[name] === key) })),
  project_vendors: [vendor(VFX, 'VFX House', 'vfx_vendor'), vendor(LAB, 'Grading Lab', 'di_vendor'), vendor(SONGS, 'Song House', 'music_vendor'), vendor(id('caterer'), 'Caterer', null)],
  __unique: {
    post_tasks: row => `${row.project_id} ${row.code.toLowerCase()}`,
    post_deliverables: row => (row.deleted_at ? null : `${row.unit_id} ${row.name.toLowerCase()}`),
    post_rolls: row => (row.deleted_at ? null : `${row.project_id} ${row.roll.toLowerCase()}`),
  },
}
Object.defineProperty(db, 'post_roll_checks_latest', { get: () => [...new Map([...db.post_roll_checks].sort((a, b) => a.seq - b.seq).map(row => [`${row.roll_id} ${row.target}`, row])).values()] })
const scene = (key, project_id, scene_number, extra = {}) => ({ id: key, project_id, scene_number, slugline: `INT. ROOM ${scene_number}`, int_ext: 'INT', location_name: 'Room', time_of_day: 'DAY', page_eighths: 8, status: 'drafted', sort_order: Number(scene_number), wrapped_at: null, revised_after_wrap: false, revision_state: 'unchanged', ...extra })
beforeEach(() => {
  db.projects = [[A, 'owner'], [B, 'b owner']].map(([key, owner]) => ({ id: key, owner_id: id(owner), name: 'P', is_archived: false, project_phase: 'production', status: 'active', currency_code: 'INR', budget: 5_000_000, production_format: 'ott_series', post_po_limit: 0, post_budget_cap: null }))
  for (const table of ['post_audit_logs', 'post_flags', 'post_invites', 'post_deliverables', 'post_deliverable_events', 'post_qc_issues', 'post_sign_offs', 'post_clearances', 'post_cues', 'post_tasks', 'post_task_events', 'post_rolls', 'post_roll_checks', 'post_storages', 'post_drives', 'post_drive_custody', 'post_orders', 'post_quotes', 'post_invoices', 'post_claims', 'budget_allocations', 'expenses', 'vendor_payments']) if (table !== 'post_roll_checks_latest') db[table] = []
  db.script_scenes = [scene(SC1, A, '1'), scene(SC2, A, '2'), scene(SC3, A, '3'), scene(B_SC, B, '9')]
  const unit = (key, project_id, number, title = '') => ({ id: key, project_id, kind: 'reel', number, title, deleted_at: null, picture_lock_date: null, finishing_date: null, delivery_date: null })
  db.post_units = [unit(EP1, A, 1, 'Pilot'), unit(EP2, A, 2), unit(B_EP, B, 1)]
  // Rows are put back behind the app's back, so what it remembers has to go too.
  for (const project of [A, B]) require('../src/modules/post/post.cache').postChanged(project)
})

let server, base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  server = http.createServer(loadApp(db))
  await new Promise(resolve => server.listen(0, resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

async function api(as, method, url, body) {
  const response = await fetch(`${base}/api/projects/${url}`, { method, headers: { Authorization: `Bearer ${id(as)}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) })
  const raw = await response.text()
  let parsed = null
  try { parsed = JSON.parse(raw) } catch { /* not json */ }
  return { status: response.status, body: parsed, raw }
}
const call = (as, method, url, body, project = A) => api(as, method, `${project}/post${url}`, body)
const ok = (result, status = 200) => { assert.equal(result.status, status, result.raw); return result.body }
const refused = (result, status, words) => { assert.equal(result.status, status, result.raw); if (words) assert.match(result.body.error, words) }
const everyone = names_ => async (method, url, body, status = 403) => { for (const as of names_) assert.equal((await call(as, method, url, body)).status, status, as) }

let count = 0
const newTask = async (extra = {}) => { const code = `VFX_${++count}`; return { code, id: ok(await call('supervisor', 'POST', '/pipeline', { kind: 'vfx_shot', codes: [code], ...extra }), 201).ids[0] } }
const task = async (item, as = 'supervisor') => ok(await call(as, 'GET', `/pipeline/${item.id}`)).task
const taskRow = item => db.post_tasks.find(row => row.id === item.id)
const submit = async (item, link) => ok(await call('supervisor', 'POST', `/pipeline/${item.id}/versions`, { link }), 201)
const approve = async item => ok(await call('supervisor', 'POST', `/pipeline/${item.id}/status`, { status: 'approved', from: taskRow(item).status, version: taskRow(item).version }))
const approved = async (extra = {}, link = 'https://files.test/v1.mov') => { const item = await newTask({ unitId: EP1, ...extra }); await submit(item, link); await approve(item); return item }
const reopen = async item => ok(await call('supervisor', 'POST', `/pipeline/${item.id}/status`, { status: 'changes_requested', from: 'approved', version: taskRow(item).version, note: 'Once more' }))
const promote = (item, body = {}, as = 'supervisor') => call(as, 'POST', `/pipeline/${item.id}/promote-to-delivery`, body)
const newRoll = async (extra = {}) => { const roll = `A${String(++count).padStart(3, '0')}`; return { roll, id: ok(await call('dit', 'POST', '/media/rolls', { roll, shootDate: '2027-01-05', ...extra }), 201).id } }
const lastLog = () => db.post_audit_logs.at(-1)

// ─── Production format ───────────────────────────────────────────────────────

test('format: only the owner, producers and Post admins change it, and only to one that exists', async () => {
  await everyone(['vfx head', 'vfx crew', 'vfx vendor', 'qc', 'director', 'ott exec', 'accountant', 'driver'])('PATCH', '/format', { productionFormat: 'ad_commercial' })
  for (const body of [{}, { productionFormat: 'opera' }, { productionFormat: 'constructor' }, { productionFormat: null }]) refused(await call('owner', 'PATCH', '/format', body), 400)
  assert.equal(db.projects[0].production_format, 'ott_series')

  assert.deepEqual(ok(await call('supervisor', 'PATCH', '/format', { productionFormat: 'ad_commercial' })), { productionFormat: 'ad_commercial' })
  assert.equal(ok(await call('vfx crew', 'GET', '')).productionFormat, 'ad_commercial', 'and everyone sees it at once')
  assert.deepEqual(lastLog().details, { from: 'OTT / Web Series', to: 'Ad / Commercial' })
  const entries = db.post_audit_logs.length
  ok(await call('owner', 'PATCH', '/format', { productionFormat: 'ad_commercial' }))
  assert.equal(db.post_audit_logs.length, entries, 'nothing changed, nothing logged')
  assert.equal(db.projects[1].production_format, 'ott_series', 'the other project keeps its own')
})

test('format: the words for a unit follow it everywhere', async () => {
  const item = await newTask({ unitId: EP1 })
  for (const [format, label] of [['ott_series', 'Reel 1: Pilot'], ['feature_film', 'Reel 1: Pilot'], ['ad_commercial', 'Master Cut 1: Pilot'], ['short_reels', 'Cut 1: Pilot']]) {
    ok(await call('owner', 'PATCH', '/format', { productionFormat: format }))
    assert.equal((await task(item)).unitLabel, label, format)
    assert.equal(ok(await call('supervisor', 'GET', '/deliverables/progress')).units[0].label, label, format)
  }
  ok(await call('supervisor', 'PATCH', `/units/${EP1}`, { title: 'Hero' }))
  assert.equal(lastLog().entity_label, 'Cut 1: Hero')
})

test('format: saving the project settings, which do not show it, leaves it alone', async () => {
  ok(await call('owner', 'PATCH', '/format', { productionFormat: 'feature_film' }))
  const settings = { name: 'Renamed', budgetUSD: 10, currency: 'INR', projectPhase: 'production', status: 'shooting' }
  ok(await api('owner', 'PUT', A, settings))
  assert.deepEqual([db.projects[0].name, db.projects[0].production_format], ['Renamed', 'feature_film'])
  ok(await api('owner', 'PUT', A, { ...settings, productionFormat: 'short_reels' }))
  assert.equal(db.projects[0].production_format, 'short_reels')
  refused(await api('owner', 'PUT', A, { ...settings, productionFormat: 'opera' }), 400)
})

test('format: the planning sheet saves it, and older sheets without it change nothing', async () => {
  const save = payload => api('owner', 'PUT', `${A}/planning`, { sectionType: 'project_information', payload: { name: 'P', budgetUSD: 1, ...payload } })
  ok(await save({ productionFormat: 'ad_commercial' }))
  assert.equal(db.projects[0].production_format, 'ad_commercial')
  ok(await save({}))
  ok(await save({ productionFormat: 'opera' }))
  assert.equal(db.projects[0].production_format, 'ad_commercial')
})

test('preset deliverables: added once per unit, for the format of the project', async () => {
  const seed = (unitId, as = 'supervisor') => call(as, 'POST', '/deliverables/seed-preset', { unitId })
  await everyone(['vfx head', 'vfx crew', 'vfx vendor', 'qc', 'accountant'])('POST', '/deliverables/seed-preset', { unitId: EP1 })
  ok(await call('owner', 'PATCH', '/format', { productionFormat: 'feature_film' }))
  ok(await call('supervisor', 'POST', '/deliverables', { unitIds: [EP1], vendorId: null, dueDate: null, items: [{ kind: 'picture_master', name: '4k dcp', spec: '' }] }), 201)

  const first = ok(await seed(EP1), 201)
  assert.deepEqual([first.addedCount, first.skippedCount], [3, 1], 'the one that was there, in other capitals, stays')
  assert.equal(ok(await seed(EP1)).addedCount, 0)
  assert.equal(ok(await seed(EP2), 201).addedCount, 4, 'another reel gets its own')
  refused(await seed(B_EP), 404)
  refused(await seed('x'), 400)
})

// ─── Scenes ──────────────────────────────────────────────────────────────────

test('scenes: every linked scene has to be in this script, on a shot and on a roll', async () => {
  for (const extra of [{ sceneId: B_SC }, { sceneIds: [SC1, B_SC] }, { sceneIds: [SC1, id('no such scene')] }]) {
    refused(await call('supervisor', 'POST', '/pipeline', { kind: 'vfx_shot', codes: ['BAD'], ...extra }), 400, /scene/)
    refused(await call('dit', 'POST', '/media/rolls', { roll: 'BAD', shootDate: '2027-01-05', ...extra }), 400, /scene/)
  }
  const shot = await newTask({ sceneIds: [SC2, SC1, SC2] })
  assert.deepEqual([taskRow(shot).scene_id, taskRow(shot).scene_number, taskRow(shot).scene_ids], [SC2, '2', [SC2, SC1]], 'the first is the main one')
  refused(await call('supervisor', 'PATCH', `/pipeline/${shot.id}`, { sceneIds: [SC2, B_SC] }), 400)

  const roll = await newRoll({ sceneIds: [SC3, SC1] })
  const saved = db.post_rolls.find(row => row.id === roll.id)
  assert.deepEqual([saved.scene_id, saved.scene_ids, saved.scenes], [SC3, [SC3, SC1], '3, 1'])
  refused(await call('dit', 'PATCH', `/media/rolls/${roll.id}`, { sceneIds: [B_SC] }), 400)
})

test('scenes: a change is logged once, saving the same again is not, and none unlinks', async () => {
  const shot = await newTask({ sceneId: SC1 })
  const patch = async body => ok(await call('supervisor', 'PATCH', `/pipeline/${shot.id}`, body))
  await patch({ sceneIds: [SC1, SC2] })
  assert.deepEqual(lastLog().details, { scene: { from: '1', to: '1, 2' } })
  const entries = db.post_audit_logs.length
  await patch({ sceneIds: [SC1, SC2] })
  await patch({ sceneId: SC1 })
  assert.equal(db.post_audit_logs.length, entries)
  assert.deepEqual(taskRow(shot).scene_ids, [SC1, SC2], 'an unchanged main scene does not drop the others')
  await patch({ sceneId: null })
  assert.deepEqual([taskRow(shot).scene_id, taskRow(shot).scene_number, taskRow(shot).scene_ids], [null, null, []])
  assert.equal((await task(shot)).sceneGone, false, 'unlinked by a person, not cut from the script')
})

test('scenes: one that was cut from the script does not block editing the others', async () => {
  const shot = await newTask({ sceneIds: [SC1, SC2] })
  db.script_scenes = db.script_scenes.filter(row => row.id !== SC2)
  ok(await call('supervisor', 'PATCH', `/pipeline/${shot.id}`, { sceneIds: [SC1, SC2, SC3] }))
  assert.deepEqual(taskRow(shot).scene_ids, [SC1, SC3])
})

test('awaiting ingest: wrapped scenes no roll covers, by link or by the number on the camera report', async () => {
  for (const row of db.script_scenes.slice(0, 3)) Object.assign(row, { status: 'wrapped', wrapped_at: `2027-01-0${row.sort_order}` })
  db.script_scenes.push(scene(id('scene 12a'), A, '12A', { status: 'wrapped', wrapped_at: '2027-01-09' }))
  const waiting = async (as = 'dit') => ok(await call(as, 'GET', '/media/awaiting-ingest')).scenes.map(row => row.sceneNumber)
  assert.deepEqual(await waiting(), ['12A', '3', '2', '1'], 'latest first')
  await newRoll({ scenes: 'sc 12a, 7' })
  const roll = await newRoll({ sceneIds: [SC3, SC1] })
  assert.deepEqual(await waiting(), ['2'])
  assert.deepEqual(await waiting('vfx vendor').catch(() => []), [], 'nothing about the script for a vendor')
  ok(await call('data head', 'DELETE', `/media/rolls/${roll.id}`))
  assert.deepEqual(await waiting(), ['3', '2', '1'], 'a removed roll covers nothing')
})

test('awaiting ingest: a script of more than 1000 wrapped scenes is read to the end', async () => {
  for (let index = 0; index < 1100; index++) db.script_scenes.push(scene(id(`long ${index}`), A, String(100 + index), { status: 'wrapped', wrapped_at: '2027-01-01' }))
  assert.equal(ok(await call('dit', 'GET', '/media/awaiting-ingest')).scenes.length, 1100)
})

test('a shot warns while the footage of its scene is not safe yet', async () => {
  const shot = await newTask({ sceneId: SC1 })
  assert.equal((await task(shot)).ingestWarning, false, 'no footage, no warning')
  const roll = await newRoll({ scenes: 'SC 1' })
  assert.match((await task(shot)).ingestWarningReason, new RegExp(`${roll.roll} is not verified on SAN`))
  const san = ok(await call('data head', 'POST', '/media/storages', { name: 'SAN 1', capacityTb: 100, usedTb: 1 }), 201).id
  const check = body => call('data head', 'POST', `/media/rolls/${roll.id}/checks`, { algorithm: 'md5', checksum: 'd41d8cd98f00b204e9800998ecf8427e', ...body })
  ok(await check({ target: 'set' }), 201)
  assert.deepEqual(ok(await check({ target: 'san', storageId: san, checksum: '0cc175b9c0f1b6a831c399e269772661' }), 201), { matched: false })
  assert.equal((await task(shot)).ingestWarning, true, 'a copy that differs is no copy')
  assert.deepEqual(ok(await check({ target: 'san', storageId: san }), 201), { matched: true })
  assert.match((await task(shot)).ingestWarningReason, /Proxy not ready/)
  ok(await call('data head', 'PATCH', `/media/rolls/${roll.id}`, { proxyStatus: 'done' }))
  assert.equal((await task(shot)).ingestWarning, false)
})

test('reshoot: the scene goes back to be shot, with everything the Direction page does for it', async () => {
  Object.assign(db.script_scenes[0], { status: 'wrapped', wrapped_at: '2027-01-01', revised_after_wrap: true })
  const shot = await newTask({ sceneIds: [SC1, SC2] })
  const flag = (as, body = {}) => call(as, 'POST', `/pipeline/${shot.id}/flag-reshoot`, body)
  for (const as of ['vfx crew', 'qc', 'accountant', 'ott exec', 'di head']) assert.ok([403, 404].includes((await flag(as)).status), as)
  assert.equal(db.script_scenes[0].status, 'wrapped')

  assert.equal(ok(await flag('director', { note: 'Boom in shot' })).scenesFlagged, 'SC 1, SC 2')
  assert.deepEqual(db.script_scenes.slice(0, 3).map(row => [row.status, row.wrapped_at, row.revised_after_wrap]), [['reshoot', null, false], ['reshoot', null, false], ['drafted', null, false]])
  assert.ok((await task(shot)).flaggedForReshootAt)
  assert.match(db.post_task_events.at(-1).body, /SC 1, SC 2 for reshoot: Boom in shot/)
  assert.equal(db.post_task_events.at(-1).internal, true, 'a vendor does not read it')
})

test('reshoot: needs a scene that is still in the film', async () => {
  const unlinked = await newTask()
  refused(await call('supervisor', 'POST', `/pipeline/${unlinked.id}/flag-reshoot`, {}), 400, /Link this item/)
  const shot = await newTask({ sceneIds: [SC1, SC2] })
  db.script_scenes[0].status = 'omitted'
  assert.equal(ok(await call('supervisor', 'POST', `/pipeline/${shot.id}/flag-reshoot`, {})).scenesFlagged, 'SC 2')
  assert.equal(db.script_scenes[0].status, 'omitted', 'an omitted scene is not brought back')
  db.script_scenes[1].status = 'omitted'
  refused(await call('supervisor', 'POST', `/pipeline/${shot.id}/flag-reshoot`, {}), 409, /no longer in the script/)
})

// ─── Pipeline to delivery ────────────────────────────────────────────────────

test('promote: an approved shot becomes a deliverable with its file, and vendors keep seeing their own', async () => {
  const shot = await newTask({ unitId: EP1, vendorId: VFX, brief: 'Clean the wires' })
  refused(await promote(shot), 409, /Approve/)
  await submit(shot, 'https://files.test/v1.mov')
  await approve(shot)
  for (const as of ['vfx crew', 'vfx vendor', 'qc', 'accountant', 'di head']) assert.ok([403, 404].includes((await promote(shot, {}, as)).status), as)

  const made = ok(await promote(shot, {}, 'vfx head'), 201)
  const row = db.post_deliverables[0]
  assert.deepEqual([row.id, row.kind, row.status, row.version, row.vendor_id, row.spec], [made.deliverableId, 'vfx_elements', 'uploaded', 1, VFX, 'Clean the wires'])
  assert.equal(db.post_deliverable_events[0].link, 'https://files.test/v1.mov')
  assert.equal(ok(await call('vfx vendor', 'GET', `/deliverables/${row.id}`)).deliverable.name, made.name)
})

test('promote: the next version goes to the same deliverable, and the same one is not sent twice', async () => {
  const shot = await approved()
  const { deliverableId } = ok(await promote(shot), 201)
  refused(await promote(shot), 409, /already in Delivery/)
  assert.equal(db.post_deliverables.length, 1)

  await reopen(shot)
  await submit(shot, 'https://files.test/v2.mov')
  await approve(shot)
  assert.equal(ok(await promote(shot), 201).deliverableId, deliverableId)
  assert.deepEqual([db.post_deliverables[0].version, db.post_deliverable_events.at(-1).link], [2, 'https://files.test/v2.mov'])
})

test('promote: never over a deliverable that is with QC or has passed', async () => {
  const shot = await approved()
  const { deliverableId } = ok(await promote(shot), 201)
  await reopen(shot)
  await submit(shot, 'https://files.test/v2.mov')
  await approve(shot)
  for (const status of ['in_qc', 'passed']) {
    db.post_deliverables[0].status = status
    refused(await promote(shot, { deliverableId }), 409, /QC/)
    assert.deepEqual([db.post_deliverables[0].status, db.post_deliverables[0].version], [status, 1])
  }
})

test('promote: without a file an existing deliverable keeps its version and who uploaded it', async () => {
  const target = ok(await promote(await approved()), 201).deliverableId
  const bare = await newTask({ unitId: EP1 })
  Object.assign(taskRow(bare), { status: 'approved' })
  refused(await promote(bare, { deliverableId: target }), 400, /no version yet/)
  assert.deepEqual([db.post_deliverables[0].status, db.post_deliverables[0].version, db.post_deliverables[0].uploaded_by], ['uploaded', 1, id('supervisor')])
  const { deliverableId } = ok(await promote(bare), 201)
  assert.deepEqual([db.post_deliverables[1].id, db.post_deliverables[1].status, db.post_deliverables[1].version], [deliverableId, 'waiting', 0], 'on its own it is a place to fill')
})

test('promote: odd input', async () => {
  const shot = await approved()
  for (const kind of ['toString', 'constructor', '__proto__', 'nope']) refused(await promote(shot, { kind }), 400)
  refused(await promote(shot, { unitId: B_EP }), 404)
  refused(await promote(shot, { deliverableId: id('no such deliverable') }), 404)
  refused(await promote(await approved({ unitId: null })), 400, /episode or reel first/)
  ok(await promote(shot, { name: 'Master' }), 201)
  refused(await promote(await approved(), { name: 'MASTER' }), 409, /already has a deliverable named/)
  assert.equal(ok(await promote(await approved({ unitId: null }), { unitId: EP2 }), 201).status, 'uploaded', 'the unit can be named on the spot')
})

test('issues across all deliverables: a vendor sees only what is about its own files', async () => {
  const add = async vendorId => ok(await call('supervisor', 'POST', '/deliverables', { unitIds: [EP1], vendorId, dueDate: null, items: [{ kind: 'picture_master', name: `Master ${++count}`, spec: '' }] }), 201).ids[0]
  const [ours, theirs] = [await add(null), await add(LAB)]
  for (const [key, as] of [[ours, 'supervisor'], [theirs, 'lab']]) {
    ok(await call(as, 'POST', `/deliverables/${key}/versions`, { link: 'https://files.test/m.mov' }), 201)
    ok(await call('di head', 'POST', `/deliverables/${key}/decision`, { action: 'submit', version: 1 }))
    ok(await call('qc', 'POST', `/deliverables/${key}/issues`, { version: 1, timecode: '01:00:00:12', severity: 'major', category: null, note: 'Flicker' }), 201)
  }
  const seen = async as => ok(await call(as, 'GET', '/deliverables/issues')).issues.map(row => row.deliverableId).sort()
  assert.deepEqual(await seen('qc'), [ours, theirs].sort())
  assert.deepEqual(await seen('lab'), [theirs])
  assert.deepEqual(await seen('vfx vendor'), [])
  assert.equal((await call('driver', 'GET', '/deliverables/issues')).status, 403)
})

// ─── Money and vendors ───────────────────────────────────────────────────────

test('budget cap: replaces the allocation while it is set, and only leadership sets it', async () => {
  db.budget_allocations.push({ project_id: A, department: 'post', allocated_amount: 1000 })
  await everyone(['vfx head', 'vfx vendor', 'qc', 'director', 'ott exec', 'accountant', 'driver'])('PATCH', '/finance/budget-cap', { cap: 5 })
  for (const cap of [-1, 'x', undefined]) refused(await call('owner', 'PATCH', '/finance/budget-cap', { cap }), 400)
  const budget = async () => ok(await call('owner', 'GET', '/finance')).summary.budget
  assert.equal(await budget(), 1000)
  ok(await call('owner', 'PATCH', '/finance/budget-cap', { cap: 0 }))
  assert.equal(await budget(), 0, 'nothing at all is a cap too')
  ok(await call('owner', 'PATCH', '/finance/budget-cap', { cap: 2500.5 }))
  assert.equal(await budget(), 2500.5)
  const entries = db.post_audit_logs.length
  ok(await call('owner', 'PATCH', '/finance/budget-cap', { cap: 2500.5 }))
  assert.equal(db.post_audit_logs.length, entries)
  ok(await call('owner', 'PATCH', '/finance/budget-cap', { cap: null }))
  assert.equal(await budget(), 1000)
})

test('the API leaves the ledger to the database, so a paid bill is never written twice', async () => {
  const order = ok(await call('supervisor', 'POST', '/finance/orders', { vendorId: LAB, title: 'Grade' }), 201).id
  Object.assign(db.post_orders[0], { status: 'approved', po_number: 1, amount: 100, version: 1 })
  db.post_invoices.push({ id: id('invoice'), project_id: A, order_id: order, vendor_id: LAB, number: 'A', invoice_date: '2027-01-01', due_date: null, amount: 100, gst: 18, tds: 0, status: 'approved', submitted_by: id('lab'), submitted_by_name: 'lab', deleted_at: null })
  ok(await call('supervisor', 'POST', `/finance/invoices/${id('invoice')}/decision`, { action: 'pay', status: 'approved', paidOn: '2026-12-01', reference: 'UTR1', tds: 0 }))
  assert.equal(db.post_invoices[0].status, 'paid')
  assert.deepEqual([db.expenses.length, db.vendor_payments.length], [0, 0])
})

test('vendor summary: counts live work and money, for the people who run that vendor', async () => {
  await newTask({ vendorId: VFX }); const done = await newTask({ vendorId: VFX }); const cut = await newTask({ vendorId: VFX })
  taskRow(done).status = 'approved'; taskRow(cut).status = 'omitted'
  const order = (status, amount) => ({ id: id(`order ${status}`), project_id: A, vendor_id: VFX, status, amount })
  const bill = (status, amount, gst) => ({ id: id(`bill ${status}`), project_id: A, vendor_id: VFX, status, amount, gst })
  db.post_orders = [order('approved', '0.10'), order('pending', 900), order('cancelled', 500), { ...order('quoted', 1), id: id('order lab'), vendor_id: LAB }]
  db.post_invoices = [bill('paid', '0.10', '0.20'), bill('rejected', 50, 9), bill('submitted', 1, 0)]
  const url = `/vendors/${VFX}/summary`
  const summary = ok(await call('vfx head', 'GET', url))
  assert.deepEqual([summary.peopleCount, summary.tasksCount, summary.tasksApprovedCount, summary.openOrdersCount, summary.totalCommitted, summary.totalBilled, summary.totalPaid], [1, 2, 1, 1, 0.1, 1.3, 0.3])
  await everyone(['di head', 'vfx crew', 'vfx vendor', 'qc', 'ott exec', 'driver'])('GET', url)
  assert.equal((await call('supervisor', 'GET', `/vendors/${id('caterer')}/summary`)).status, 404, 'not a post vendor')
  assert.equal((await call('supervisor', 'GET', '/vendors/x/summary')).status, 400)
})

test('long lists: a page can hold up to 500, and pages add up to everything once', async () => {
  ok(await call('supervisor', 'POST', '/pipeline', { kind: 'vfx_shot', codes: Array.from({ length: 200 }, (_, index) => `BULK_${index}`) }), 201)
  ok(await call('supervisor', 'POST', '/pipeline', { kind: 'vfx_shot', codes: Array.from({ length: 60 }, (_, index) => `MORE_${index}`) }), 201)
  assert.equal(ok(await call('supervisor', 'GET', '/pipeline')).tasks.length, 100, 'as before for who does not ask')
  const pages = await Promise.all([0, 150].map(offset => call('supervisor', 'GET', `/pipeline?limit=150&offset=${offset}`)))
  const codes = pages.flatMap(page => ok(page).tasks.map(row => row.code))
  assert.deepEqual([codes.length, new Set(codes).size, pages[0].body.total], [260, 260, 260])
  for (const limit of [0, 501, -1, 'x']) refused(await call('supervisor', 'GET', `/pipeline?limit=${limit}`), 400)
})
