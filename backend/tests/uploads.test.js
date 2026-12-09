// Uploads: who may send a file is decided before the file is read. `npm test` in backend/.
const assert = require('node:assert/strict')
const { after, before, test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const user = id => ({ id, email: `${id}@test.dev`, full_name: id })
const db = {
  users: ['owner', 'stranger', 'crew', 'tc', 'artist', 'costume', 'actorco'].map(user),
  projects: [A, B].map(id => ({ id, owner_id: 'owner', name: id[0], is_archived: false, project_phase: 'production' })),
  project_members: [['crew', 'crew_member'], ['tc', 'transport_captain'], ['artist', 'art_director'], ['costume', 'costume_supervisor'], ['actorco', 'actor_coordinator']]
    .map(([user_id, role]) => ({ id: `m-${user_id}`, project_id: A, user_id, role, status: 'active' })),
}

// Every route that takes a file: where it is, the module it needs, a role that has it, and its file field.
const ROUTES = [
  { url: '/api/fuel', module: 'transport', as: 'tc', field: 'receiptImage' },
  { url: '/api/fuel/ocr-odometer', module: 'transport', as: 'tc', field: 'odometerImage' },
  { url: '/api/locations/loc1/media', module: 'locations', as: 'tc', field: 'file' },
  { url: '/api/locations/loc1/documents', module: 'locations', as: 'tc', field: 'file' },
  { url: '/api/food-beverages/invoices', module: 'food-beverages', as: 'tc', field: 'file' },
  { url: '/api/art/expenses', module: 'expenses', as: 'artist', field: 'receipt' },
  { url: '/api/wardrobe/continuity', module: 'wardrobe', as: 'costume', field: 'image' },
  { url: '/api/actors/look', module: 'actors', as: 'actorco', field: 'image' },
]

let server
let base
before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}
  const app = loadApp(db)
  await new Promise(resolve => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}`
})
after(() => server.close())

/** Sends a form with one file. `field` is deliberately wrong unless the route's own field is given. */
async function upload(as, url, { field = 'nothing_expected', bytes = 1024, type = 'application/x-msdownload', bodyProject } = {}) {
  const form = new FormData()
  if (bodyProject) form.append('projectId', bodyProject)
  form.append(field, new Blob([new Uint8Array(bytes)], { type }), 'x.bin')
  const response = await fetch(base + url, { method: 'POST', headers: { Authorization: `Bearer ${as}` }, body: form })
  return { status: response.status, body: await response.json().catch(() => null) }
}

for (const route of ROUTES) {
  test(`${route.url}: a stranger is refused before the file is read`, async () => {
    // A file multer would reject with 400 if it ever saw it; 403 proves it was never read.
    assert.equal((await upload('stranger', `${route.url}?projectId=${A}`, { field: route.field })).status, 403)
  })

  test(`${route.url}: a member without the ${route.module} module is refused before the file is read`, async () => {
    assert.equal((await upload('crew', `${route.url}?projectId=${A}`, { field: route.field })).status, 403)
  })

  test(`${route.url}: the project id must be in the URL`, async () => {
    assert.equal((await upload(route.as, route.url, { field: route.field, bodyProject: A })).status, 400)
  })

  test(`${route.url}: the project id in the form must match the one checked`, async () => {
    const { status, body } = await upload(route.as, `${route.url}?projectId=${A}`, { field: route.field, bodyProject: B, type: 'image/png' })
    assert.equal(status, 400)
    assert.match(body.error, /Conflicting project ids/)
  })

  test(`${route.url}: an allowed member still reaches the upload handling`, async () => {
    // A wrong field name is the caller's mistake: 400, not a server error.
    assert.equal((await upload(route.as, `${route.url}?projectId=${A}`, { bodyProject: A })).status, 400)
  })
}

test('an oversized file from an allowed member is refused with 413, not a crash', async () => {
  const { status } = await upload('tc', `/api/fuel/ocr-odometer?projectId=${A}`, { field: 'odometerImage', bytes: 9 * 1024 * 1024, type: 'image/png', bodyProject: A })
  assert.equal(status, 413)
})
