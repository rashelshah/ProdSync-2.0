const test = require('node:test')
const assert = require('node:assert/strict')
require('ts-node/register/transpile-only')
const { runReceiptOcr } = require('../src/modules/art/services/ocrService')

// With the real OCR library: a failure it throws outside the promise fails this test, as it would stop the server.
test('a file that is not an image is unreadable, and does not take the server down', async () => {
  const result = await runReceiptOcr({ buffer: Buffer.from('not an image') })
  assert.equal(result.success, false)
  await new Promise(resolve => setTimeout(resolve, 200))
})
