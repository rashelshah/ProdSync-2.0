// Post Production Phase 2: drive custody, camera reports, SAN, and the pipeline board. `npm test` in backend/.
const assert = require('node:assert/strict')
const http = require('node:http')
const path = require('node:path')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const names = {}
const id = name => (names[name] ??= `00000000-0000-4000-8000-${String(Object.keys(names).length + 1).padStart(12, '0')}`)
const A = id('project A')
const B = id('project B')
const [VFX_A, VFX_B, SOUND, LEDGER] = ['VFX House A', 'VFX House B', 'Sound Studio', 'Caterer'].map(id)

const member = (project_id, name, role, post_role = null, vendor_id = null) => ({ id: id(`${project_id} ${name}`), project_id, user_id: id(name), role, post_role, vendor_id, status: 'active' })
const PEOPLE = [
  member(A, 'owner', 'executive_producer'),
  member(A, 'supervisor', 'post_member', 'post_supervisor'),
  member(A, 'vfx head', 'post_member', 'vfx_supervisor'),
  member(A, 'sound head', 'post_member', 'supervising_sound_editor'),
  member(A, 'music head', 'post_member', 'music_supervisor'),
  member(A, 'data head', 'post_member', 'lead_data_manager'),
  member(A, 'dit', 'camera_operator', 'dit'),
  member(A, 'runner', 'post_member', 'post_runner'),
  member(A, 'vfx crew', 'post_member', 'vfx_coordinator'),
  member(A, 'mixer', 'post_member', 'mixing_engineer'),
  member(A, 'vendor A', 'post_member', 'vfx_vendor', VFX_A),
  member(A, 'vendor B', 'post_member', 'vfx_vendor', VFX_B),
  member(A, 'sound vendor', 'post_member', 'sound_vendor', SOUND),
  member(A, 'qc', 'post_member', 'qc_operator'),
  member(A, 'director', 'post_member', 'director'),
  member(A, 'ott exec', 'post_member', 'ott_post_executive'),
  member(A, 'accountant', 'post_member', 'post_accountant'),
  member(A, 'driver', 'driver'),
  member(B, 'b owner', 'executive_producer'),
  member(B, 'b supervisor', 'post_member', 'post_supervisor'),
]
const db = {
  projects: [[A, 'owner'], [B, 'b owner']].map(([key, owner]) => ({ id: key, owner_id: id(owner), name: 'P', is_archived: false, project_phase: 'production' })),
  project_members: PEOPLE,
  users: [...new Set(PEOPLE.map(row => row.user_id))].map(key => ({ id: key, email: `${key}@test.dev`, full_name: Object.keys(names).find(name => names[name] === key) })),
  project_vendors: [
    { id: VFX_A, project_id: A, name: 'VFX House A', post_vendor_type: 'vfx_vendor' },
    { id: VFX_B, project_id: A, name: 'VFX House B', post_vendor_type: 'vfx_vendor' },
    { id: SOUND, project_id: A, name: 'Sound Studio', post_vendor_type: 'sound_vendor' },
    { id: LEDGER, project_id: A, name: 'Caterer' },
  ],
  script_scenes: [
    { id: id('scene 12'), project_id: A, scene_number: '12', slugline: 'INT. SECRET LAIR - NIGHT', status: 'drafted', sort_order: 12 },
    { id: id('b scene'), project_id: B, scene_number: '1', slugline: 'EXT. OTHER FILM', status: 'drafted', sort_order: 1 },
  ],
  post_units: [{ id: id('ep 1'), project_id: A, kind: 'episode', number: 1, title: 'Pilot', deleted_at: null }],
  post_audit_logs: [], post_flags: [], post_invites: [], post_drives: [], post_drive_moves: [], post_rolls: [], post_roll_checks: [], post_storages: [], post_tasks: [], post_task_events: [],
  __unique: {
    post_drives: row => `${row.project_id} ${row.label.toLowerCase()}`,
    post_drive_moves: row => `${row.drive_id} ${row.number}`,
    post_rolls: row => (row.deleted_at ? null : `${row.project_id} ${row.roll.toLowerCase()}`),
    post_storages: row => (row.deleted_at ? null : `${row.project_id} ${row.name.toLowerCase()}`),
    post_tasks: row => `${row.project_id} ${row.code.toLowerCase()}`,
    post_task_events: row => (row.version ? `${row.task_id} ${row.version}` : null),
  },
}
const latest = (table, keyOf, order) => () => [...new Map([...db[table]].sort((a, b) => a[order] - b[order]).map(row => [keyOf(row), row])).values()]
Object.defineProperty(db, 'post_drive_custody', { get: latest('post_drive_moves', row => row.drive_id, 'number') })
Object.defineProperty(db, 'post_roll_checks_latest', { get: latest('post_roll_checks', row => `${row.roll_id} ${row.target}`, 'seq') })

let server, base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  server = http.createServer(loadApp(db))
  await new Promise(resolve => server.listen(0, resolve))
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

async function post(as, method, url, body, project = A) {
  // A status change says what the person was looking at. Unless a test is about that, it is how things are now.
  const seen = /^\/pipeline\/([^/]+)\/status$/.exec(url)
  if (seen && !body.blind) {
    const row = db.post_tasks.find(item => item.id === seen[1])
    body = { from: row?.status ?? 'not_started', version: row?.version ?? 0, ...body }
  }
  const response = await fetch(`${base}/api/projects/${project}/post${url}`, {
    method, headers: { Authorization: `Bearer ${id(as)}`, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body),
  })
  const raw = await response.text()
  let parsed = null
  try { parsed = JSON.parse(raw) } catch { /* not json */ }
  return { status: response.status, body: parsed, raw }
}
const ok = (result, status = 200) => { assert.equal(result.status, status, result.raw); return result.body }

const MD5 = 'd41d8cd98f00b204e9800998ecf8427e'
const OTHER = '0cc175b9c0f1b6a831c399e269772661'
let count = 0
const newDrive = async (as = 'dit') => { const label = `SHUTTLE-${++count}`; return { label, id: ok(await post(as, 'POST', '/media/drives', { label, location: 'Set' }), 201).id } }
const move = (as, drive, after, body) => post(as, 'POST', `/media/drives/${drive.id}/moves`, { after, ...body })
const newRoll = async (extra = {}) => { const roll = `A${String(++count).padStart(3, '0')}`; return { roll, id: ok(await post('dit', 'POST', '/media/rolls', { roll, shootDate: '2027-01-05', ...extra }), 201).id } }
const check = (as, roll, body) => post(as, 'POST', `/media/rolls/${roll.id}/checks`, { algorithm: 'md5', checksum: MD5, ...body })
const rollState = async roll => ok(await post('supervisor', 'GET', `/media/rolls?search=${roll.roll}`)).rolls[0]
const driveState = async (as, drive) => ok(await post(as, 'GET', '/media')).drives.find(row => row.id === drive.id)
const newTask = async (extra = {}, as = 'supervisor') => { const code = `VFX_${++count}`; return { code, id: ok(await post(as, 'POST', '/pipeline', { kind: 'vfx_shot', codes: [code], ...extra }), 201).ids[0] } }
const task = async (as, item) => post(as, 'GET', `/pipeline/${item.id}`)
let san
const volume = async () => (san ??= ok(await post('data head', 'POST', '/media/storages', { name: 'SAN 1', capacityTb: 100, usedTb: 40 }), 201).id)

// ─── Media ───────────────────────────────────────────────────────────────────

test('a drive is traced from set to SAN: every hand it passed through and what it carried', async () => {
  const drive = await newDrive()
  const roll = await newRoll({ driveId: drive.id, check: { algorithm: 'md5', checksum: MD5.toUpperCase() } })

  ok(await move('dit', drive, 1, { kind: 'handover', to: { type: 'member', id: id('runner') }, location: 'Van' }), 201)
  let state = await driveState('supervisor', drive)
  assert.deepEqual([state.custody.holder, state.custody.confirmed, state.rolls.notOnSan], ['runner', false, 1])
  assert.equal((await driveState('runner', drive)).custody.isYou, true)

  ok(await move('runner', drive, 2, { kind: 'received' }), 201)
  ok(await move('runner', drive, 3, { kind: 'handover', to: { type: 'member', id: id('data head') }, location: 'Edit studio' }), 201)
  ok(await move('data head', drive, 4, { kind: 'received' }), 201)
  assert.deepEqual(ok(await check('dit', roll, { target: 'san', storageId: await volume() }), 201), { matched: true })
  ok(await check('dit', roll, { target: 'lto', tape: 'LTO-0001' }), 201)

  const history = ok(await post('accountant', 'GET', `/media/drives/${drive.id}`))
  assert.deepEqual(history.moves.map(row => [row.number, row.kind, row.from, row.holder]), [
    [5, 'received', 'data head', 'data head'], [4, 'handover', 'runner', 'data head'], [3, 'received', 'runner', 'runner'], [2, 'handover', 'dit', 'runner'], [1, 'handover', null, 'dit'],
  ])
  assert.deepEqual([history.rolls[0].roll, history.rolls[0].san.state, history.rolls[0].san.where, history.rolls[0].lto.state], [roll.roll, 'verified', 'SAN 1', 'verified'])
  state = await driveState('supervisor', drive)
  assert.deepEqual([state.rolls.notOnSan, state.rolls.safeToReuse], [0, true])

  const actions = db.post_audit_logs.filter(row => [drive.id, roll.id].includes(row.entity_id)).map(row => row.action)
  assert.deepEqual(actions, ['added drive', 'logged roll', 'handed over drive', 'confirmed receipt of drive', 'handed over drive', 'confirmed receipt of drive', 'verified roll', 'verified roll'])
})

test('custody: only the person it was handed to, or a data head, confirms it', async () => {
  const drive = await newDrive()
  ok(await move('dit', drive, 1, { kind: 'handover', to: { type: 'member', id: id('runner') } }), 201)
  assert.equal((await move('dit', drive, 2, { kind: 'received' })).status, 403, 'the giver cannot confirm for the receiver')
  assert.equal((await move('vfx head', drive, 2, { kind: 'received' })).status, 403, 'another department\'s head cannot either')
  ok(await move('data head', drive, 2, { kind: 'received' }), 201)
  assert.equal((await move('runner', drive, 3, { kind: 'received' })).status, 409, 'nothing left to confirm')
})

test('custody: taking a drive yourself, or giving it to someone without a login, needs no confirmation', async () => {
  const drive = await newDrive()
  ok(await move('runner', drive, 1, { kind: 'handover', to: { type: 'member', id: id('runner') } }), 201)
  assert.equal((await driveState('dit', drive)).custody.confirmed, true)
  ok(await move('runner', drive, 2, { kind: 'handover', to: { type: 'other', name: 'Bank vault' } }), 201)
  assert.deepEqual([(await driveState('dit', drive)).custody.holder, (await driveState('dit', drive)).custody.confirmed], ['Bank vault', true])
})

test('custody: a line logged on old information is refused', async () => {
  const drive = await newDrive()
  const toRunner = { kind: 'handover', to: { type: 'member', id: id('runner') } }
  ok(await move('dit', drive, 1, toRunner), 201)
  assert.equal((await move('dit', drive, 1, toRunner)).status, 409)
  assert.equal((await move('dit', drive, 99, toRunner)).status, 409)
  const racing = await Promise.all(Array.from({ length: 5 }, () => move('dit', drive, 2, { kind: 'handover', to: { type: 'other', name: 'Vault' } })))
  assert.deepEqual(racing.map(row => row.status).sort(), [201, 409, 409, 409, 409])
})

test('custody: missing needs an explanation, keeps the last holder, and ends when the drive turns up', async () => {
  const drive = await newDrive()
  assert.equal((await move('dit', drive, 1, { kind: 'missing' })).status, 400)
  ok(await move('dit', drive, 1, { kind: 'missing', note: 'Not in the van' }), 201)
  assert.deepEqual([(await driveState('dit', drive)).custody.kind, (await driveState('dit', drive)).custody.holder], ['missing', 'dit'])
  assert.equal((await move('dit', drive, 2, { kind: 'missing', note: 'Still' })).status, 409)
  assert.equal((await move('dit', drive, 2, { kind: 'received' })).status, 409)
  ok(await move('dit', drive, 2, { kind: 'handover', to: { type: 'member', id: id('dit') }, condition: 'damaged', note: 'Found under a seat' }), 201)
  ok(await move('dit', drive, 3, { kind: 'handover', to: { type: 'other', name: 'Vault' } }), 201)
  assert.equal((await driveState('dit', drive)).custody.condition, 'damaged', 'damage is not forgotten at the next handover')
})

test('a drive cannot be retired while something on it is not safely on the SAN', async () => {
  const drive = await newDrive()
  const roll = await newRoll({ driveId: drive.id, check: { algorithm: 'md5', checksum: MD5 } })
  assert.equal((await move('dit', drive, 1, { kind: 'retired' })).status, 403)
  assert.equal((await move('data head', drive, 1, { kind: 'retired' })).status, 409)
  ok(await check('dit', roll, { target: 'san', storageId: await volume(), checksum: OTHER }), 201)
  assert.equal((await move('data head', drive, 1, { kind: 'retired' })).status, 409, 'a copy that does not match is not a copy')
  ok(await check('dit', roll, { target: 'san', storageId: await volume() }), 201)
  ok(await move('data head', drive, 1, { kind: 'retired' }), 201)
  assert.equal((await move('dit', drive, 2, { kind: 'handover', to: { type: 'member', id: id('dit') } })).status, 403)
  assert.equal((await post('dit', 'POST', '/media/rolls', { roll: 'Z1', shootDate: '2027-01-05', driveId: drive.id })).status, 400)
  ok(await move('data head', drive, 2, { kind: 'handover', to: { type: 'member', id: id('dit') } }), 201)
})

test('the server compares checksums; nobody can just say a copy is fine', async () => {
  const roll = await newRoll()
  const toSan = { target: 'san', storageId: await volume() }
  assert.equal((await check('dit', roll, toSan)).status, 400, 'nothing from set to compare with')
  ok(await check('dit', roll, { target: 'set' }), 201)
  assert.deepEqual(ok(await check('dit', roll, { ...toSan, checksum: OTHER, matched: true }), 201), { matched: false })
  assert.equal((await rollState(roll)).san.state, 'mismatch')
  assert.equal(ok(await post('dit', 'GET', '/media')).summary.attention >= 1, true)
  ok(await check('dit', roll, toSan), 201)
  assert.equal((await rollState(roll)).san.state, 'verified')

  // Crew cannot swap the reference; when a head corrects it, earlier copies have to be checked again.
  assert.equal((await check('dit', roll, { target: 'set', checksum: OTHER })).status, 403)
  assert.equal((await check('vfx head', roll, { target: 'set', checksum: OTHER })).status, 403)
  ok(await check('data head', roll, { target: 'set', checksum: OTHER }), 201)
  assert.equal((await rollState(roll)).san.state, 'mismatch')
  assert.deepEqual(ok(await post('qc', 'GET', `/media/rolls/${roll.id}/checks`)).checks.map(row => [row.target, row.matched]), [['set', null], ['san', true], ['san', false], ['set', null]])
})

test('checksums: wrong length, wrong letters, wrong kind and missing places are refused', async () => {
  const roll = await newRoll({ check: { algorithm: 'md5', checksum: MD5 } })
  const storageId = await volume()
  for (const body of [
    { target: 'san', storageId, checksum: MD5.slice(1) }, { target: 'san', storageId, checksum: `${MD5.slice(1)}g` }, { target: 'san', storageId, checksum: '' },
    { target: 'san', storageId, algorithm: 'sha256' }, { target: 'san', storageId, algorithm: 'xxh128' }, { target: 'san', storageId, algorithm: 'crc32' },
    { target: 'san' }, { target: 'lto' }, { target: 'lto', tape: '  ' }, { target: 'usb', tape: 'x' },
  ]) assert.equal((await check('dit', roll, body)).status, 400, JSON.stringify(body))
  assert.equal((await check('dit', roll, { target: 'san', storageId: id('no volume') })).status, 404)
  assert.equal(db.post_roll_checks.filter(row => row.roll_id === roll.id).length, 1)
  assert.equal((await post('dit', 'POST', '/media/rolls', { roll: 'BAD', shootDate: '2027-01-05', check: { algorithm: 'md5', checksum: 'abc' } })).status, 400)
  assert.equal(db.post_rolls.some(row => row.roll === 'BAD'), false, 'a bad checksum does not leave half a report behind')
})

test('camera reports: awkward input, duplicates, edits, filters and paging', async () => {
  const good = { roll: 'C001', shootDate: '2027-01-05' }
  for (const body of [{}, { roll: 'x' }, { ...good, roll: ' ' }, { ...good, shootDate: null }, { ...good, shootDate: '2027-02-30' }, { ...good, clipCount: -1 }, { ...good, clipCount: 1.5 }, { ...good, sizeGb: -4 }, { ...good, driveId: 'x' }]) {
    assert.equal((await post('dit', 'POST', '/media/rolls', body)).status, 400, JSON.stringify(body))
  }
  assert.equal((await post('dit', 'POST', '/media/rolls', { ...good, driveId: id('no drive') })).status, 404)
  const roll = await newRoll({ scenes: '12, 14A', sizeGb: 512.5 })
  assert.equal((await post('dit', 'POST', '/media/rolls', { ...good, roll: roll.roll.toLowerCase() })).status, 409)

  const patch = body => post('dit', 'PATCH', `/media/rolls/${roll.id}`, body)
  const logged = db.post_audit_logs.length
  ok(await patch({ scenes: '12, 14A', sizeGb: 512.5 }))
  assert.equal(db.post_audit_logs.length, logged, 'nothing changed, nothing logged')
  ok(await patch({ proxyStatus: 'failed' }))
  assert.deepEqual(db.post_audit_logs.at(-1).details, { proxyStatus: { from: 'not_started', to: 'failed' } })
  assert.equal(ok(await post('dit', 'GET', `/media/rolls?state=attention&search=${roll.roll}`)).total, 1)
  assert.equal(ok(await post('dit', 'GET', `/media/rolls?state=attention&search=14a`)).total, 1, 'scenes are searchable')
  assert.equal((await patch({ proxyStatus: 'great' })).status, 400)

  assert.equal((await post('dit', 'DELETE', `/media/rolls/${roll.id}`)).status, 403)
  ok(await post('data head', 'DELETE', `/media/rolls/${roll.id}`))
  assert.equal((await post('data head', 'DELETE', `/media/rolls/${roll.id}`)).status, 404)
  assert.equal((await patch({ notes: 'x' })).status, 404)
  ok(await post('dit', 'POST', '/media/rolls', { ...good, roll: roll.roll }), 201)

  for (let n = 0; n < 130; n++) db.post_rolls.push({ id: id(`bulk ${n}`), project_id: A, roll: `BULK${String(n).padStart(3, '0')}`, shoot_date: '2027-03-01', camera: '', scenes: '', notes: '', drive_id: null, proxy_status: 'done', created_by_name: 'x', deleted_at: null })
  const [first, second] = [ok(await post('dit', 'GET', '/media/rolls?search=bulk')), ok(await post('dit', 'GET', '/media/rolls?search=bulk&offset=100'))]
  assert.deepEqual([first.total, first.rolls.length, second.rolls.length], [130, 100, 30])
  db.post_rolls = db.post_rolls.filter(row => !row.roll.startsWith('BULK'))
})

test('SAN: crew log the reading, heads change the volume, and used never exceeds capacity', async () => {
  const url = `/media/storages/${await volume()}`
  ok(await post('dit', 'PATCH', url, { usedTb: 96 }))
  assert.deepEqual(db.post_audit_logs.at(-1).details, { usedTb: { from: 40, to: 96 } })
  assert.equal(ok(await post('qc', 'GET', '/media')).storages[0].readBy, 'dit')
  assert.equal((await post('dit', 'PATCH', url, { usedTb: 101 })).status, 400)
  assert.equal((await post('dit', 'PATCH', url, { usedTb: -1 })).status, 400)
  assert.equal((await post('dit', 'PATCH', url, { capacityTb: 500 })).status, 403)
  assert.equal((await post('data head', 'PATCH', url, { capacityTb: 50 })).status, 400, 'smaller than what is on it')
  assert.equal((await post('data head', 'POST', '/media/storages', { name: ' san 1 ', capacityTb: 5, usedTb: 0 })).status, 409)
  for (const body of [{ name: 'S', capacityTb: 0, usedTb: 0 }, { name: '', capacityTb: 5, usedTb: 0 }, { name: 'S', capacityTb: 5, usedTb: 6 }]) assert.equal((await post('data head', 'POST', '/media/storages', body)).status, 400)
  assert.equal((await post('dit', 'POST', '/media/storages', { name: 'S2', capacityTb: 5, usedTb: 0 })).status, 403)
})

test('media: who may do what, for every kind of role', async () => {
  const drive = await newDrive()
  const can = async as => ok(await post(as, 'GET', '/media')).can
  for (const as of ['owner', 'qc', 'director', 'ott exec', 'accountant']) {
    assert.equal((await can(as)).write, as === 'nobody', as)
    assert.equal((await post(as, 'POST', '/media/drives', { label: 'Nope' })).status, 403, as)
    assert.equal((await move(as, drive, 1, { kind: 'missing', note: 'x' })).status, 403, as)
    assert.equal((await post(as, 'POST', '/media/rolls', { roll: 'N', shootDate: '2027-01-01' })).status, 403, as)
  }
  assert.deepEqual(await can('supervisor'), { write: true, manage: true })
  assert.deepEqual(await can('data head'), { write: true, manage: true })
  assert.deepEqual(await can('vfx head'), { write: true, manage: false })
  assert.deepEqual(await can('dit'), { write: true, manage: false })
  assert.equal((await post('driver', 'GET', '/media')).status, 403)
})

test('a vendor sees only the drives it is holding, and nothing about their past or contents', async () => {
  const [mine, theirs] = [await newDrive(), await newDrive()]
  await newRoll({ driveId: mine.id })
  ok(await move('dit', mine, 1, { kind: 'handover', to: { type: 'vendor', id: VFX_A }, note: 'Budget is tight, be careful' }), 201)
  ok(await move('dit', theirs, 1, { kind: 'handover', to: { type: 'vendor', id: VFX_B } }), 201)

  const seen = await post('vendor A', 'GET', '/media')
  assert.deepEqual(seen.body.drives.map(row => row.label), [mine.label])
  for (const secret of [theirs.label, 'VFX House B', '"dit"', 'Budget', 'SAN 1']) assert.ok(!seen.raw.includes(secret), secret)
  assert.deepEqual([seen.body.storages, seen.body.summary, seen.body.recipients], [[], null, null])

  for (const url of [`/media/drives/${mine.id}`, `/media/drives/${theirs.id}`, '/media/rolls', `/media/rolls/${id('any')}/checks`]) assert.equal((await post('vendor A', 'GET', url)).status, 403, url)
  assert.equal((await move('vendor A', mine, 2, { kind: 'missing', note: 'x' })).status, 403)
  ok(await move('dit', mine, 2, { kind: 'handover', to: { type: 'member', id: id('dit') } }), 201)
  assert.deepEqual(ok(await post('vendor A', 'GET', '/media')).drives, [], 'gone from their list once returned')
})

test('drives go only to people and vendors in Post on this project', async () => {
  const drive = await newDrive()
  for (const to of [{ type: 'member', id: id('driver') }, { type: 'member', id: id('vendor A') }, { type: 'member', id: id('ott exec') }, { type: 'member', id: id('b supervisor') }, { type: 'vendor', id: LEDGER }, { type: 'vendor', id: id('nobody') }]) {
    assert.equal((await move('dit', drive, 1, { kind: 'handover', to })).status, 404, JSON.stringify(to))
  }
  for (const to of [undefined, { type: 'other', name: ' ' }, { type: 'other' }, { type: 'planet', id: A }]) assert.equal((await move('dit', drive, 1, { kind: 'handover', to })).status, 400)
  assert.equal((await post('dit', 'POST', '/media/drives', { label: drive.label.toLowerCase() })).status, 409)
})

// ─── Pipeline ────────────────────────────────────────────────────────────────

test('a VFX shot from assignment to approval, with a round of changes', async () => {
  const shot = await newTask({ vendorId: VFX_A, sceneId: id('scene 12'), unitId: id('ep 1'), brief: 'Remove the wires', dueDate: '2027-04-01' })
  ok(await post('vendor A', 'POST', `/pipeline/${shot.id}/status`, { status: 'in_progress' }), 200)
  assert.deepEqual(ok(await post('vendor A', 'POST', `/pipeline/${shot.id}/versions`, { link: 'https://files.test/v1.mov', note: 'First pass' }), 201), { version: 1 })
  assert.equal((await post('vfx head', 'POST', `/pipeline/${shot.id}/status`, { status: 'changes_requested' })).status, 400, 'has to say what')
  ok(await post('vfx head', 'POST', `/pipeline/${shot.id}/status`, { status: 'changes_requested', note: 'Wire visible at 00:00:04' }))
  assert.deepEqual(ok(await post('vendor A', 'POST', `/pipeline/${shot.id}/versions`, { link: '/deliveries/v2.mov', checksum: MD5 }), 201), { version: 2 })
  ok(await post('vfx head', 'POST', `/pipeline/${shot.id}/status`, { status: 'approved' }))

  const { task: done, events } = ok(await task('vendor A', shot))
  assert.deepEqual([done.status, done.version, done.sceneNumber, done.unitLabel, done.brief], ['approved', 2, '12', 'Episode 1: Pilot', 'Remove the wires'])
  assert.deepEqual(events.map(event => [event.kind, event.to, event.version ?? null]), [['status', 'approved', null], ['version', 'in_review', 2], ['status', 'changes_requested', null], ['version', 'in_review', 1], ['status', 'in_progress', null]])
  assert.equal(events[2].body, 'Wire visible at 00:00:04')

  assert.equal((await post('vendor A', 'POST', `/pipeline/${shot.id}/versions`, { link: 'x' })).status, 409, 'approved work is closed')
  assert.equal((await post('vendor A', 'POST', `/pipeline/${shot.id}/status`, { status: 'in_progress' })).status, 403)
  assert.equal(db.post_audit_logs.filter(row => row.entity_id === shot.id && row.action === 'approved').length, 1)
})

test('vendors see only their own shots, and never each other', async () => {
  const [mine, theirs, inHouse] = [await newTask({ vendorId: VFX_A }), await newTask({ vendorId: VFX_B, title: 'B only' }), await newTask({ assigneeId: id('vfx crew'), sceneId: id('scene 12') })]
  const list = await post('vendor A', 'GET', '/pipeline')
  assert.ok(list.body.tasks.some(row => row.id === mine.id))
  for (const secret of [theirs.code, 'B only', inHouse.code, 'VFX House', 'SECRET LAIR', 'vfx crew']) assert.ok(!list.raw.includes(secret), secret)
  assert.equal(list.body.counts.vfx.total, list.body.tasks.filter(row => row.status !== 'omitted').length, 'totals do not give away other work')
  for (const url of [`?search=${theirs.code}`, '?status=not_started&stage=vfx']) assert.ok(!(await post('vendor A', 'GET', `/pipeline${url}`)).raw.includes(theirs.id))

  for (const other of [theirs, inHouse]) {
    assert.equal((await task('vendor A', other)).status, 404)
    assert.equal((await post('vendor A', 'POST', `/pipeline/${other.id}/status`, { status: 'in_progress' })).status, 404)
    assert.equal((await post('vendor A', 'POST', `/pipeline/${other.id}/versions`, { link: 'x' })).status, 404)
    assert.equal((await post('vendor A', 'POST', `/pipeline/${other.id}/notes`, { body: 'hello' })).status, 404)
  }
  assert.equal((await post('vendor A', 'GET', '/pipeline/options')).status, 403)
  assert.equal((await post('vendor A', 'POST', '/pipeline', { kind: 'vfx_shot', codes: ['HACK'] })).status, 403)
  assert.equal((await post('vendor A', 'PATCH', `/pipeline/${mine.id}`, { dueDate: '2030-01-01' })).status, 403)
})

test('when a shot moves to another vendor, neither sees the other\'s part', async () => {
  const shot = await newTask({ vendorId: VFX_A })
  ok(await post('vendor A', 'POST', `/pipeline/${shot.id}/versions`, { link: 'https://files.test/secret-a.mov', note: 'By A' }), 201)
  ok(await post('vfx head', 'PATCH', `/pipeline/${shot.id}`, { vendorId: VFX_B }))
  assert.equal((await task('vendor A', shot)).status, 404)

  const forB = await task('vendor B', shot)
  assert.deepEqual(forB.body.events, [])
  assert.ok(!forB.raw.includes('secret-a'))
  assert.deepEqual(ok(await post('vendor B', 'POST', `/pipeline/${shot.id}/versions`, { link: 'https://files.test/b.mov' }), 201), { version: 2 })
  assert.equal(ok(await task('vfx head', shot)).events.length, 2, 'the production sees the whole story')

  ok(await post('vfx head', 'PATCH', `/pipeline/${shot.id}`, { vendorId: VFX_A }))
  const back = await task('vendor A', shot)
  assert.ok(back.raw.includes('secret-a') && !back.raw.includes('b.mov'))
})

test('production notes on a vendor\'s shot stay inside unless shared', async () => {
  const shot = await newTask({ vendorId: VFX_A })
  const note = (as, body) => post(as, 'POST', `/pipeline/${shot.id}/notes`, body)
  ok(await note('vfx head', { body: 'They are too expensive' }), 201)
  ok(await note('vfx head', { body: 'Please match the plate', shared: true }), 201)
  ok(await note('vendor A', { body: 'Will do', shared: false }), 201)
  ok(await note('director', { body: 'Private thought' }), 201)

  const seen = ok(await task('vendor A', shot))
  assert.deepEqual(seen.events.map(event => event.body), ['Will do', 'Please match the plate'])
  assert.equal(seen.canShare, false)
  assert.equal(ok(await task('vfx crew', shot)).events.length, 4)
  assert.deepEqual(ok(await task('ott exec', shot)).events.map(event => event.body), ['Will do', 'Please match the plate'])
  for (const as of ['qc', 'accountant', 'mixer']) assert.equal((await note(as, { body: 'Hi' })).status, 403, as)
  for (const body of [{}, { body: '  ' }, { body: 'x'.repeat(4001) }]) assert.equal((await note('vfx head', body)).status, 400)
})

test('an OTT executive follows the work without names of vendors or staff, in the board, drives and audit trail', async () => {
  const shot = await newTask({ vendorId: VFX_A, title: 'Dragon' })
  await newTask({ assigneeId: id('vfx crew') })
  ok(await post('vendor A', 'POST', `/pipeline/${shot.id}/versions`, { link: 'https://files.test/d.mov' }), 201)
  ok(await post('vfx head', 'PATCH', `/pipeline/${shot.id}`, { title: 'Dragon 2', vendorId: VFX_B }))
  const drive = await newDrive()
  ok(await move('dit', drive, 1, { kind: 'handover', to: { type: 'vendor', id: VFX_A }, location: 'VFX House A office', note: 'For VFX House A' }), 201)
  ok(await move('dit', drive, 2, { kind: 'handover', to: { type: 'member', id: id('dit') } }), 201)

  for (const url of ['/pipeline', `/pipeline/${shot.id}`, '/media', `/media/drives/${drive.id}`, '/audit', '/audit?area=pipeline', '/audit?area=media']) {
    const seen = await post('ott exec', 'GET', url)
    assert.equal(seen.status, 200, url)
    for (const secret of ['VFX House', 'vendor A', 'vfx crew', VFX_A]) assert.ok(!seen.raw.includes(secret), `${url} shows ${secret}`)
  }
  assert.equal((await post('ott exec', 'POST', `/pipeline/${shot.id}/notes`, { body: 'Looks great' })).status, 201)
  assert.equal((await post('ott exec', 'POST', `/pipeline/${shot.id}/status`, { status: 'approved' })).status, 403)
})

test('heads run their own department\'s work and hire only its people and vendors', async () => {
  const add = (as, kind, extra = {}) => post(as, 'POST', '/pipeline', { kind, codes: [`X_${++count}`], ...extra })
  assert.equal((await add('vfx head', 'grade')).status, 403)
  assert.equal((await add('sound head', 'music')).status, 403, 'music has its own head')
  assert.equal((await add('music head', 'music')).status, 201)
  assert.equal((await add('data head', 'offline_edit')).status, 403)
  for (const as of ['dit', 'vfx crew', 'qc', 'director', 'accountant', 'ott exec']) assert.equal((await add(as, 'vfx_shot')).status, 403, as)

  assert.equal((await add('vfx head', 'vfx_shot', { vendorId: SOUND })).status, 400)
  assert.equal((await add('vfx head', 'vfx_shot', { assigneeId: id('mixer') })).status, 400)
  assert.equal((await add('supervisor', 'vfx_shot', { vendorId: SOUND })).status, 201, 'a Post admin can')
  for (const assigneeId of [id('vendor A'), id('qc'), id('director'), id('driver'), id('b supervisor')]) assert.equal((await add('supervisor', 'vfx_shot', { assigneeId })).status, 400)
  assert.equal((await add('supervisor', 'vfx_shot', { vendorId: LEDGER })).status, 400, 'not a post vendor')
  assert.equal((await add('supervisor', 'vfx_shot', { vendorId: VFX_A, assigneeId: id('vfx crew') })).status, 400)

  const options = ok(await post('vfx head', 'GET', '/pipeline/options'))
  assert.deepEqual([options.vendors.map(row => row.name), options.people.map(row => row.name).sort()], [['VFX House A', 'VFX House B'], ['vfx crew', 'vfx head']])
  const mix = await newTask({ kind: 'final_mix' })
  assert.equal((await post('vfx head', 'PATCH', `/pipeline/${mix.id}`, { title: 'x' })).status, 403)
  assert.equal((await post('vfx head', 'POST', `/pipeline/${mix.id}/status`, { status: 'approved' })).status, 403)
})

test('crew move their department\'s work along but cannot approve it', async () => {
  const shot = await newTask()
  const status = (as, value) => post(as, 'POST', `/pipeline/${shot.id}/status`, { status: value })
  assert.equal((await status('mixer', 'in_progress')).status, 403)
  ok(await status('vfx crew', 'in_progress'))
  assert.equal((await status('vfx crew', 'in_progress')).status, 409)
  for (const value of ['approved', 'changes_requested', 'on_hold', 'omitted', 'not_started']) assert.equal((await status('vfx crew', value)).status, 403, value)
  assert.equal((await status('vfx crew', 'finished')).status, 400)
  ok(await status('vfx crew', 'in_review'))
  ok(await status('vfx head', 'on_hold'))
  assert.equal((await status('vfx crew', 'in_progress')).status, 403, 'only the head takes it off hold')

  // Someone from another department can be given one item.
  const loan = await newTask({ assigneeId: id('mixer') })
  ok(await post('mixer', 'POST', `/pipeline/${loan.id}/status`, { status: 'in_progress' }))
  assert.deepEqual(ok(await post('mixer', 'GET', '/pipeline?mine=1')).tasks.map(row => row.id), [loan.id])
})

test('a version sent while the shot changes is either accepted or leaves no trace', async () => {
  for (let round = 0; round < 10; round++) {
    const shot = await newTask({ vendorId: VFX_A })
    const sent = await Promise.all([
      post('supervisor', 'POST', `/pipeline/${shot.id}/status`, { status: 'on_hold' }),
      ...Array.from({ length: 4 }, () => post('vendor A', 'POST', `/pipeline/${shot.id}/versions`, { link: 'x' })),
    ])
    const accepted = sent.slice(1).filter(row => row.status === 201).length
    const versions = db.post_task_events.filter(row => row.task_id === shot.id && row.kind === 'version').map(row => row.version)
    assert.deepEqual(versions, Array.from({ length: accepted }, (_, n) => n + 1))
    assert.equal(db.post_tasks.find(row => row.id === shot.id).version, accepted)
  }
})

test('many shots at once are added together or not at all', async () => {
  const codes = Array.from({ length: 200 }, (_, n) => `BULK_${String(n).padStart(3, '0')}`)
  const add = list => post('vfx head', 'POST', '/pipeline', { kind: 'vfx_shot', codes: list, vendorId: VFX_B })
  assert.equal((await add([...codes, 'ONE_MORE'])).status, 400)
  assert.equal((await add(['DUP', 'dup'])).status, 400)
  assert.equal(ok(await add(codes), 201).ids.length, 200)
  assert.equal((await add(['FRESH', 'bulk_000'])).status, 409)
  assert.equal(db.post_tasks.some(row => row.code === 'FRESH'), false)
  const [first, last] = [ok(await post('vfx head', 'GET', '/pipeline?search=BULK_')), ok(await post('vfx head', 'GET', '/pipeline?search=BULK_&offset=100'))]
  assert.deepEqual([first.total, first.tasks.length, last.tasks.length], [200, 100, 100])
  assert.equal(new Set([...first.tasks, ...last.tasks].map(row => row.code)).size, 200)
  for (const list of [[], [' '], 'VFX_1', ['x'.repeat(61)]]) assert.equal((await add(list)).status, 400)
  db.post_tasks = db.post_tasks.filter(row => !row.code.startsWith('BULK_'))
})

// For the few tests that change rows behind the app's back, which nothing in the real app does.
const rowsChanged = () => require('../src/modules/post/post.cache').postChanged(A)

test('a shot follows its scene through a revision and survives the script being replaced', async () => {
  const shot = await newTask({ sceneId: id('scene 12') })
  const scene = db.script_scenes[0]
  scene.scene_number = '12A'
  assert.deepEqual([ok(await task('vfx head', shot)).task.sceneNumber, ok(await task('vfx head', shot)).task.scene.slugline], ['12A', 'INT. SECRET LAIR - NIGHT'])
  // What the database does when the scene is deleted.
  db.script_scenes.shift()
  for (const row of db.post_tasks) if (row.scene_id === scene.id) row.scene_id = null
  await rowsChanged()
  const { task: after } = ok(await task('vfx head', shot))
  assert.deepEqual([after.code, after.sceneNumber, after.scene, after.sceneGone], [shot.code, '12', null, true])
  ok(await post('vfx head', 'PATCH', `/pipeline/${shot.id}`, { title: 'Still editable' }))
  assert.equal(ok(await task('vfx head', shot)).task.sceneNumber, '12', 'an unrelated edit keeps the number')
  db.script_scenes.unshift({ ...scene, scene_number: '12' })
  assert.equal((await post('vfx head', 'PATCH', `/pipeline/${shot.id}`, { sceneId: id('b scene') })).status, 400, 'not from another project')
  ok(await post('vfx head', 'PATCH', `/pipeline/${shot.id}`, { sceneId: scene.id }))
  assert.equal(ok(await task('vfx head', shot)).task.sceneGone, false)
})

test('edits: bad input, giving work to one side takes it from the other, and the log reads well', async () => {
  const shot = await newTask({ vendorId: VFX_A })
  const patch = body => post('vfx head', 'PATCH', `/pipeline/${shot.id}`, body)
  for (const body of [{ code: '' }, { dueDate: '2027-02-31' }, { unitId: 'x' }, { unitId: id('nope') }, { title: 'x'.repeat(201) }, { vendorId: VFX_A, assigneeId: id('vfx crew') }]) assert.equal((await patch(body)).status, 400, JSON.stringify(body))
  ok(await patch({ assigneeId: id('vfx crew') }))
  assert.deepEqual([db.post_tasks.find(row => row.id === shot.id).vendor_id, db.post_audit_logs.at(-1).details], [null, { assignedTo: { from: null, to: 'vfx crew' }, vendor: { from: 'VFX House A', to: null } }])
  assert.equal((await task('vendor A', shot)).status, 404)
  const entries = db.post_audit_logs.length
  ok(await patch({ assigneeId: id('vfx crew') }))
  assert.equal(db.post_audit_logs.length, entries)
  ok(await patch({ status: 'approved', version: 9, project_id: B, title: 'T' }))
  assert.deepEqual([db.post_tasks.find(row => row.id === shot.id).status, db.post_tasks.find(row => row.id === shot.id).project_id], ['not_started', A], 'only form fields are accepted')
})

test('an episode with work in the pipeline cannot be removed, until that work is omitted', async () => {
  db.post_units.push({ id: id('ep 9'), project_id: A, kind: 'episode', number: 9, title: '', deleted_at: null })
  const shot = await newTask({ unitId: id('ep 9') })
  assert.equal((await post('supervisor', 'DELETE', `/units/${id('ep 9')}`)).status, 409)
  ok(await post('supervisor', 'POST', `/pipeline/${shot.id}/status`, { status: 'omitted' }))
  ok(await post('supervisor', 'DELETE', `/units/${id('ep 9')}`))
})

test('nothing on one project can be reached through another', async () => {
  const [drive, roll, shot] = [await newDrive(), await newRoll(), await newTask()]
  const other = (method, url, body) => post('b supervisor', method, url, body, B)
  for (const [method, url, body] of [
    ['GET', `/media/drives/${drive.id}`], ['PATCH', `/media/drives/${drive.id}`, { label: 'Mine' }], ['POST', `/media/drives/${drive.id}/moves`, { after: 1, kind: 'missing', note: 'x' }],
    ['PATCH', `/media/rolls/${roll.id}`, { notes: 'x' }], ['DELETE', `/media/rolls/${roll.id}`], ['GET', `/media/rolls/${roll.id}/checks`], ['PATCH', `/media/storages/${await volume()}`, { usedTb: 1 }],
    ['GET', `/pipeline/${shot.id}`], ['PATCH', `/pipeline/${shot.id}`, { title: 'x' }], ['POST', `/pipeline/${shot.id}/status`, { status: 'approved' }], ['POST', `/pipeline/${shot.id}/versions`, { link: 'x' }], ['POST', `/pipeline/${shot.id}/notes`, { body: 'x' }],
  ]) assert.equal((await other(method, url, body)).status, 404, `${method} ${url}`)
  assert.equal((await other('POST', '/media/rolls', { roll: 'R', shootDate: '2027-01-01', driveId: drive.id })).status, 404)
  for (const link of [{ vendorId: VFX_A }, { unitId: id('ep 1') }, { sceneId: id('scene 12') }, { assigneeId: id('vfx crew') }]) assert.equal((await other('POST', '/pipeline', { kind: 'vfx_shot', codes: ['Y'], ...link })).status, 400)
  assert.deepEqual([ok(await other('GET', '/media')).drives, ok(await other('GET', '/pipeline')).tasks], [[], []])
  for (const as of ['driver', 'b supervisor']) for (const url of ['/media', '/media/rolls', '/pipeline', '/pipeline/options']) assert.equal((await post(as, 'GET', url)).status, 403)
})

// ─── Found while trying to break it ──────────────────────────────────────────

test('a decision counts only for the version the reviewer was looking at', async () => {
  const shot = await newTask({ vendorId: VFX_A })
  const version = () => post('vendor A', 'POST', `/pipeline/${shot.id}/versions`, { link: 'x' })
  const decide = body => post('vfx head', 'POST', `/pipeline/${shot.id}/status`, { status: 'approved', ...body })
  ok(await version(), 201)
  // The head opens version 1; the vendor sends version 2 before the head clicks Approve.
  ok(await version(), 201)
  assert.equal((await decide({ from: 'in_review', version: 1 })).status, 409)
  assert.equal(db.post_tasks.find(row => row.id === shot.id).status, 'in_review')
  assert.equal((await decide({ from: 'in_progress', version: 2 })).status, 409, 'nor on an old status')
  assert.equal((await decide({ from: undefined, version: undefined, blind: true })).status, 400, 'saying what was seen is not optional')
  ok(await decide({ from: 'in_review', version: 2 }))
})

test('an OTT executive\'s comment on a vendor\'s shot reaches the production, not the vendor', async () => {
  const shot = await newTask({ vendorId: VFX_A })
  ok(await post('ott exec', 'POST', `/pipeline/${shot.id}/notes`, { body: 'Is this shop any good?' }), 201)
  const vendorSees = await task('vendor A', shot)
  assert.ok(!vendorSees.raw.includes('any good') && !vendorSees.raw.includes('ott exec'))
  assert.deepEqual(ok(await task('vfx head', shot)).events.map(event => [event.body, event.internal]), [['Is this shop any good?', true]])
  assert.deepEqual(ok(await task('ott exec', shot)).events.map(event => [event.body, event.internal]), [['Is this shop any good?', false]], 'and is not told a vendor is involved')
})

test('a shot whose vendor has left the ledger does not look unassigned', async () => {
  const shot = await newTask({ vendorId: SOUND })
  const vendor = db.project_vendors.find(row => row.id === SOUND)
  vendor.deleted_at = '2027-01-01T00:00:00Z'
  assert.equal(ok(await task('supervisor', shot)).task.vendorName, 'Former vendor')
  vendor.deleted_at = null
})

test('sizes: too small to store, or missing, is refused rather than saved as zero', async () => {
  const add = body => post('data head', 'POST', '/media/storages', { name: `S${++count}`, capacityTb: 10, usedTb: 1, ...body })
  for (const body of [{ capacityTb: 0.001 }, { capacityTb: null }, { usedTb: null }, { usedTb: '' }, { usedTb: true }, { capacityTb: '10' }]) assert.equal((await add(body)).status, 400, JSON.stringify(body))
  assert.equal((await post('data head', 'PATCH', `/media/storages/${await volume()}`, { usedTb: null })).status, 400)
  assert.equal((await post('dit', 'POST', '/media/drives', { label: 'TINY', capacityTb: 0.004 })).status, 400)
  const kept = ok(await add({ capacityTb: 10.126, usedTb: 10.126 }), 201)
  assert.equal(db.post_storages.find(row => row.id === kept.id).capacity_tb, 10.13, 'stored to two decimals, as the log says')
  const roll = await newRoll({ sizeGb: 512.256 })
  const logged = db.post_audit_logs.length
  ok(await post('dit', 'PATCH', `/media/rolls/${roll.id}`, { sizeGb: 512.256 }))
  assert.equal(db.post_audit_logs.length, logged, 'the same size again is not a change')
})

test('SAN: renaming a volume is not a new reading, and removing it twice is refused', async () => {
  const san2 = ok(await post('data head', 'POST', '/media/storages', { name: 'SAN 2', capacityTb: 10, usedTb: 1 }), 201)
  const url = `/media/storages/${san2.id}`
  ok(await post('dit', 'PATCH', url, { usedTb: 5 }))
  const row = db.post_storages.find(item => item.id === san2.id)
  const readAt = row.read_at
  ok(await post('data head', 'PATCH', url, { name: 'SAN Two' }))
  assert.deepEqual([row.read_by_name, row.read_at, row.used_tb], ['dit', readAt, 5])
  assert.deepEqual(db.post_audit_logs.at(-1).details, { name: { from: 'SAN 2', to: 'SAN Two' } })
  const logged = db.post_audit_logs.length
  ok(await post('data head', 'PATCH', url, {}))
  assert.equal(db.post_audit_logs.length, logged)
  const removed = await Promise.all([1, 2, 3].map(() => post('data head', 'DELETE', url)))
  assert.deepEqual(removed.map(item => item.status).sort(), [200, 404, 404])
  assert.equal(db.post_audit_logs.filter(item => item.entity_id === san2.id && item.action === 'removed SAN volume').length, 1)
})

test('drives: changing the label leaves the serial number and capacity alone', async () => {
  const drive = ok(await post('dit', 'POST', '/media/drives', { label: 'KEEP-1', serial: 'SN-77', capacityTb: 4 }), 201)
  assert.equal((await post('dit', 'PATCH', `/media/drives/${drive.id}`, { label: 'KEEP-2' })).status, 403)
  ok(await post('data head', 'PATCH', `/media/drives/${drive.id}`, { label: 'KEEP-2' }))
  const row = db.post_drives.find(item => item.id === drive.id)
  assert.deepEqual([row.label, row.serial, row.capacity_tb], ['KEEP-2', 'SN-77', 4])
  ok(await post('data head', 'PATCH', `/media/drives/${drive.id}`, { capacityTb: null }))
  assert.equal(row.capacity_tb ?? db.post_drives.find(item => item.id === drive.id).capacity_tb, null)
})

test('the board can be narrowed to one episode, and vendors are offered only episodes they work on', async () => {
  db.post_units.push({ id: id('ep 20'), project_id: A, kind: 'episode', number: 20, title: '', deleted_at: null }, { id: id('ep 21'), project_id: A, kind: 'episode', number: 21, title: 'Secret finale', deleted_at: null })
  const mine = await newTask({ vendorId: VFX_A, unitId: id('ep 20') })
  await newTask({ vendorId: VFX_B, unitId: id('ep 21') })
  const head = ok(await post('vfx head', 'GET', `/pipeline?unitId=${id('ep 20')}`))
  assert.deepEqual(head.tasks.map(row => row.id), [mine.id])
  assert.ok(head.units.some(unit => unit.label.includes('Secret finale')))
  const vendor = await post('vendor A', 'GET', '/pipeline')
  assert.ok(vendor.body.units.some(unit => unit.id === id('ep 20')) && !vendor.raw.includes('Secret finale'))
})

test('every role: what it can do on a vendor\'s shot', async () => {
  const expected = {
    // status, version, note, edit
    supervisor: [200, 201, 201, 200], 'vfx head': [200, 201, 201, 200], 'vfx crew': [200, 201, 201, 403], 'vendor A': [200, 201, 201, 403],
    'vendor B': [404, 404, 404, 403], 'sound vendor': [404, 404, 404, 403], 'sound head': [403, 403, 403, 403], mixer: [403, 403, 403, 403], dit: [403, 403, 403, 403], runner: [403, 403, 403, 403],
    qc: [403, 403, 403, 403], accountant: [403, 403, 403, 403], director: [403, 403, 201, 403], owner: [403, 403, 201, 403], 'ott exec': [403, 403, 201, 403], driver: [403, 403, 403, 403],
  }
  for (const [as, codes] of Object.entries(expected)) {
    const shot = await newTask({ vendorId: VFX_A })
    const got = [
      await post(as, 'POST', `/pipeline/${shot.id}/status`, { status: 'in_progress' }), await post(as, 'POST', `/pipeline/${shot.id}/versions`, { link: 'x' }),
      await post(as, 'POST', `/pipeline/${shot.id}/notes`, { body: 'x' }), await post(as, 'PATCH', `/pipeline/${shot.id}`, { title: 'x' }),
    ]
    assert.deepEqual(got.map(row => row.status), codes, as)
  }
})

test('someone removed from Post, or whose vendor access ended, is out at once', async () => {
  const [shot, drive] = [await newTask({ vendorId: VFX_B }), await newDrive()]
  ok(await move('dit', drive, 1, { kind: 'handover', to: { type: 'vendor', id: VFX_B } }), 201)
  ok(await post('supervisor', 'DELETE', `/vendors/${VFX_B}`))
  for (const url of ['/pipeline', `/pipeline/${shot.id}`, '/media']) assert.equal((await post('vendor B', 'GET', url)).status, 403, url)
  // The production still sees who has the work and the drive, and can take both back.
  assert.equal(ok(await task('supervisor', shot)).task.vendorName, 'VFX House B')
  assert.equal((await driveState('dit', drive)).custody.holder, 'VFX House B')
  assert.equal((await post('supervisor', 'POST', '/pipeline', { kind: 'vfx_shot', codes: ['LATE'], vendorId: VFX_B })).status, 400)
  ok(await post('supervisor', 'PATCH', `/pipeline/${shot.id}`, { title: 'An unrelated edit still works' }))
  ok(await post('supervisor', 'PATCH', `/pipeline/${shot.id}`, { vendorId: null }))
  ok(await move('dit', drive, 2, { kind: 'handover', to: { type: 'member', id: id('dit') } }), 201)
})

test('odd addresses and bodies get a clear refusal, never a server error', async () => {
  const [drive, roll, shot] = [await newDrive(), await newRoll(), await newTask()]
  const calls = [
    ['GET', '/pipeline?stage=vfx&stage=di'], ['GET', '/pipeline?stage=constructor'], ['GET', '/pipeline?offset=-1'], ['GET', '/pipeline?offset=1e99'], ['GET', '/pipeline?unitId=x'], ['GET', '/pipeline/nope'],
    ['GET', '/media/rolls?state=weird'], ['GET', '/media/rolls?offset=abc'], ['GET', '/media/drives/nope'], ['GET', '/media/rolls/nope/checks'], ['PATCH', '/media/storages/nope', { usedTb: 1 }],
    ['POST', '/pipeline', { kind: 'constructor', codes: ['A'] }], ['POST', '/pipeline', { kind: '__proto__', codes: ['A'] }], ['POST', '/pipeline', []], ['POST', '/pipeline', { kind: 'vfx_shot', codes: [null] }],
    ['PATCH', `/pipeline/${shot.id}`, { dueDate: 'tomorrow' }], ['PATCH', `/pipeline/${shot.id}`, { title: null }], ['POST', `/pipeline/${shot.id}/status`, { status: 'toString' }], ['POST', `/pipeline/${shot.id}/versions`, { link: '   ' }],
    ['POST', `/media/drives/${drive.id}/moves`, { kind: 'handover', after: '1', to: { type: 'other', name: 'Vault' } }], ['POST', `/media/drives/${drive.id}/moves`, { kind: 'stolen', after: 1 }], ['POST', `/media/drives/${drive.id}/moves`, { kind: 'missing', after: 1, note: 'x'.repeat(5000) }],
    ['PATCH', `/media/rolls/${roll.id}`, { shootDate: null }], ['PATCH', `/media/rolls/${roll.id}`, { roll: '' }], ['PATCH', `/media/rolls/${roll.id}`, { clipCount: 1e12 }],
  ]
  for (const [method, url, body] of calls) {
    const { status, raw } = await post('supervisor', method, url, body)
    assert.equal(status, 400, `${method} ${url} ${JSON.stringify(body)?.slice(0, 80)} gave ${status} ${raw.slice(0, 120)}`)
  }
})
