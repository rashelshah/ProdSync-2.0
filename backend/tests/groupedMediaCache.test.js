const assert = require('node:assert/strict')
const path = require('node:path')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const PROJECT_ID = '11111111-1111-4111-8111-111111111111'
const LOC_ID = '44444444-4444-4444-8444-444444444444'
const user = id => ({ id, email: `${id}@test.dev`, full_name: id })
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)])

const db = {
  users: ['owner'].map(user),
  projects: [{ id: PROJECT_ID, owner_id: 'owner', name: 'Film A', is_archived: false, project_phase: 'production' }],
  project_members: [],
  locations: [{ id: LOC_ID, project_id: PROJECT_ID, name: 'Beach Lot', deleted_at: null }],
  continuity_logs: [],
  location_media: [],
}

let server
let base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  const SRC = path.join(__dirname, '..', 'src')
  const stub = (file, exports) => {
    const id = path.join(SRC, file)
    require.cache[id] = { id, filename: id, loaded: true, exports }
  }
  stub('services/transportOcr.service.ts', { validateOdometerImage: async () => ({ success: true, text: '', previewText: '' }) })
  stub('modules/art/services/ocrService.ts', { runReceiptOcr: async () => ({ success: true, text: '', previewText: '', extractedAmount: 0, extractedQuantity: null }), extractAmount: () => 0, extractQuantity: () => null })
  const app = loadApp(db)
  await new Promise(resolve => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

const storedKeys = () => Object.keys(db.__storage.files)

const sendMultipart = async (method, url, fields, files) => {
  const body = new FormData()
  for (const [k, v] of Object.entries(fields)) body.append(k, v)
  for (const [fieldName, fileName] of files) {
    body.append(fieldName, new Blob([PNG], { type: 'image/png' }), fileName)
  }
  const response = await fetch(base + url, {
    method,
    headers: { Authorization: 'Bearer owner' },
    body,
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

const sendJson = async (method, url) => {
  const response = await fetch(base + url, {
    method,
    headers: { Authorization: 'Bearer owner' },
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

test('Wardrobe multi-upload creates 1 grouped continuity record, caches signed URLs, and deletes all 4 objects cleanly', async () => {
  const res = await sendMultipart(
    'POST',
    `/api/wardrobe/continuity?projectId=${PROJECT_ID}`,
    { projectId: PROJECT_ID, sceneNumber: '24B', characterName: 'Vikram', notes: '4-angle continuity set' },
    [
      ['image', 'front.png'],
      ['image', 'left.png'],
      ['image', 'right.png'],
      ['image', 'back.png'],
    ],
  )
  assert.equal(res.status, 201, JSON.stringify(res.body))
  assert.equal(db.continuity_logs.length, 1, 'Uploading 4 images must create ONE single continuity row')
  assert.equal(res.body.logs.length, 1)
  assert.equal(res.body.log.images.length, 4)
  assert.equal(storedKeys().filter(k => k.startsWith('wardrobe-continuity/')).length, 4)

  // Repeat GET visits return exact same cached signed URL strings (0 flash on revisit)
  const visit1 = await sendJson('GET', `/api/wardrobe/continuity?projectId=${PROJECT_ID}`)
  const visit2 = await sendJson('GET', `/api/wardrobe/continuity?projectId=${PROJECT_ID}`)
  assert.equal(visit1.body.logs.length, 1)
  assert.equal(visit1.body.logs[0].images.length, 4)
  assert.deepEqual(
    visit1.body.logs[0].images.map(i => i.url),
    visit2.body.logs[0].images.map(i => i.url),
  )

  // Delete grouped record must delete all 4 files from private storage
  const del = await sendJson('DELETE', `/api/wardrobe/continuity/${res.body.log.id}?projectId=${PROJECT_ID}`)
  assert.equal(del.status, 200)
  assert.equal(db.continuity_logs.length, 0)
  assert.equal(storedKeys().filter(k => k.startsWith('wardrobe-continuity/')).length, 0)
})

test('Locations scouting multi-upload creates 1 grouped spot record, normalizes images, and removes all files on delete', async () => {
  const res = await sendMultipart(
    'POST',
    `/api/locations/${LOC_ID}/media?projectId=${PROJECT_ID}`,
    { projectId: PROJECT_ID, notes: 'Wide + reverse + entry' },
    [
      ['files', 'angle1.png'],
      ['files', 'angle2.png'],
      ['files', 'angle3.png'],
    ],
  )
  assert.equal(res.status, 201, JSON.stringify(res.body))
  assert.equal(db.location_media.length, 1, 'Uploading 3 scouting photos must create ONE grouped spot entry')
  assert.equal(res.body.media.images.length, 3)
  assert.equal(storedKeys().filter(k => k.includes(`/${PROJECT_ID}/locations/media/`)).length, 3)

  const listed = await sendJson('GET', `/api/locations/${LOC_ID}/media?projectId=${PROJECT_ID}`)
  assert.equal(listed.body.data.length, 1)
  assert.equal(listed.body.data[0].images.length, 3)

  const del = await sendJson('DELETE', `/api/locations/${LOC_ID}/media/${res.body.media.id}?projectId=${PROJECT_ID}`)
  assert.equal(del.status, 200)
  assert.equal(db.location_media.length, 0)
  assert.equal(storedKeys().filter(k => k.includes(`/${PROJECT_ID}/locations/media/`)).length, 0)
})
