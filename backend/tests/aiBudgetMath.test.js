// The arithmetic behind AI budget proposals. `npm test` in backend/.
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })
const {
  addLinesToExpensePlanning, computePlanningBudgetTotal, parseExtractedResources, reconcileProposals, scaleBreakdown, totalQuantity,
} = require('../src/modules/screenplay/aiBudgetMath.ts')

const rate = (itemKey, label, department, unitPrice, unitLabel = 'per day', currency = 'INR') => ({ itemKey, label, department, unitPrice, unitLabel, currency })
const rateCard = [
  rate('junior_artist_day', 'Junior Artist / Background Extra', 'Cast & Extras', 1800),
  rate('studio_floor_rental', 'Studio / Venue Location Rental', 'Locations', 45000),
  rate('practical_fx_rig', 'Practical SFX Rig', 'Props & Art', 22000, 'per scene'),
]
const scenes = [
  { id: 's1', locationName: 'PALACE', pageEighths: 4 },
  { id: 's2', locationName: 'Palace ', pageEighths: 3 },
  { id: 's3', locationName: 'STREET', pageEighths: 8 },
]
const found = (sceneId, itemKey, quantity, extra = {}) => ({
  sceneId, rateCardItemKey: itemKey, quantity, department: 'Cast & Extras', itemName: 'anything', unitLabel: 'x', fallbackUnitPrice: 999, aiReasoning: `${sceneId} needs ${quantity}.`, ...extra,
})
const row = (over = {}) => ({
  id: 'p1', status: 'pending_review', department: 'Cast & Extras', itemName: 'Junior Artist / Background Extra', itemKey: 'junior_artist_day',
  quantity: 70, unitLabel: 'per day', unitPrice: 1800, sceneIds: ['s1', 's3'], breakdown: { s1: { q: 50, why: 'Crowd.' }, s3: { q: 20, why: 'Guards.' } },
  aiReasoning: 'Crowd. Guards.', isPersonOwned: false, ...over,
})
const reconcile = (proposals, extracted, analyzedSceneIds, over = {}) => reconcileProposals({ proposals, extracted, analyzedSceneIds, scenes, rateCard, currency: 'INR', ...over })

test('live budget counts crew, cast and expenses the way the Budget page saves them', () => {
  assert.equal(computePlanningBudgetTotal([
    { section_type: 'crew_planning', payload: { departments: [{ roles: [{ estimatedCount: 2, shootDays: 10, dailyWage: 3000 }] }] } },
    { section_type: 'cast_planning', payload: { categories: [{ estimatedCount: 1, estimatedDays: 5, estimatedRate: 100000 }] } },
    { section_type: 'expense_planning', payload: { departments: [{ items: [{ qty: 2, rate: 45000, numberOfDays: 3, bufferPercent: 10 }, { qty: 1, rate: 500 }] }] } },
  ]), 60000 + 500000 + 297000 + 500)
})

test('live budget copes with older sheets, blanks and nonsense', () => {
  assert.equal(computePlanningBudgetTotal([
    { section_type: 'crew_planning', payload: { departments: [{ estimatedCrew: 3, estimatedDays: 2, estimatedDailyWage: 1000 }] } },
    { section_type: 'expense_planning', payload: { categories: [{ category: 'Transport', qty: 2, rate: 700 }] } },
    { section_type: 'cast_planning', payload: null },
  ]), 6000 + 1400)
  assert.equal(computePlanningBudgetTotal([{ section_type: 'expense_planning', payload: { departments: [{ items: [{ qty: 'abc', rate: null }, null] }] } }]), 0)
  assert.equal(computePlanningBudgetTotal([]), 0)
})

test('quantities add up per scene and use the rate card price', () => {
  const { inserts } = reconcile([], [found('s1', 'junior_artist_day', 50), found('s3', 'junior_artist_day', 20)], ['s1', 's3'])
  assert.equal(inserts.length, 1)
  assert.equal(inserts[0].quantity, 70)
  assert.equal(inserts[0].unitPrice, 1800)
  assert.equal(inserts[0].itemName, 'Junior Artist / Background Extra')
  assert.equal(inserts[0].aiReasoning, 's1 needs 50. s3 needs 20.')
  assert.deepEqual(inserts[0].sceneIds, ['s1', 's3'])
})

test('short scenes at one place share a rental day, long ones do not', () => {
  const one = q => ({ q, why: '' })
  const map = new Map([...scenes, { id: 'long', locationName: 'palace', pageEighths: 16 }, { id: 'nowhere', locationName: null, pageEighths: 2 }, { id: 'nowhere2', locationName: null, pageEighths: 2 }].map(s => [s.id, s]))
  assert.equal(totalQuantity('Locations', 'per day', { s1: one(1), s2: one(1) }, map), 1)
  assert.equal(totalQuantity('Locations', 'per day', { s1: one(1), s2: one(1), s3: one(1) }, map), 2)
  assert.equal(totalQuantity('Locations', 'per day', { s1: one(1), long: one(2) }, map), 3)
  assert.equal(totalQuantity('Locations', 'per day', { nowhere: one(1), nowhere2: one(1) }, map), 2, 'unknown places are never merged')
  assert.equal(totalQuantity('Locations', 'per permit', { s1: one(1), s2: one(1) }, map), 2)
  assert.equal(totalQuantity('Cast & Extras', 'per day', { s1: one(30), s2: one(30) }, map), 60)
  const many = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`m${i}`, one(1)]))
  const manyScenes = new Map(Object.keys(many).map(id => [id, { id, locationName: 'House', pageEighths: 8 }]))
  assert.equal(totalQuantity('Locations', 'per day', many, manyScenes), 3, 'ten pages at about four pages a day')
})

test('reading a changed scene replaces only its own share, up or down', () => {
  const less = reconcile([row()], [found('s1', 'junior_artist_day', 10)], ['s1'])
  assert.equal(less.updates[0].values.quantity, 30)
  const more = reconcile([row()], [found('s1', 'junior_artist_day', 90)], ['s1'])
  assert.equal(more.updates[0].values.quantity, 110)
  const gone = reconcile([row()], [], ['s1'])
  assert.equal(gone.updates[0].values.quantity, 20)
  assert.deepEqual(gone.updates[0].values.sceneIds, ['s3'])
  assert.equal(gone.updates[0].values.aiReasoning, 'Guards.')
  assert.deepEqual(reconcile([row()], [], ['s1', 's3']).deletes, ['p1'])
})

test('reading the same scenes twice changes nothing', () => {
  const answer = [found('s1', 'junior_artist_day', 50), found('s3', 'junior_artist_day', 20)]
  const first = reconcile([], answer, ['s1', 's3']).inserts[0]
  const second = reconcile([row({ ...first })], answer, ['s1', 's3'])
  assert.equal(second.inserts.length, 0)
  assert.equal(second.updates[0].values.quantity, 70)
})

test('a proposal nobody touched is left alone', () => {
  assert.deepEqual(reconcile([row()], [], ['s2']), { inserts: [], updates: [], deletes: [] })
})

test('omitted scenes lose their share', () => {
  const { updates } = reconcile([row()], [], [], { scenes: scenes.filter(s => s.id !== 's3') })
  assert.equal(updates[0].values.quantity, 50)
  assert.deepEqual(reconcile([row()], [], [], { scenes: [] }).deletes, ['p1'])
})

test('a row edited or added by a person is never changed or doubled', () => {
  const edited = row({ isPersonOwned: true, quantity: 40 })
  assert.deepEqual(reconcile([edited], [found('s1', 'junior_artist_day', 90)], ['s1']), { inserts: [], updates: [], deletes: [] })
  const manual = row({ isPersonOwned: true, itemKey: null, breakdown: null, itemName: 'junior artist - background EXTRA', sceneIds: ['s2'] })
  assert.equal(reconcile([manual], [found('s2', 'junior_artist_day', 5)], ['s2']).inserts.length, 0)
  assert.equal(reconcile([manual], [found('s3', 'junior_artist_day', 5)], ['s3']).inserts[0].quantity, 5, 'other scenes are still proposed')
})

test('approved items are only proposed for the extra amount', () => {
  const approved = row({ status: 'approved' })
  assert.equal(reconcile([approved], [found('s1', 'junior_artist_day', 50)], ['s1']).inserts.length, 0)
  assert.equal(reconcile([approved], [found('s1', 'junior_artist_day', 30)], ['s1']).inserts.length, 0)
  assert.equal(reconcile([approved], [found('s1', 'junior_artist_day', 90)], ['s1']).inserts[0].quantity, 40)
  const extra = row({ id: 'p2', status: 'approved', quantity: 40, sceneIds: ['s1'], breakdown: { s1: { q: 40, why: '' } } })
  assert.equal(reconcile([approved, extra], [found('s1', 'junior_artist_day', 90)], ['s1']).inserts.length, 0)
})

test('rejected items do not come back unless the scene needs more', () => {
  const rejected = row({ status: 'rejected' })
  assert.equal(reconcile([rejected], [found('s1', 'junior_artist_day', 50)], ['s1']).inserts.length, 0)
  assert.equal(reconcile([rejected], [found('s1', 'junior_artist_day', 80)], ['s1']).inserts[0].quantity, 80)
})

test('a changed total is spread over the scenes in proportion', () => {
  assert.deepEqual(scaleBreakdown({ s1: { q: 50, why: '' }, s3: { q: 20, why: '' } }, 70, 35), { s1: { q: 25, why: '' }, s3: { q: 10, why: '' } })
})

test('names, keys, currencies and unknown scenes', () => {
  const byLabel = reconcile([], [found('s1', null, 3, { itemName: 'practical sfx rig' })], ['s1']).inserts[0]
  assert.equal(byLabel.unitPrice, 22000)
  assert.equal(byLabel.department, 'Props & Art', 'the rate card decides the department')
  const custom = reconcile([], [found('s1', 'made_up_key', 1, { itemName: 'Camel', department: 'Transport', fallbackUnitPrice: 7000 })], ['s1']).inserts[0]
  assert.deepEqual([custom.itemName, custom.unitPrice, custom.itemKey], ['Camel', 7000, null])
  assert.equal(reconcile([], [found('s1', 'junior_artist_day', 5)], ['s1'], { currency: 'EUR' }).inserts[0].unitPrice, 999, 'a rupee rate is not a euro price')
  assert.equal(reconcile([], [found('nope', 'junior_artist_day', 5)], ['s1']).inserts.length, 0)
  assert.equal(reconcile([], [found('s3', 'junior_artist_day', 5)], ['s1']).inserts.length, 0, 'a scene that was not sent')
})

test('a repeated line is one line, two different crowds are two', () => {
  const crowd = found('s1', 'junior_artist_day', 50)
  assert.equal(reconcile([], [crowd, { ...crowd }], ['s1']).inserts[0].quantity, 50)
  assert.equal(reconcile([], [crowd, found('s1', 'junior_artist_day', 20, { aiReasoning: 'Twenty dancers.' })], ['s1']).inserts[0].quantity, 70)
})

test('AI answers: fences, odd numbers and unusable replies', () => {
  const item = { sceneId: 's1', department: 'Cast & Extras', itemName: 'Crowd', quantity: '50', unitLabel: 'per day', fallbackUnitPrice: 10, aiReasoning: 'x', rateCardItemKey: 'none' }
  const read = (...items) => parseExtractedResources(JSON.stringify({ items }))
  assert.equal(parseExtractedResources('```json\n' + JSON.stringify({ items: [item] }) + '\n```')[0].quantity, 50)
  assert.equal(read(item)[0].rateCardItemKey, null)
  assert.deepEqual(read({ ...item, quantity: 0 }, { ...item, quantity: -4 }, { ...item, itemName: ' ' }, { ...item, sceneId: '' }, null, 'text'), [])
  assert.deepEqual(read({ ...item, quantity: 0.3 }, { ...item, quantity: 'many' }, { ...item, quantity: 1e12 }).map(i => i.quantity), [1, 1, 100000])
  assert.deepEqual(read({ ...item, fallbackUnitPrice: -5 }, { ...item, fallbackUnitPrice: 'cheap' }).map(i => i.fallbackUnitPrice), [0, 0])
  assert.deepEqual(read(), [], 'a scene can need nothing')
  for (const bad of ['', '  ', 'not json', '{"items": [', '{}', '[]', 'null']) assert.throws(() => parseExtractedResources(bad), undefined, bad)
})

const line = (over = {}) => ({ id: 'new', department: 'Locations', itemName: 'Permit', quantity: 2, unitLabel: 'per day', unitPrice: 18000, sceneIds: ['s1', 's3'], sceneLabel: 'SC 01, SC 03', notes: '', ...over })

test('approved lines go into the department the Budget page already has', () => {
  const payload = { departments: [{ id: 'dept-locations', name: 'Locations', items: [{ id: 'a', qty: 1, rate: 10, sortOrder: 7 }] }] }
  const result = addLinesToExpensePlanning(payload, [line()])
  assert.equal(result.length, 1)
  assert.deepEqual(result[0].items.map(i => i.id), ['a', 'new'])
  assert.ok(result[0].items[1].sortOrder > 7)
  assert.deepEqual(result[0].items[1].sceneIds, ['s1', 's3'])
  assert.equal(payload.departments[0].items.length, 1, 'the input is not changed')
  assert.equal(computePlanningBudgetTotal([{ section_type: 'expense_planning', payload: { departments: result } }]), 36010)
})

test('duplicate departments from earlier approvals are joined, no money lost', () => {
  const payload = { departments: [{ id: 'dept-locations', name: 'Locations', items: [{ id: 'a', qty: 1, rate: 10 }] }, { id: 'locations', name: 'Locations', items: [{ id: 'b', qty: 1, rate: 90000 }] }] }
  const result = addLinesToExpensePlanning(payload, [line()])
  assert.deepEqual(result.map(d => d.id), ['dept-locations'])
  assert.deepEqual(result[0].items.map(i => i.id), ['a', 'b', 'new'])
})

test('missing departments are created and older flat sheets keep their lines', () => {
  assert.equal(addLinesToExpensePlanning({}, [line()])[0].id, 'dept-locations')
  const old = addLinesToExpensePlanning({ categories: [{ category: 'Transport', qty: 2, rate: 700 }] }, [line()])
  assert.equal(computePlanningBudgetTotal([{ section_type: 'expense_planning', payload: { departments: old } }]), 1400 + 36000)
  assert.equal(addLinesToExpensePlanning({ departments: [{ id: 'dept-x9', name: 'locations', isCustom: true, items: [] }] }, [line()]).length, 1)
})
