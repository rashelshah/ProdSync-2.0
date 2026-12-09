// Report budget split: `npm test` in backend/.
const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

loadApp({})
const { splitEvenly } = require(path.join(__dirname, '..', 'src', 'services', 'reportService.ts'))

test('an even budget split adds up to the exact budget', () => {
  const shares = splitEvenly(1_200_000, 7)
  assert.equal(Math.round(shares.reduce((sum, share) => sum + share, 0) * 100), 120_000_000)
  assert.deepEqual(shares, [171428.58, 171428.57, 171428.57, 171428.57, 171428.57, 171428.57, 171428.57])
  assert.deepEqual(splitEvenly(100, 3), [33.34, 33.33, 33.33])
  assert.deepEqual(splitEvenly(0, 4), [0, 0, 0, 0])
  assert.deepEqual(splitEvenly(500, 0), [])
})
