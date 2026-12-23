// Post Production Phase 3: delivery checklist, QC, executive sign-off, clearances and cue sheets. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const { after, before, beforeEach, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const names = {}
const id = name => (names[name] ??= `00000000-0000-4000-8000-${String(Object.keys(names).length + 1).padStart(12, '0')}`)
const A = id('project A')
const B = id('project B')
const [LAB, OTHER_LAB, SONGS] = ['Grading Lab', 'Other Lab', 'Song House'].map(id)
const [EP1, EP2] = ['ep 1', 'ep 2'].map(id)

const member = (project_id, name, role, post_role = null, vendor_id = null) => ({ id: id(`${project_id} ${name}`), project_id, user_id: id(name), role, post_role, vendor_id, status: 'active' })
const PEOPLE = [
  member(A, 'owner', 'executive_producer'),
  member(A, 'supervisor', 'post_member', 'post_supervisor'),
  member(A, 'assistant', 'post_member', 'assistant_post_head'),
  member(A, 'editor head', 'post_member', 'chief_editor'),
  member(A, 'di head', 'post_member', 'di_producer'),
  member(A, 'vfx head', 'post_member', 'vfx_supervisor'),
  member(A, 'music head', 'post_member', 'music_supervisor'),
  member(A, 'colorist', 'post_member', 'di_colorist'),
  member(A, 'mixer', 'post_member', 'mixing_engineer'),
  member(A, 'lab', 'post_member', 'di_vendor', LAB),
  member(A, 'other lab', 'post_member', 'di_vendor', OTHER_LAB),
  member(A, 'songs', 'post_member', 'music_vendor', SONGS),
  member(A, 'qc', 'post_member', 'qc_operator'),
  member(A, 's&p', 'post_member', 'sp_coordinator'),
  member(A, 'director', 'post_member', 'director'),
  member(A, 'ott exec', 'post_member', 'ott_post_executive'),
  member(A, 'accountant', 'post_member', 'post_accountant'),
  member(A, 'driver', 'driver'),
  member(B, 'b owner', 'executive_producer'),
  member(B, 'b supervisor', 'post_member', 'post_supervisor'),
]
const vendor = (key, name, post_vendor_type) => ({ id: key, project_id: A, name, post_vendor_type, deleted_at: null })
const db = {
  projects: [[A, 'owner'], [B, 'b owner']].map(([key, owner]) => ({ id: key, owner_id: id(owner), name: 'P', is_archived: false, project_phase: 'production' })),
  project_members: PEOPLE,
  users: [...new Set(PEOPLE.map(row => row.user_id))].map(key => ({ id: key, email: `${key}@test.dev`, full_name: Object.keys(names).find(name => names[name] === key) })),
  project_vendors: [vendor(LAB, 'Grading Lab', 'di_vendor'), vendor(OTHER_LAB, 'Other Lab', 'di_vendor'), vendor(SONGS, 'Song House', 'music_vendor'), vendor(id('caterer'), 'Caterer', null)],
  post_audit_logs: [], post_flags: [], post_invites: [],
  __unique: {
    post_deliverables: row => (row.deleted_at ? null : `${row.unit_id} ${row.name.toLowerCase()}`),
    post_deliverable_events: row => (row.kind === 'version' ? `${row.deliverable_id} ${row.version}` : null),
  },
}
// Every test starts with two empty episodes.
beforeEach(() => {
  for (const table of ['post_deliverables', 'post_deliverable_events', 'post_qc_issues', 'post_sign_offs', 'post_clearances', 'post_clearance_files', 'post_cues', 'post_tasks', 'post_task_events']) db[table] = []
  db.post_units = [
    { id: EP1, project_id: A, kind: 'episode', number: 1, title: 'Pilot', deleted_at: null, picture_lock_date: '2027-01-01', finishing_date: '2027-02-01', delivery_date: '2027-03-01' },
    { id: EP2, project_id: A, kind: 'episode', number: 2, title: '', deleted_at: null },
    { id: id('b ep'), project_id: B, kind: 'episode', number: 1, title: '', deleted_at: null },
  ]
})

let server, base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  server = http.createServer(loadApp(db))
  await new Promise(resolve => server.listen(0, resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

async function call(as, method, url, body, project = A) {
  const form = body instanceof FormData
  const response = await fetch(`${base}/api/projects/${project}/post${url}`, {
    method, headers: { Authorization: `Bearer ${id(as)}`, ...(body && !form && { 'Content-Type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body),
  })
  const raw = await response.text()
  let parsed = null
  try { parsed = JSON.parse(raw) } catch { /* not json */ }
  return { status: response.status, body: parsed, raw }
}
const ok = (result, status = 200) => { assert.equal(result.status, status, result.raw); return result.body }
const refused = (result, status, words) => { assert.equal(result.status, status, result.raw); if (words) assert.match(result.body.error, words) }

// ─── Shorthand ───────────────────────────────────────────────────────────────

let count = 0
const addItem = async (extra = {}, unitIds = [EP1]) => {
  const { vendorId = null, dueDate = null, ...item } = extra
  return ok(await call('supervisor', 'POST', '/deliverables', { unitIds, vendorId, dueDate, items: [{ kind: 'picture_master', name: `Master ${++count}`, spec: '', ...item }] }), 201).ids[0]
}
const item = async (as, key) => ok(await call(as, 'GET', `/deliverables/${key}`))
const upload = (as, key, extra = {}) => call(as, 'POST', `/deliverables/${key}/versions`, { link: 'https://files.test/master.mov', ...extra })
const row = key => db.post_deliverables.find(entry => entry.id === key)
const decide = (as, key, action, extra = {}) => call(as, 'POST', `/deliverables/${key}/decision`, { action, version: row(key)?.version ?? 0, ...extra })
const issue = (as, key, extra = {}) => call(as, 'POST', `/deliverables/${key}/issues`, { version: row(key)?.version ?? 0, timecode: '00:14:22', severity: 'critical', note: 'Dead pixel', ...extra })
const inQc = async (extra = {}) => {
  const key = await addItem(extra)
  ok(await upload('colorist', key), 201)
  ok(await decide('di head', key, 'submit'))
  return key
}
const passed = async (extra = {}) => { const key = await inQc(extra); ok(await decide('qc', key, 'pass')); return key }

const addClearance = async (extra = {}, as = 'supervisor') => ok(await call(as, 'POST', '/legal/clearances', { kind: 'music', title: `Song ${++count}`, ...extra }), 201).id
const clearanceRow = key => db.post_clearances.find(entry => entry.id === key)
const judge = (as, key, action, extra = {}) => call(as, 'POST', `/legal/clearances/${key}/decision`, { action, version: clearanceRow(key)?.version ?? 0, ...extra })
const pdf = (name = 'licence.pdf', content = '%PDF-1.4 licence', type = 'application/pdf') => { const form = new FormData(); form.append('file', new Blob([content], { type }), name); return form }
const attach = (as, key, form = pdf()) => call(as, 'POST', `/legal/clearances/${key}/files`, form)
const cleared = async (extra = {}) => {
  const key = await addClearance(extra)
  ok(await attach('music head', key), 201)
  ok(await judge('music head', key, 'submit'))
  ok(await judge('s&p', key, 'approve'))
  return key
}

const addTask = (kind, status = 'approved', unit_id = EP1, version = 1) => {
  const task = { id: crypto.randomUUID(), project_id: A, unit_id, kind, code: `T${++count}`, title: '', brief: '', status, version, vendor_id: null, assignee_id: null, scene_id: null, scene_number: null }
  db.post_tasks.push(task)
  return task
}
const progress = async (as, unit = EP1) => ok(await call(as, 'GET', '/deliverables/progress')).units.find(entry => entry.id === unit)
const milestone = async (key, unit = EP1) => (await progress('director', unit)).milestones.find(entry => entry.milestone === key)
const sign = async (as, key, extra = {}, unit = EP1) => call(as, 'POST', '/deliverables/sign-offs', { unitId: unit, milestone: key, decision: 'approved', state: (await milestone(key, unit)).state, ...extra })
const statuses = async (unit = EP1) => (await progress('director', unit)).milestones.map(entry => entry.status)

// ─── Checklist and QC ────────────────────────────────────────────────────────

test('a master goes from the checklist through QC: rejected once, fixed, passed, and every step stays on record', async () => {
  const key = await inQc({ name: 'UHD master', spec: '3840x2160' })
  ok(await issue('qc', key), 201)
  ok(await decide('qc', key, 'reject'))
  assert.equal(row(key).status, 'changes')
  ok(await upload('colorist', key, { checksum: 'abc', note: 'Pixel fixed' }), 201)
  refused(await decide('qc', key, 'pass'), 409)
  ok(await decide('di head', key, 'submit'))
  refused(await decide('qc', key, 'pass'), 409, /still open/)

  const [open] = (await item('qc', key)).issues
  ok(await call('qc', 'POST', `/deliverables/${key}/issues/${open.id}/close`, { note: 'Checked' }))
  ok(await decide('qc', key, 'pass'))

  const { deliverable, events, issues } = await item('director', key)
  assert.equal(deliverable.status, 'passed')
  assert.deepEqual(events.map(event => [event.kind, event.version]), [['passed', 2], ['submitted', 2], ['version', 2], ['rejected', 1], ['submitted', 1], ['version', 1]])
  assert.deepEqual([issues[0].timecode, issues[0].severity, issues[0].closed.by, issues[0].closed.version], ['00:14:22', 'critical', 'qc', 2])
  assert.deepEqual(db.post_audit_logs.filter(entry => entry.area === 'deliverables').slice(-3).map(entry => entry.action), ['submitted to QC:', 'closed a critical issue on', 'passed'])
})

test('nobody checks their own work: whoever added or submitted a version cannot pass, reject or log issues on it', async () => {
  const uploaded = await addItem()
  ok(await upload('supervisor', uploaded), 201)
  ok(await decide('di head', uploaded, 'submit'))
  const submitted = await addItem()
  ok(await upload('colorist', submitted), 201)
  ok(await decide('supervisor', submitted, 'submit'))

  for (const key of [uploaded, submitted]) {
    assert.deepEqual([(await item('supervisor', key)).deliverable.canJudge, (await item('supervisor', key)).deliverable.ownWork], [false, true])
    refused(await decide('supervisor', key, 'pass'), 403, /Someone else/)
    refused(await decide('supervisor', key, 'reject', { note: 'x' }), 403)
    refused(await issue('supervisor', key), 403)
    // Another admin had nothing to do with it.
    ok(await decide('assistant', key, 'pass'))
  }
  // Someone else's next version frees the first person to check it.
  ok(await decide('assistant', uploaded, 'reopen', { note: 'New grade' }))
  ok(await upload('colorist', uploaded), 201)
  ok(await decide('di head', uploaded, 'submit'))
  ok(await decide('supervisor', uploaded, 'pass'))
})

test('who may do what on a deliverable, for every role', async () => {
  const expected = {
    supervisor: 'edit upload submit judge reopen', assistant: 'edit upload submit judge reopen', 'di head': 'upload submit', colorist: 'upload', lab: 'upload',
    qc: 'judge', 's&p': 'judge', mixer: '', 'editor head': '', 'music head': '', owner: '', director: '', 'ott exec': '', accountant: '',
  }
  for (const [as, rights] of Object.entries(expected)) {
    const fresh = async (status) => {
      const key = await addItem({ vendorId: LAB })
      Object.assign(row(key), { status, version: status === 'waiting' ? 0 : 1, uploaded_by: id('nobody'), submitted_by: id('nobody') })
      return key
    }
    const tried = {
      edit: await call(as, 'PATCH', `/deliverables/${await fresh('waiting')}`, { spec: 'New' }),
      upload: await upload(as, await fresh('waiting')),
      submit: await decide(as, await fresh('uploaded'), 'submit'),
      judge: await decide(as, await fresh('in_qc'), 'pass'),
      reopen: await decide(as, await fresh('passed'), 'reopen', { note: 'Again' }),
    }
    assert.equal(Object.keys(tried).filter(action => tried[action].status < 300).join(' '), rights, as)
    for (const [action, result] of Object.entries(tried)) assert.ok(result.status < 300 || result.status === 403, `${as} ${action}: ${result.raw}`)
  }
  for (const as of ['driver', 'b supervisor']) assert.equal((await call(as, 'GET', '/deliverables')).status, 403, as)
  for (const as of ['di head', 'colorist', 'qc', 'director', 'lab', 'accountant']) refused(await call(as, 'POST', '/deliverables', { unitIds: [EP1], items: [{ kind: 'other', name: 'x' }] }), 403)
})

test('the buttons a person is offered are the ones the server accepts', async () => {
  const key = await inQc()
  const shown = async as => Object.entries((await item(as, key)).deliverable).filter(([name, value]) => name.startsWith('can') && value).map(([name]) => name).sort()
  assert.deepEqual(await shown('supervisor'), ['canJudge', 'canManage', 'canReopen'])
  assert.deepEqual(await shown('qc'), ['canJudge'])
  assert.deepEqual(await shown('di head'), [])
  assert.deepEqual(await shown('director'), [])
})

test('a vendor sees and touches only its own deliverables, and nothing about anyone else', async () => {
  const mine = await addItem({ vendorId: LAB, name: 'HDR master' })
  const theirs = await addItem({ vendorId: OTHER_LAB, name: 'Secret trims' }, [EP2])
  const inHouse = await addItem({ name: 'In-house mix', kind: 'audio_mix' })

  const list = await call('lab', 'GET', '/deliverables')
  assert.deepEqual(list.body.deliverables.map(entry => entry.id), [mine])
  assert.deepEqual(list.body.units.map(unit => unit.id), [EP1])
  assert.ok(!/Other Lab|Secret|In-house|vendorName|"vendors"|"kinds"/.test(list.raw))
  for (const key of [theirs, inHouse]) {
    refused(await call('lab', 'GET', `/deliverables/${key}`), 404)
    refused(await upload('lab', key), 404)
    refused(await decide('lab', key, 'submit'), 404)
  }
  refused(await call('lab', 'GET', '/deliverables/progress'), 403)
  ok(await upload('lab', mine), 201)
  refused(await decide('lab', mine, 'submit'), 403)
  refused(await call('lab', 'PATCH', `/deliverables/${mine}`, { name: 'x' }), 403)
  refused(await call('lab', 'DELETE', `/deliverables/${mine}`), 403)
})

test('when work moves to another vendor, the new one gets what is left to fix but not the first one\'s files', async () => {
  const key = await addItem({ vendorId: LAB })
  ok(await upload('lab', key, { link: 'https://lab.test/private' }), 201)
  ok(await decide('di head', key, 'submit'))
  ok(await issue('qc', key, { note: 'Banding in the sky' }), 201)
  const settled = ok(await issue('qc', key, { severity: 'minor', note: 'Lab slate left in' }), 201).id
  ok(await call('qc', 'POST', `/deliverables/${key}/issues/${settled}/close`, {}))
  ok(await decide('qc', key, 'reject'))
  ok(await call('supervisor', 'PATCH', `/deliverables/${key}`, { vendorId: OTHER_LAB }))

  refused(await call('lab', 'GET', `/deliverables/${key}`), 404)
  const seen = await call('other lab', 'GET', `/deliverables/${key}`)
  assert.deepEqual(seen.body.events, [])
  assert.deepEqual(seen.body.issues.map(entry => entry.note), ['Banding in the sky'])
  assert.ok(!seen.raw.includes('lab.test'))
})

test('QC decides on the version it looked at: a stale or early decision is refused and changes nothing', async () => {
  const key = await addItem()
  refused(await decide('di head', key, 'submit'), 409)
  ok(await upload('colorist', key), 201)
  refused(await decide('qc', key, 'pass'), 409)
  ok(await upload('colorist', key), 201)
  refused(await decide('di head', key, 'submit', { version: 1 }), 409, /changed/)
  ok(await decide('di head', key, 'submit'))
  refused(await decide('di head', key, 'submit'), 409)
  refused(await decide('qc', key, 'pass', { version: 1 }), 409)
  refused(await issue('qc', key, { version: 1 }), 409)
  refused(await upload('colorist', key), 409, /reopen/)
  assert.equal(row(key).status, 'in_qc')
  assert.equal(db.post_deliverable_events.filter(event => event.deliverable_id === key).length, 3)
})

test('only Critical and Major issues hold a master back; Minor ones do not', async () => {
  for (const [severity, status] of [['critical', 409], ['major', 409], ['minor', 200]]) {
    const key = await inQc()
    ok(await issue('qc', key, { severity }), 201)
    assert.equal((await decide('qc', key, 'pass')).status, status, severity)
    assert.equal((await item('qc', key)).deliverable.openIssues[severity], 1)
  }
})

test('a rejection has to say why, by a note or a logged issue, and a reopening always does', async () => {
  const key = await inQc()
  refused(await decide('qc', key, 'reject'), 400, /Say what is wrong/)
  refused(await decide('qc', key, 'reject', { note: '   ' }), 400)
  ok(await decide('qc', key, 'reject', { note: 'Wrong aspect ratio' }))
  const done = await passed()
  refused(await decide('supervisor', done, 'reopen'), 400)
  ok(await decide('supervisor', done, 'reopen', { note: 'New end credits' }))
  refused(await decide('di head', done, 'submit'), 409)
})

test('issues close once, only while QC has the version, and only on their own item', async () => {
  const key = await inQc()
  const other = await inQc()
  const found = ok(await issue('qc', key), 201).id
  const close = (item, as = 'qc') => call(as, 'POST', `/deliverables/${item}/issues/${found}/close`, {})
  refused(await close(other), 409)
  refused(await close(key, 'colorist'), 403)
  refused(await close(key, 'director'), 403)
  ok(await close(key))
  refused(await close(key), 409, /already closed/)
  const late = ok(await issue('qc', key), 201).id
  ok(await decide('qc', key, 'reject'))
  refused(await call('qc', 'POST', `/deliverables/${key}/issues/${late}/close`, {}), 409)
  refused(await issue('qc', key), 409)
})

test('timecodes: only real ones are accepted', async () => {
  const key = await inQc()
  for (const timecode of ['00:14:22', '23:59:59:24', '01:00:00;12', ' 00:00:01 ']) ok(await issue('qc', key, { timecode }), 201)
  for (const timecode of ['', '14:22', '00:60:00', '00:00:60', '1:00:00', '00:00:00:1', '00:14:22 pixel', null, 862]) refused(await issue('qc', key, { timecode }), 400)
  for (const bad of [{ severity: 'huge' }, { severity: 'Critical' }, { note: ' ' }, { note: 'x'.repeat(2001) }, { version: -1 }, { version: '1' }]) refused(await issue('qc', key, bad), 400)
})

test('one list goes to many episodes at once, whole or not at all', async () => {
  const items = [{ kind: 'picture_master', name: 'HD master' }, { kind: 'subtitles', name: 'English subtitles' }]
  assert.equal(ok(await call('supervisor', 'POST', '/deliverables', { unitIds: [EP1, EP2, EP1], items }), 201).ids.length, 4)
  refused(await call('supervisor', 'POST', '/deliverables', { unitIds: [EP2], items: [{ kind: 'other', name: 'Poster' }, { kind: 'other', name: 'hd MASTER' }] }), 409, /Nothing was saved/)
  assert.equal(db.post_deliverables.length, 4)

  for (const bad of [
    { unitIds: [], items }, { unitIds: [EP1], items: [] }, { unitIds: [id('b ep')], items: [{ kind: 'other', name: 'x' }] }, { unitIds: [crypto.randomUUID()], items: [{ kind: 'other', name: 'x' }] },
    { unitIds: [EP1], items: [{ kind: 'constructor', name: 'x' }] }, { unitIds: [EP1], items: [{ kind: 'other', name: '  ' }] }, { unitIds: [EP1], items: [{ kind: 'other', name: 'Same' }, { kind: 'other', name: 'SAME' }] },
    { unitIds: [EP1], items: [{ kind: 'other', name: 'x' }], vendorId: id('caterer') }, { unitIds: [EP1], items: [{ kind: 'other', name: 'x' }], dueDate: '2027-02-31' }, {},
  ]) refused(await call('supervisor', 'POST', '/deliverables', bad), 400)
  assert.equal(db.post_deliverables.length, 4)
  // A removed one frees its name.
  ok(await call('supervisor', 'DELETE', `/deliverables/${db.post_deliverables[0].id}`))
  refused(await call('supervisor', 'DELETE', `/deliverables/${db.post_deliverables[0].id}`), 404)
  ok(await call('supervisor', 'POST', '/deliverables', { unitIds: [EP1], items: [{ kind: 'picture_master', name: 'HD master' }] }), 201)
})

test('what QC judges by cannot change under it; a due date can', async () => {
  const key = await inQc({ name: 'Locked' })
  for (const change of [{ spec: 'Other' }, { name: 'Other' }, { kind: 'trailer' }, { unitId: EP2 }, { vendorId: LAB }]) refused(await call('supervisor', 'PATCH', `/deliverables/${key}`, change), 409, /Reopen/)
  ok(await call('supervisor', 'PATCH', `/deliverables/${key}`, { dueDate: '2027-03-01' }))
  ok(await decide('supervisor', key, 'reopen', { note: 'Spec changed' }))
  const before = db.post_audit_logs.length
  ok(await call('supervisor', 'PATCH', `/deliverables/${key}`, { spec: 'DCI 4K', name: 'Locked' }))
  assert.deepEqual(db.post_audit_logs.slice(before).map(entry => entry.details), [{ spec: { from: null, to: 'DCI 4K' } }])
  ok(await call('supervisor', 'PATCH', `/deliverables/${key}`, { spec: 'DCI 4K' }))
  assert.equal(db.post_audit_logs.length, before + 1, 'saving without a change logs nothing')
})

// ─── Sign-off ────────────────────────────────────────────────────────────────

// For the few tests that change rows behind the app's back, which nothing in the real app does.
const rowsChanged = () => require('../src/modules/post/post.cache').postChanged(A)

test('the three milestones open one after the other, and nothing is ready to deliver before all of it is done', async () => {
  assert.deepEqual(await statuses(), ['not_ready', 'not_ready', 'not_ready'])
  const cut = addTask('offline_edit', 'in_review')
  const shot = addTask('vfx_shot', 'in_progress')
  await rowsChanged()
  assert.deepEqual((await milestone('picture_lock')).blockers, ['1 offline edit is not approved'])
  refused(await sign('director', 'picture_lock'), 409, /Not ready/)
  cut.status = 'approved'
  await rowsChanged()
  assert.deepEqual(await statuses(), ['ready', 'not_ready', 'not_ready'])
  ok(await sign('director', 'picture_lock'), 201)
  refused(await sign('owner', 'picture_lock'), 409, /already/)
  shot.status = 'approved'
  await rowsChanged()
  ok(await sign('director', 'finishing'), 201)

  const key = await inQc()
  const song = await addClearance({ unitId: EP1 })
  assert.deepEqual((await milestone('final_delivery')).blockers, ['1 deliverable has not passed QC', '1 clearance is not cleared'])
  ok(await decide('qc', key, 'pass'))
  refused(await sign('director', 'final_delivery'), 409)
  ok(await attach('music head', song), 201)
  ok(await judge('music head', song, 'submit'))
  ok(await judge('s&p', song, 'approve'))
  ok(await sign('director', 'final_delivery'), 201)
  assert.deepEqual(await statuses(), ['signed', 'signed', 'signed'])
  assert.deepEqual(await statuses(EP2), ['not_ready', 'not_ready', 'not_ready'])
  assert.equal((await milestone('final_delivery')).targetDate, '2027-03-01')
})

test('a sign-off covers exact versions: any later change undoes it, and passing the change does not bring it back', async () => {
  const cut = addTask('offline_edit')
  const key = await passed()
  for (const step of ['picture_lock', 'finishing', 'final_delivery']) ok(await sign('director', step), 201)

  // A new master: only the final delivery is affected.
  ok(await decide('supervisor', key, 'reopen', { note: 'New logo' }))
  assert.deepEqual(await statuses(), ['signed', 'signed', 'not_ready'])
  ok(await upload('colorist', key), 201)
  ok(await decide('di head', key, 'submit'))
  ok(await decide('qc', key, 'pass'))
  const final = await milestone('final_delivery')
  assert.deepEqual([final.status, final.decision.decision, final.decision.current], ['ready', 'approved', false])
  ok(await sign('director', 'final_delivery'), 201)

  // A new cut undoes all three.
  Object.assign(cut, { version: 2 })
  assert.deepEqual(await statuses(), ['ready', 'not_ready', 'not_ready'])
  ok(await sign('director', 'picture_lock'), 201)
  assert.deepEqual(await statuses(), ['signed', 'ready', 'not_ready'])

  // So does work or a clearance added afterwards, or a deliverable taken off.
  ok(await sign('director', 'finishing'), 201)
  ok(await sign('director', 'final_delivery'), 201)
  ok(await call('supervisor', 'DELETE', `/deliverables/${await passed()}`))
  assert.deepEqual(await statuses(), ['signed', 'signed', 'signed'], 'back to exactly what was signed')
  await addClearance({ unitId: null, kind: 'font', title: 'Titles font' })
  assert.deepEqual(await statuses(), ['signed', 'signed', 'not_ready'], 'a project-wide clearance holds back every episode')
})

test('an executive cannot sign what they have not seen, or take a decision without a reason', async () => {
  const cut = addTask('offline_edit')
  const { state } = await milestone('picture_lock')
  cut.version = 2
  refused(await call('director', 'POST', '/deliverables/sign-offs', { unitId: EP1, milestone: 'picture_lock', decision: 'approved', state }), 409, /changed/)
  refused(await call('director', 'POST', '/deliverables/sign-offs', { unitId: EP1, milestone: 'picture_lock', decision: 'declined', state, note: 'no' }), 409)
  refused(await sign('director', 'picture_lock', { decision: 'declined' }), 400, /Say what/)
  assert.equal(db.post_sign_offs.length, 0)
  for (const bad of [{ milestone: 'toString' }, { milestone: undefined }, { decision: 'maybe' }, { state: '' }, { unitId: 'x' }]) refused(await sign('director', 'picture_lock', bad).catch(() => ({ status: 400, body: {}, raw: '' })), 400)
  refused(await sign('director', 'picture_lock', { unitId: id('b ep') }), 404)
})

test('declining takes a sign-off back, and what depended on it with it', async () => {
  addTask('offline_edit')
  ok(await sign('director', 'picture_lock'), 201)
  ok(await sign('director', 'finishing'), 201)
  ok(await sign('owner', 'picture_lock', { decision: 'declined', note: 'Cut the flashback' }), 201)
  const [lock, finishing] = (await progress('director')).milestones
  assert.deepEqual([lock.status, lock.decision.note, lock.decision.by, finishing.status], ['declined', 'Cut the flashback', 'owner', 'not_ready'])
  ok(await sign('owner', 'picture_lock'), 201)
  assert.deepEqual((await statuses()).slice(0, 2), ['signed', 'signed'])
  assert.equal(db.post_sign_offs.length, 4, 'every decision stays on record')
})

test('only executives sign, and an OTT executive\'s signature is kept beside the production\'s, not instead of it', async () => {
  addTask('offline_edit')
  for (const as of ['supervisor', 'assistant', 'editor head', 'colorist', 'qc', 'accountant', 'lab']) refused(await sign(as, 'picture_lock'), 403)
  ok(await sign('ott exec', 'picture_lock'), 201)
  refused(await sign('ott exec', 'picture_lock'), 409)
  let lock = await milestone('picture_lock')
  assert.deepEqual([lock.status, lock.decision, lock.network.by], ['ready', null, 'ott exec'])
  ok(await sign('director', 'picture_lock'), 201)
  ok(await sign('ott exec', 'picture_lock', { decision: 'declined', note: 'Too long' }), 201)
  lock = await milestone('picture_lock')
  assert.deepEqual([lock.status, lock.network.decision], ['signed', 'declined'])
})

test('someone who worked on a master and later became an executive does not sign it off', async () => {
  addTask('offline_edit')
  await passed()
  ok(await sign('director', 'picture_lock'), 201)
  ok(await sign('director', 'finishing'), 201)
  const person = db.project_members.find(entry => entry.user_id === id('colorist'))
  person.post_role = 'showrunner'
  try { refused(await sign('colorist', 'final_delivery'), 403, /yourself/) } finally { person.post_role = 'di_colorist' }
  ok(await sign('director', 'final_delivery'), 201)
})

test('the dashboard: counts, the latest cut to watch, and nothing an OTT executive should not see', async () => {
  const cut = addTask('offline_edit', 'in_review', EP1, 2)
  addTask('vfx_shot')
  addTask('vfx_shot', 'omitted')
  db.post_task_events.push(...[1, 2].map(version => ({ id: crypto.randomUUID(), seq: version, project_id: A, task_id: cut.id, kind: 'version', version, link: `https://screener.test/v${version}`, created_at: '2027-01-01T00:00:00Z' })))
  await passed({ vendorId: LAB, name: 'Lab master' })
  await addItem()
  const unit = await progress('ott exec')
  assert.deepEqual([unit.pipeline, unit.deliverables, unit.clearances], [{ done: 1, total: 2 }, { done: 1, total: 2 }, { done: 0, total: 0 }])
  assert.deepEqual(unit.screeners.map(entry => [entry.code, entry.link, entry.approved]), [[cut.code, 'https://screener.test/v2', false]])

  const everything = (await Promise.all(['/deliverables/progress', '/deliverables', `/deliverables/${db.post_deliverables[0].id}`, '/legal/clearances', '/audit'].map(url => call('ott exec', 'GET', url)))).map(result => { ok(result); return result.raw }).join()
  assert.ok(!/Grading Lab|vendorId/.test(everything))
  assert.equal(ok(await call('ott exec', 'GET', '/deliverables/progress')).signsAs, 'network')
  assert.equal(ok(await call('director', 'GET', '/deliverables/progress')).signsAs, 'production')
  assert.equal(ok(await call('supervisor', 'GET', '/deliverables/progress')).signsAs, null)
})

// ─── Clearances ──────────────────────────────────────────────────────────────

test('a song is cleared: licence added, submitted, sent back, fixed and approved by someone else', async () => {
  const key = await addClearance({ unitId: EP1, licensor: 'Label', expiresOn: '2099-01-01' }, 'music head')
  refused(await judge('music head', key, 'submit'), 400, /Add the licence/)
  ok(await attach('music head', key), 201)
  ok(await judge('music head', key, 'submit'))
  refused(await judge('s&p', key, 'reject'), 400)
  ok(await judge('s&p', key, 'reject', { note: 'No signature' }))
  let { clearance } = ok(await call('music head', 'GET', `/legal/clearances/${key}`))
  assert.deepEqual([clearance.status, clearance.decision.note, clearance.canAddFiles], ['rejected', 'No signature', true])
  ok(await attach('music head', key, pdf('हस्ताक्षर signed.pdf')), 201)
  refused(await judge('s&p', key, 'approve'), 409)
  ok(await judge('music head', key, 'submit'))
  refused(await judge('s&p', key, 'approve', { version: 1 }), 409)
  ok(await judge('s&p', key, 'approve'))
  const detail = ok(await call('supervisor', 'GET', `/legal/clearances/${key}`))
  assert.deepEqual([detail.clearance.status, detail.clearance.decision.by], ['cleared', 's&p'])
  assert.deepEqual(detail.files.map(file => file.name), ['licence.pdf', 'हस्ताक्षर signed.pdf'])
  assert.ok(detail.files.every(file => file.url.startsWith('https://files.test/prodsync-private-files/')))
})

test('nobody approves a licence they added or submitted themselves', async () => {
  const added = await addClearance()
  ok(await attach('supervisor', added), 201)
  ok(await judge('music head', added, 'submit'))
  const submitted = await addClearance()
  ok(await attach('music head', submitted), 201)
  ok(await judge('supervisor', submitted, 'submit'))
  for (const key of [added, submitted]) {
    refused(await judge('supervisor', key, 'approve'), 403, /Someone else/)
    ok(await judge('assistant', key, 'approve'))
  }
})

test('who may do what on a clearance, for every role and kind', async () => {
  const can = async (as, kind) => {
    const make = async (status, extra = {}) => { const key = await addClearance({ kind }); Object.assign(clearanceRow(key), { status, version: 1, submitted_by: id('nobody'), ...extra }); return key }
    const files = await make('needed')
    db.post_clearance_files.push({ id: crypto.randomUUID(), project_id: A, clearance_id: files, name: 'x', storage_path: 'x', size_bytes: 1, vendor_id: null, uploaded_by: id('nobody'), uploaded_by_name: 'x', created_at: '' })
    const tried = {
      add: await call(as, 'POST', '/legal/clearances', { kind, title: 'x' }),
      edit: await call(as, 'PATCH', `/legal/clearances/${await make('needed')}`, { title: 'y' }),
      attach: await attach(as, await make('needed')),
      submit: await judge(as, files, 'submit'),
      approve: await judge(as, await make('submitted'), 'approve'),
      reopen: await judge(as, await make('cleared'), 'reopen', { note: 'x' }),
    }
    return Object.keys(tried).filter(action => { assert.ok([200, 201, 403].includes(tried[action].status), `${as} ${action} ${tried[action].raw}`); return tried[action].status < 300 }).join(' ')
  }
  const writer = 'add edit attach submit reopen'
  const expected = {
    supervisor: ['add edit attach submit approve reopen', 'add edit attach submit approve reopen', 'add edit attach submit approve reopen'],
    'music head': [writer, '', ''], 'vfx head': ['', writer, ''], 'di head': ['', '', ''], colorist: ['', '', ''],
    's&p': ['approve', 'approve', 'approve'], director: ['approve', 'approve', 'approve'], owner: ['approve', 'approve', 'approve'], 'ott exec': ['', '', ''], accountant: ['', '', ''],
  }
  for (const [as, rights] of Object.entries(expected)) for (const [index, kind] of ['music', 'font', 'release'].entries()) assert.equal(await can(as, kind), rights[index], `${as} ${kind}`)
  for (const as of ['colorist', 'mixer', 'driver', 'b supervisor']) for (const url of ['/legal/clearances', `/legal/cues?unitId=${EP1}`]) assert.equal((await call(as, 'GET', url)).status, 403, `${as} ${url}`)
})

test('a vendor adds licences to its own clearances and sees no one else\'s, even after the work moves', async () => {
  const mine = await addClearance({ vendorId: SONGS, title: 'Title song' })
  const other = await addClearance({ title: 'Private song' })
  const list = await call('songs', 'GET', '/legal/clearances')
  assert.deepEqual(list.body.clearances.map(entry => entry.title), ['Title song'])
  assert.ok(!/Private|vendorName|Song House/.test(list.raw))
  for (const url of [`/legal/clearances/${other}`]) refused(await call('songs', 'GET', url), 404)
  refused(await attach('songs', other), 404)
  ok(await attach('songs', mine, pdf('songs.pdf')), 201)
  ok(await attach('music head', mine, pdf('production-fee.pdf')), 201)
  const seen = await call('songs', 'GET', `/legal/clearances/${mine}`)
  assert.deepEqual(seen.body.files.map(file => file.name), ['songs.pdf'])
  const fee = db.post_clearance_files.find(file => file.name === 'production-fee.pdf').id
  refused(await call('songs', 'DELETE', `/legal/clearances/${mine}/files/${fee}`), 404)
  for (const [method, url, body] of [['POST', '/legal/clearances', { kind: 'music', title: 'x' }], ['PATCH', `/legal/clearances/${mine}`, { title: 'x' }], ['DELETE', `/legal/clearances/${mine}`], ['GET', `/legal/cues?unitId=${EP1}`], ['GET', `/legal/cues/export?unitId=${EP1}`]]) refused(await call('songs', method, url, body), 403)
  refused(await judge('songs', mine, 'submit'), 403)

  ok(await call('supervisor', 'PATCH', `/legal/clearances/${mine}`, { vendorId: LAB }))
  assert.deepEqual(ok(await call('lab', 'GET', `/legal/clearances/${mine}`)).files, [])
  refused(await call('songs', 'GET', `/legal/clearances/${mine}`), 404)
})

test('licences can state fees: other departments and OTT executives see the status, never the document', async () => {
  const key = await cleared({ title: 'Song' })
  for (const [as, opens] of [['supervisor', true], ['music head', true], ['s&p', true], ['director', true], ['accountant', true], ['editor head', false], ['vfx head', false], ['ott exec', false]]) {
    const result = await call(as, 'GET', `/legal/clearances/${key}`)
    assert.deepEqual([ok(result).opensFiles, result.body.files.length, result.raw.includes('files.test')], [opens, opens ? 1 : 0, opens], as)
  }
})

test('only real documents are stored, and what is refused leaves nothing behind', async () => {
  const key = await addClearance()
  const stored = () => Object.keys(db.__storage?.files ?? {}).filter(file => file.includes('post-licences')).length
  const before = stored()
  for (const form of [pdf('a.pdf', '<html><script>x</script>', 'application/pdf'), pdf('a.pdf', 'MZ program'), pdf('a.pdf', ''), pdf('a.docx', 'PK\u0003\u0004 zip'), new FormData()]) refused(await attach('music head', key, form), 400)
  refused(await attach('music head', key, pdf('big.pdf', `%PDF-${'x'.repeat(15 * 1024 * 1024)}`)), 413)
  refused(await attach('vfx head', key), 403)
  assert.equal(stored(), before)
  ok(await attach('music head', key), 201)
  assert.equal(stored(), before + 1)
  const file = db.post_clearance_files.at(-1)
  ok(await judge('music head', key, 'submit'))
  refused(await attach('music head', key), 409)
  refused(await call('music head', 'DELETE', `/legal/clearances/${key}/files/${file.id}`), 409, /Reopen/)
  ok(await judge('music head', key, 'reopen', { note: 'Wrong file' }))
  ok(await call('music head', 'DELETE', `/legal/clearances/${key}/files/${file.id}`))
  refused(await call('music head', 'DELETE', `/legal/clearances/${key}/files/${file.id}`), 404)
  assert.equal(stored(), before, 'the document itself is gone too')
})

test('an expired licence is not a clearance: it cannot be approved, and holds back a delivery that is not signed yet', async () => {
  const key = await addClearance({ expiresOn: '2020-01-01' })
  ok(await attach('music head', key), 201)
  ok(await judge('music head', key, 'submit'))
  refused(await judge('s&p', key, 'approve'), 409, /expired/)
  const good = await cleared({ expiresOn: '2099-01-01' })
  clearanceRow(good).expires_on = '2020-01-01'
  assert.ok((await milestone('final_delivery')).blockers.includes('2 clearances are not cleared'))
  assert.equal(ok(await call('supervisor', 'GET', `/legal/clearances/${good}`)).clearance.expired, true)
})

test('a clearance under review or granted cannot be edited or removed until it is reopened', async () => {
  const key = await cleared()
  refused(await call('music head', 'PATCH', `/legal/clearances/${key}`, { usage: 'Everywhere' }), 409)
  refused(await call('music head', 'DELETE', `/legal/clearances/${key}`), 409)
  refused(await judge('music head', key, 'reopen'), 400)
  ok(await judge('music head', key, 'reopen', { note: 'Wrong territory' }))
  // A head cannot hand a clearance to another department to slip past its own limits.
  refused(await call('music head', 'PATCH', `/legal/clearances/${key}`, { kind: 'font' }), 403)
  ok(await call('music head', 'PATCH', `/legal/clearances/${key}`, { usage: 'India only' }))
  ok(await call('music head', 'DELETE', `/legal/clearances/${key}`))
  refused(await call('music head', 'GET', `/legal/clearances/${key}`), 404)
  for (const bad of [{ kind: '__proto__', title: 'x' }, { kind: 'music', title: ' ' }, { kind: 'music', title: 'x', expiresOn: '2027-13-01' }, { kind: 'music', title: 'x', unitId: id('b ep') }, { kind: 'music', title: 'x', vendorId: id('caterer') }]) refused(await call('supervisor', 'POST', '/legal/clearances', bad), 400)
})

// ─── Cue sheets ──────────────────────────────────────────────────────────────

const cue = (as, extra = {}) => call(as, 'POST', '/legal/cues', { unitId: EP1, startsAt: '00:01:00', endsAt: '00:02:30', title: 'Theme', composer: 'A. Composer', publisher: 'Pub', usage: 'theme', ...extra })

test('a cue sheet lists the music in order with its length, and exports safely', async () => {
  ok(await cue('music head', { startsAt: '01:00:00', endsAt: '01:01:01', title: '=HYPERLINK("x")', usage: 'background_vocal' }), 201)
  const song = await cleared({ title: 'Theme' })
  ok(await cue('supervisor', { clearanceId: song }), 201)
  const { cues, canEdit } = ok(await call('ott exec', 'GET', `/legal/cues?unitId=${EP1}`))
  assert.deepEqual([canEdit, cues.map(entry => [entry.title, entry.duration, entry.cleared])], [false, [['Theme', '00:01:30', true], ['=HYPERLINK("x")', '00:01:01', null]]])
  const csv = await call('ott exec', 'GET', `/legal/cues/export?unitId=${EP1}`)
  assert.equal(csv.status, 200)
  assert.deepEqual(csv.raw.split('\r\n').slice(1), ['"1","Theme","A. Composer","Pub","Theme or title music","00:01:00","00:02:30","00:01:30","Episode 1: Pilot"', '"2","\'=HYPERLINK(""x"")","A. Composer","Pub","Background vocal","01:00:00","01:01:01","00:01:01","Episode 1: Pilot"'])
  assert.deepEqual(ok(await call('ott exec', 'GET', `/legal/cues?unitId=${EP2}`)).cues, [])
})

test('cues are written by the music department only, and every time and link is checked', async () => {
  for (const as of ['vfx head', 's&p', 'director', 'accountant', 'ott exec']) refused(await cue(as), 403)
  for (const bad of [{ endsAt: '00:01:00' }, { endsAt: '00:00:59' }, { startsAt: '1:00' }, { startsAt: '00:01:75' }, { title: '' }, { usage: 'hasOwnProperty' }, { clearanceId: crypto.randomUUID() }, { clearanceId: await addClearance({ kind: 'font' }) }]) refused(await cue('music head', bad), 400)
  refused(await cue('music head', { unitId: id('b ep') }), 404)
  refused(await call('music head', 'GET', '/legal/cues'), 400)
  const key = ok(await cue('music head'), 201).id
  refused(await call('music head', 'PATCH', `/legal/cues/${key}`, { startsAt: '00:03:00' }), 400, /after it starts/)
  ok(await call('music head', 'PATCH', `/legal/cues/${key}`, { startsAt: '00:03:00', endsAt: '00:04:00' }))
  refused(await call('b supervisor', 'DELETE', `/legal/cues/${key}`, undefined, B), 404)
  refused(await call('director', 'DELETE', `/legal/cues/${key}`), 403)
  ok(await call('music head', 'DELETE', `/legal/cues/${key}`))
  refused(await call('music head', 'DELETE', `/legal/cues/${key}`), 404)
})

// ─── Around it ───────────────────────────────────────────────────────────────

test('another project\'s ids open nothing, and odd addresses get a clear answer', async () => {
  const [master, song] = [await inQc(), await addClearance()]
  for (const [method, url, body] of [
    ['GET', `/deliverables/${master}`], ['PATCH', `/deliverables/${master}`, { name: 'x' }], ['DELETE', `/deliverables/${master}`], ['POST', `/deliverables/${master}/versions`, { link: 'x' }],
    ['POST', `/deliverables/${master}/decision`, { action: 'pass', version: 1 }], ['POST', `/deliverables/${master}/issues`, { version: 1, timecode: '00:00:01', severity: 'minor', note: 'x' }],
    ['GET', `/legal/clearances/${song}`], ['DELETE', `/legal/clearances/${song}`], ['POST', `/legal/clearances/${song}/decision`, { action: 'approve', version: 0 }], ['GET', `/legal/cues/export?unitId=${EP1}`],
  ]) refused(await call('b supervisor', method, url, body, B), 404)
  for (const url of ['/deliverables/nope', '/deliverables?unitId=nope', '/legal/clearances/nope', '/legal/cues?unitId=nope']) refused(await call('supervisor', 'GET', url), 400)
  assert.equal(row(master).status, 'in_qc')
})

test('an episode that still has deliverables, clearances or cues cannot be removed', async () => {
  const remove = () => call('supervisor', 'DELETE', `/units/${EP2}`)
  const master = await addItem({}, [EP2])
  const song = await addClearance({ unitId: EP2 })
  const music = ok(await cue('music head', { unitId: EP2 }), 201).id
  refused(await remove(), 409, /1 delivery checklist item, 1 clearance item, 1 music cue item/)
  ok(await call('supervisor', 'DELETE', `/deliverables/${master}`))
  ok(await call('supervisor', 'DELETE', `/legal/clearances/${song}`))
  ok(await call('supervisor', 'DELETE', `/legal/cues/${music}`))
  ok(await remove())
})

test('QC and compliance entries show up for QC, and a head sees only their department\'s', async () => {
  db.post_audit_logs = []
  await passed()
  await cleared()
  const seen = async as => ok(await call(as, 'GET', '/audit')).entries.map(entry => entry.area)
  assert.deepEqual([...new Set(await seen('qc'))].sort(), ['deliverables', 'legal'])
  assert.deepEqual([...new Set(await seen('di head'))], ['deliverables'])
  assert.deepEqual([...new Set(await seen('music head'))], ['legal'])
})

test('the checklist is listed by episode and then by name, whatever order it was added in', async () => {
  ok(await call('supervisor', 'POST', '/deliverables', { unitIds: [EP2, EP1], items: ['Reel 10', 'Trailer', 'Reel 9'].map(name => ({ kind: 'other', name })) }), 201)
  assert.deepEqual(ok(await call('supervisor', 'GET', '/deliverables')).deliverables.map(item => [item.unitId === EP1 ? 1 : 2, item.name]),
    [1, 2].flatMap(number => ['Reel 9', 'Reel 10', 'Trailer'].map(name => [number, name])))
})

// ─── Found while trying to break Phase 3 ─────────────────────────────────────

test('a refused entry says what is wrong with it, in words written for the person', async () => {
  const key = await inQc()
  refused(await issue('qc', key, { timecode: '14:22' }), 400, /^Write the timecode as HH:MM:SS/)
  refused(await issue('qc', key, { note: ' ' }), 400, /^Describe the issue/)
  refused(await cue('music head', { startsAt: '1:00' }), 400, /^Write times as HH:MM:SS/)
  refused(await call('supervisor', 'POST', '/legal/clearances', { kind: 'music', title: 'x', expiresOn: '2027-02-31' }), 400, /^Use a valid date/)
  refused(await call('supervisor', 'POST', '/deliverables', { unitIds: [EP1], items: [{ kind: 'nope', name: 'x' }] }), 400, /^Choose the kind/)
  // The library's own wording is for developers.
  refused(await issue('qc', key, { severity: 'huge' }), 400, /^Validation failed\.$/)
})

test('a song cleared for one episode does not count as cleared in another', async () => {
  const pilotOnly = await cleared({ title: 'Pilot song', unitId: EP1 })
  const everywhere = await cleared({ title: 'Theme', unitId: null })
  const sheet = async unitId => ok(await call('music head', 'GET', `/legal/cues?unitId=${unitId}`))
  assert.deepEqual((await sheet(EP1)).clearances.map(entry => entry.title).sort(), ['Pilot song', 'Theme'])
  assert.deepEqual((await sheet(EP2)).clearances.map(entry => entry.title), ['Theme'])
  refused(await cue('music head', { unitId: EP2, clearanceId: pilotOnly }), 400, /does not cover/)
  const key = ok(await cue('music head', { unitId: EP2, clearanceId: everywhere }), 201).id
  refused(await call('music head', 'PATCH', `/legal/cues/${key}`, { clearanceId: pilotOnly }), 400, /does not cover/)
  assert.equal((await sheet(EP2)).cues[0].cleared, true)
  // Narrowed to one episode afterwards: the other one loses it.
  clearanceRow(everywhere).unit_id = EP1
  await rowsChanged()
  assert.deepEqual([(await sheet(EP2)).cues[0].cleared, (await sheet(EP2)).cues[0].clearanceId], [null, null])
})

test('of the QC team, only S&P approves licences and opens their documents', async () => {
  const key = await addClearance()
  ok(await attach('music head', key), 201)
  ok(await judge('music head', key, 'submit'))
  const seen = ok(await call('qc', 'GET', `/legal/clearances/${key}`))
  assert.deepEqual([seen.clearance.canJudge, seen.opensFiles, seen.files, seen.clearance.fileCount], [false, false, [], 1])
  for (const action of ['approve', 'reject']) refused(await judge('qc', key, action, { note: 'x' }), 403)
  ok(await judge('s&p', key, 'approve'))
})

test('a department head gives clearances only to vendors of their own department', async () => {
  assert.deepEqual(ok(await call('music head', 'GET', '/legal/clearances')).vendors.map(entry => entry.name), ['Song House'])
  assert.deepEqual(ok(await call('vfx head', 'GET', '/legal/clearances')).vendors, [])
  assert.equal(ok(await call('supervisor', 'GET', '/legal/clearances')).vendors.length, 3)
  refused(await call('music head', 'POST', '/legal/clearances', { kind: 'music', title: 'x', vendorId: LAB }), 400, /vendor/)
  const key = await addClearance({}, 'music head')
  refused(await call('music head', 'PATCH', `/legal/clearances/${key}`, { vendorId: LAB }), 400, /vendor/)
  ok(await call('music head', 'PATCH', `/legal/clearances/${key}`, { vendorId: SONGS }))
  // A Post admin gave it to someone else's vendor: the head can still correct the rest.
  clearanceRow(key).vendor_id = LAB
  ok(await call('music head', 'PATCH', `/legal/clearances/${key}`, { usage: 'Titles' }))
})

test('the reason one vendor was sent back does not reach the next one', async () => {
  const key = await addClearance({ vendorId: SONGS })
  ok(await attach('songs', key), 201)
  ok(await judge('music head', key, 'submit'))
  ok(await judge('s&p', key, 'reject', { note: 'Song House used the wrong rates' }))
  assert.match((await call('songs', 'GET', `/legal/clearances/${key}`)).raw, /wrong rates/)
  ok(await call('supervisor', 'PATCH', `/legal/clearances/${key}`, { vendorId: LAB }))
  for (const url of ['/legal/clearances', `/legal/clearances/${key}`]) assert.ok(!/wrong rates|Song House/.test((await call('lab', 'GET', url)).raw), url)
  assert.ok(db.post_audit_logs.some(entry => entry.details?.note === 'Song House used the wrong rates'), 'the audit trail keeps it')
})

test('the overview does not count an expired licence as cleared, and says when work belongs to no episode', async () => {
  clearanceRow(await cleared({ unitId: EP1, expiresOn: '2099-01-01' })).expires_on = '2020-01-01'
  await cleared({ unitId: EP1 })
  addTask('vfx_shot', 'in_progress', null)
  addTask('vfx_shot', 'approved', null)
  addTask('vfx_shot', 'omitted', null)
  const seen = ok(await call('supervisor', 'GET', '/deliverables/progress'))
  assert.deepEqual(seen.units.find(unit => unit.id === EP1).clearances, { done: 1, total: 2 })
  assert.equal(seen.unplaced, 1)
})

test('a licence is stored under a safe name and as the kind of file it really is', async () => {
  const key = await addClearance()
  for (const name of ['deal.पीडीएफ', 'deal.v1#2', 'deal', 'deal.PDF']) {
    ok(await attach('music head', key, pdf(name, undefined, 'text/html')), 201)
    const file = db.post_clearance_files.at(-1)
    assert.match(file.storage_path, /^[\w/.-]+$/, name)
    assert.equal(file.name, name)
    assert.equal(Object.entries(db.__storage.files).find(([path]) => path.endsWith(file.storage_path))[1].contentType, 'application/pdf')
  }
})

test('a long file name with an emoji at the cut, a broken request and an oversized one are handled, not crashed on', async () => {
  const key = await addClearance()
  ok(await attach('music head', key, pdf(`${'a'.repeat(199)}🎵🎵.pdf`)), 201)
  assert.equal(db.post_clearance_files.at(-1).name, `${'a'.repeat(199)}🎵`)
  const send = body => fetch(`${base}/api/projects/${A}/post/legal/clearances`, { method: 'POST', headers: { Authorization: `Bearer ${id('supervisor')}`, 'Content-Type': 'application/json' }, body })
  assert.equal((await send('{"kind":')).status, 400)
  assert.equal((await send(JSON.stringify({ kind: 'music', title: 'x'.repeat(1100000) }))).status, 413)
})

test('work added to an episode while it is being removed keeps the episode', async () => {
  // The first count finds nothing; then someone adds a master before the removal lands.
  let master
  Object.defineProperty(db.post_units[1], 'deleted_at', {
    configurable: true, enumerable: true, get() { return this._gone ?? null },
    set(value) { this._gone = value; if (value && !master) db.post_deliverables.push(master = { id: crypto.randomUUID(), project_id: A, unit_id: EP2, kind: 'other', name: 'Late', status: 'waiting', version: 0, deleted_at: null }) },
  })
  refused(await call('supervisor', 'DELETE', `/units/${EP2}`), 409, /1 delivery checklist item/)
  assert.equal(db.post_units[1].deleted_at, null)
})

test('work given to a new vendor waits for that vendor\'s file; taking it in-house keeps the file that is there', async () => {
  const key = await addItem({ vendorId: LAB })
  ok(await upload('lab', key), 201)
  ok(await call('supervisor', 'PATCH', `/deliverables/${key}`, { vendorId: null }))
  assert.equal(row(key).status, 'uploaded')
  ok(await call('supervisor', 'PATCH', `/deliverables/${key}`, { vendorId: OTHER_LAB }))
  assert.equal((await item('other lab', key)).deliverable.status, 'waiting')
  refused(await decide('di head', key, 'submit'), 409)
  ok(await upload('other lab', key), 201)
  assert.deepEqual([row(key).status, row(key).version], ['uploaded', 2])
  ok(await decide('di head', key, 'submit'))
})
