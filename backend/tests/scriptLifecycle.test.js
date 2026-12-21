// How a new draft is matched and merged with the current scenes. `npm test` in backend/.
process.env.REDIS_URL = ''
const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')

require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })
const { buildMergePlan, matchScenes } = require('../src/modules/screenplay/screenplayLifecycle.service.ts')

const key = (numberKey, slugKey, hash) => ({ numberKey, slugKey, hash })

test('inserting a scene does not shift every later match', () => {
  const existing = [key('1', 'HOUSE', 'a'), key('2', 'BEACH', 'b'), key('3', 'CAFE', 'c')]
  const incoming = [key('1', 'STATION', 'x'), key('2', 'HOUSE', 'a'), key('3', 'BEACH', 'b2'), key('4', 'CAFE', 'c')]
  assert.deepEqual([...matchScenes(incoming, existing)].sort(), [[1, 0], [2, 1], [3, 2]])
})

const row = (n, sort_order) => ({ scene_number: n, sort_order, slugline: `INT. ${n} - DAY` })
const staged = {
  scenes: { t0: row('1', 1), t1: row('2', 2), t2: row('3', 3), t3: row('4', 4) },
  newTempKeys: ['t0'],
  unchanged: [],
  conflicts: [
    { conflictKey: 'c2', tempKey: 't1', existingId: 'two', suggestedNumber: '2B' },
    { conflictKey: 'c3', tempKey: 't2', existingId: 'three', suggestedNumber: '3B' },
    { conflictKey: 'c4', tempKey: 't3', existingId: 'four', suggestedNumber: '4B' },
  ],
  missingSceneIds: ['five'],
}
const current = [['two', '2'], ['hand', '2X'], ['three', '3'], ['four', '4'], ['five', '5']].map(([id, sceneNumber]) => ({ id, sceneNumber, status: 'drafted' }))
const decide = number => ({
  conflicts: [
    { conflictKey: 'c2', action: 'merge' },
    { conflictKey: 'c3', action: 'discard_incoming' },
    { conflictKey: 'c4', action: 'add_separate', editedSceneNumber: number },
  ],
  newScenes: [],
  missingScenes: [],
})

test('every scene gets its own place, whatever was decided about it', () => {
  const plan = buildMergePlan(staged, decide('SC 4B'), current)
  const order = [...plan.unchanged, ...plan.merged, ...plan.reordered, ...plan.inserted]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(scene => scene.id ?? `new ${scene.scene_number}`)
  assert.deepEqual(order, ['new 1', 'two', 'hand', 'three', 'four', 'new 4B', 'five'])
  assert.deepEqual(plan.omitted, ['five'])
  assert.deepEqual(plan.merged.map(scene => scene.id), ['two'])
})

test('an added scene cannot reuse a number that stays active', () => {
  for (const number of ['4', 'sc 04', '2X', '1']) assert.throws(() => buildMergePlan(staged, decide(number), current), /already in use/)
})
