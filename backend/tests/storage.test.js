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
