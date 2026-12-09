// Uploaded files: kept in private storage, shared only by short-lived links. `npm test` in backend/.
const assert = require('node:assert/strict')
const path = require('node:path')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const A = '11111111-1111-4111-8111-111111111111'
const LOC = '44444444-4444-4444-8444-444444444444'
const VEH = '55555555-5555-4555-8555-555555555555'
const user = id => ({ id, email: `${id}@test.dev`, full_name: id })
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)])

const db = {
  users: ['owner', 'tc', 'crew'].map(user),
  actor_looks: [], receipts: [],
  projects: [{ id: A, owner_id: 'owner', name: 'A', is_archived: false, project_phase: 'production' }],
  project_members: [['tc', 'transport_captain'], ['crew', 'crew_member']].map(([user_id, role]) => ({ id: `m-${user_id}`, project_id: A, user_id, role, status: 'active' })),
  locations: [{ id: LOC, project_id: A, name: 'Set', deleted_at: null }],
  vehicles: [{ id: VEH, project_id: A, name: 'Van', vehicle_type: 'van', assigned_driver_user_id: null }],
}

let server
let base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  // The photo-reading step downloads language data; it is not what is being tested here.
  const SRC = path.join(__dirname, '..', 'src')
  const stub = (file, exports) => { const id = path.join(SRC, file); require.cache[id] = { id, filename: id, loaded: true, exports } }
  stub('services/transportOcr.service.ts', { validateOdometerImage: async () => ({ success: true, text: '', previewText: '' }) })
  stub('modules/art/services/ocrService.ts', { runReceiptOcr: async () => ({ success: true, text: '', previewText: '', extractedAmount: 0, extractedQuantity: null }), extractAmount: () => 0, extractQuantity: () => null })
  const app = loadApp(db)
  await new Promise(resolve => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const form = (fields, files) => {
  const body = new FormData()
  for (const [key, value] of Object.entries(fields)) body.append(key, value)
  for (const [key, name] of Object.entries(files)) body.append(key, new Blob([PNG], { type: 'image/png' }), name)
  return body
}
const send = async (as, method, url, body) => {
  const response = await fetch(base + url, { method, headers: { Authorization: `Bearer ${as}` }, body })
  return { status: response.status, body: await response.json().catch(() => null) }
}
const stored = () => Object.keys(db.__storage.files)

test('fuel photos are saved to a private bucket under the project, not to disk', async () => {
  const { status, body } = await send('tc', 'POST', `/api/fuel?projectId=${A}`, form({ projectId: A, vehicleId: VEH, liters: '20' }, { receiptImage: 'receipt.png', odometerImage: 'odo.png' }))
  assert.equal(status, 201, JSON.stringify(body))
  assert.deepEqual(Object.values(db.__storage.buckets).map(bucket => bucket.public), [false])
  const files = stored()
  assert.equal(files.length, 2)
  for (const file of files) assert.match(file, new RegExp(`^prodsync-private-files/${A}/transport/fuel/[0-9a-f-]{36}\\.png$`))
  assert.equal(db.fuel_logs[0].receipt_file_path.startsWith(`${A}/transport/fuel/`), true)
})

test('fuel records come back with short-lived signed links, and the public /uploads route is gone', async () => {
  const { body } = await send('tc', 'GET', `/api/fuel?projectId=${A}`)
  const log = body.data[0]
  assert.match(log.receiptUrl, /^https:\/\/files\.test\/prodsync-private-files\/.+\?token=/)
  assert.match(log.odometerUrl, /\?token=/)
  const path = db.fuel_logs[0].receipt_file_path
  assert.equal((await fetch(`${base}/uploads/${path}`)).status, 404)
  assert.equal((await fetch(`${base}/uploads/transport/anything.png`)).status, 404)
})

test('an old record whose file only existed on the server disk gets no link instead of a broken one', async () => {
  db.fuel_logs.push({ ...db.fuel_logs[0], id: 'old', receipt_file_path: 'transport/old-1700000000.jpg', odometer_image_path: null })
  const { body } = await send('tc', 'GET', `/api/fuel?projectId=${A}`)
  const old = body.data.find(log => log.id === 'old')
  assert.equal(old.receiptUrl, null)
})

test('a location photo goes to the same private bucket and is listed with a signed link', async () => {
  const sent = await send('tc', 'POST', `/api/locations/${LOC}/media?projectId=${A}`, form({ projectId: A }, { file: 'recce.png' }))
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  assert.ok(stored().some(file => file.includes(`/${A}/locations/media/`)))
  const { body } = await send('tc', 'GET', `/api/locations/${LOC}/media?projectId=${A}`)
  assert.match(body.data[0].url, /^https:\/\/files\.test\/prodsync-private-files\/.+\?token=/)
})

test('deleting a location photo removes the file from storage', async () => {
  const before = stored().length
  const media = db.location_media[0]
  const { status } = await send('owner', 'DELETE', `/api/locations/${LOC}/media/${media.id}?projectId=${A}`)
  assert.equal(status < 300, true)
  assert.equal(stored().length, before - 1)
})

test('a food invoice file goes to private storage and comes back as a signed link', async () => {
  const sent = await send('owner', 'POST', `/api/food-beverages/invoices?projectId=${A}`, form({ projectId: A, invoiceNumber: 'INV-1', invoiceDate: '2026-01-02', amount: '100' }, { file: 'invoice.png' }))
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  assert.match(sent.body.invoice.fileUrl, /^https:\/\/files\.test\/prodsync-private-files\/.+\?token=/)
  assert.ok(stored().some(file => file.includes(`/${A}/food-beverages/invoices/`)))
  const { body } = await send('owner', 'GET', `/api/food-beverages/invoices?projectId=${A}`)
  assert.match(body.invoices?.[0]?.fileUrl ?? body.data?.[0]?.fileUrl, /\?token=/)
})

// ---- art receipts, wardrobe continuity photos and actor look photos: formerly public buckets ----
const privateTokenUrl = /^https:\/\/files\.test\/.+\?token=/

test('art receipts are stored privately, shown by signed link, and no link is saved in the database', async () => {
  const sent = await send('owner', 'POST', `/api/art/expenses?projectId=${A}`, form({ projectId: A, description: 'Paint', category: 'materials', quantity: '2', manualAmount: '50' }, { receipt: 'bill.png' }))
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  assert.match(sent.body.expense?.receiptUrl ?? sent.body.receiptUrl, privateTokenUrl)
  assert.equal(db.__storage.buckets['art-receipts'].public, false)
  assert.ok(stored().some(file => file.startsWith(`art-receipts/${A}/`)))
  assert.ok(db.receipts.every(row => !JSON.stringify(row).includes('http')), 'no link may be saved')

  const listed = await send('owner', 'GET', `/api/art/expenses?projectId=${A}`)
  const rows = listed.body.expenses ?? listed.body.data
  assert.match(rows[0].receiptUrl, privateTokenUrl)
})

test('wardrobe continuity photos are stored privately and shown by signed link', async () => {
  const sent = await send('owner', 'POST', `/api/wardrobe/continuity?projectId=${A}`, form({ projectId: A, sceneNumber: '12', characterName: 'Asha' }, { image: 'look.png' }))
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  assert.equal(db.__storage.buckets['wardrobe-continuity'].public, false)
  const listed = await send('owner', 'GET', `/api/wardrobe/continuity?projectId=${A}`)
  const rows = listed.body.logs ?? listed.body.data ?? listed.body.continuity
  assert.match(rows[0].imageUrl, privateTokenUrl)
})

test('actor look photos are stored privately; the database keeps the path, never a link', async () => {
  const sent = await send('owner', 'POST', `/api/actors/look?projectId=${A}`, form({ projectId: A, actorName: 'Ravi' }, { image: 'test.png' }))
  assert.equal(sent.status, 201, JSON.stringify(sent.body))
  assert.equal(db.__storage.buckets['actor-looks'].public, false)
  assert.equal(db.actor_looks[0].image_url.startsWith(`${A}/`), true)
  const listed = await send('owner', 'GET', `/api/actors/look?projectId=${A}`)
  const rows = listed.body.looks ?? listed.body.data
  assert.match(rows[0].imageUrl, privateTokenUrl)
})

test('a look saved by an older version (a public link in the database) is still shown, by a signed link', async () => {
  const path = `${A}/old-photo.png`
  db.__storage.files[`actor-looks/${path}`] = { bytes: 10 }
  db.actor_looks.push({ id: 'legacy', project_id: A, actor_name: 'Old', image_url: `https://x.supabase.co/storage/v1/object/public/actor-looks/${path}`, metadata: {}, created_at: new Date().toISOString() })
  const listed = await send('owner', 'GET', `/api/actors/look?projectId=${A}`)
  const rows = listed.body.looks ?? listed.body.data
  const legacy = rows.find(row => row.id === 'legacy')
  assert.match(legacy.imageUrl, privateTokenUrl)
  assert.equal(legacy.imageUrl.includes('/object/public/'), false)
})

test('a bucket an older version left public is switched to private on first use and at start-up', async () => {
  const files = require(path.join(__dirname, '../src/utils/fileStorage.ts'))
  db.__storage.buckets['legacy-public'] = { public: true }
  await files.ensurePrivateBucket('legacy-public', {})
  assert.equal(db.__storage.buckets['legacy-public'].public, false)

  for (const name of ['art-receipts', 'wardrobe-continuity', 'actor-looks']) db.__storage.buckets[name] = { public: true }
  await files.lockExistingBuckets(['art-receipts', 'wardrobe-continuity', 'actor-looks', 'missing-bucket'])
  assert.deepEqual(['art-receipts', 'wardrobe-continuity', 'actor-looks'].map(name => db.__storage.buckets[name].public), [false, false, false])
})
