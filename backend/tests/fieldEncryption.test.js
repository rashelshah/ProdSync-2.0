// Private columns must leave the API encrypted and come back readable.
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const path = require('node:path')

require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })
const { createFieldCipher } = require('../src/utils/fieldEncryption.ts')

const key = crypto.randomBytes(32).toString('base64')
const cipher = createFieldCipher(key)

test('rejects a missing or short key', () => {
  assert.throws(() => createFieldCipher(undefined), /DATA_ENCRYPTION_KEY/)
  assert.throws(() => createFieldCipher(crypto.randomBytes(16).toString('base64')), /DATA_ENCRYPTION_KEY/)
})

test('encrypts only the listed columns, and decrypts them back', () => {
  const row = { id: 'h1', hotel_name: 'Sea View', phone: '+91 98200 00000', contact_person: 'Ravi', contact_number: null, address: 'Juhu' }
  const stored = cipher.encryptRow('hotels', row)

  assert.equal(stored.hotel_name, 'Sea View')
  assert.equal(stored.address, 'Juhu')
  assert.equal(stored.contact_number, null)
  assert.match(stored.phone, /^enc:v1:/)
  assert.ok(!JSON.stringify(stored).includes('98200'))
  assert.notEqual(cipher.encryptRow('hotels', row).phone, stored.phone, 'fresh IV per write')
  assert.deepEqual(cipher.decryptDeep(stored), row)
  assert.deepEqual(cipher.encryptRow('hotels', stored), stored, 'never double-encrypts')
})

test('json columns stay jsonb objects and round-trip any shape', () => {
  const display = [{ role: 'user', text: 'our lead actor fee is 2 crore' }]
  const stored = cipher.encryptRow('assistant_conversations', { user_id: 'u1', display, pending: null })
  assert.deepEqual(Object.keys(stored.display), ['__enc'])
  assert.equal(stored.pending, null)
  assert.deepEqual(cipher.decryptDeep(stored).display, display)

  const bank = cipher.encryptRow('crew_members', [{ bank_details: { account: '123456789', ifsc: 'HDFC0001' } }])
  assert.ok(!JSON.stringify(bank).includes('123456789'))
  assert.deepEqual(cipher.decryptDeep(bank)[0].bank_details, { account: '123456789', ifsc: 'HDFC0001' })
})

test('a different key cannot read the data', () => {
  const stored = cipher.encryptRow('hotels', { phone: '12345' })
  const read = createFieldCipher(crypto.randomBytes(32).toString('base64')).decryptDeep(stored)
  assert.ok(!JSON.stringify(read).includes('12345'))
})

test('the Supabase fetch encrypts writes and decrypts every response', async () => {
  const sent = []
  const stored = cipher.encryptRow('food_beverage_vendors', { id: 'v1', name: 'Annapurna', phone: '99999 11111' })
  const baseFetch = async (url, init) => {
    sent.push({ url, body: init?.body })
    // An embedded select returns a vendor row inside another table's row.
    return new Response(JSON.stringify([{ id: 'm1', vendor: stored }]), { status: 200, headers: { 'content-type': 'application/json', 'content-length': '999' } })
  }
  const wrapped = cipher.wrapFetch(baseFetch)

  const res = await wrapped('https://x.supabase.co/rest/v1/food_beverage_vendors?select=*', {
    method: 'POST',
    body: JSON.stringify({ name: 'Annapurna', phone: '99999 11111', email: 'a@b.in' }),
  })
  const body = JSON.parse(sent[0].body)
  assert.equal(body.name, 'Annapurna')
  assert.match(body.phone, /^enc:v1:/)
  assert.match(body.email, /^enc:v1:/)
  assert.deepEqual(await res.json(), [{ id: 'm1', vendor: { id: 'v1', name: 'Annapurna', phone: '99999 11111' } }])

  await wrapped('https://x.supabase.co/rest/v1/expenses', { method: 'POST', body: '{"title":"Tea","notes":"plain"}' })
  assert.equal(sent[1].body, '{"title":"Tea","notes":"plain"}', 'unlisted tables are untouched')

  const auth = new Response('{}')
  assert.equal(await cipher.wrapFetch(async () => auth)('https://x.supabase.co/auth/v1/user'), auth, 'auth calls pass through')

  const empty = await cipher.wrapFetch(async () => new Response(null, { status: 204 }))('https://x.supabase.co/rest/v1/hotels', { method: 'PATCH', body: '{"phone":"1"}' })
  assert.equal(empty.status, 204)
})

test('plain text that looks like ciphertext neither breaks reads nor skips encryption', () => {
  const tricky = 'enc:v1:not really encrypted'
  assert.equal(cipher.decryptDeep(tricky), tricky)
  assert.deepEqual(cipher.decryptDeep({ __enc: 'hello' }), { __enc: 'hello' })
  const stored = cipher.encryptRow('hotels', { phone: tricky })
  assert.notEqual(stored.phone, tricky)
  assert.equal(cipher.decryptDeep(stored).phone, tricky)
})

test('another key\'s ciphertext is returned as-is instead of throwing', () => {
  const other = createFieldCipher(crypto.randomBytes(32).toString('base64')).encryptRow('hotels', { phone: '1' })
  assert.deepEqual(cipher.decryptDeep(other), other)
})

test('responses keep status and count headers; non-JSON bodies pass through', async () => {
  const head = await cipher.wrapFetch(async () => new Response('', { status: 200, headers: { 'content-range': '0-9/42' } }))('https://x.supabase.co/rest/v1/hotels?select=*', { method: 'HEAD' })
  assert.equal(head.headers.get('content-range'), '0-9/42')

  const csv = 'id,phone\n1,enc:v1:abc'
  const res = await cipher.wrapFetch(async () => new Response(csv, { status: 200 }))('https://x.supabase.co/rest/v1/hotels')
  assert.equal(await res.text(), csv)

  const err = await cipher.wrapFetch(async () => new Response('{"message":"bad"}', { status: 409, statusText: 'Conflict' }))('https://x.supabase.co/rest/v1/hotels', { method: 'POST', body: '{"phone":"1"}' })
  assert.equal(err.status, 409)
  assert.equal(err.statusText, 'Conflict')
})

test('decrypts RPC results too', async () => {
  const stored = cipher.encryptRow('hotels', { phone: '777' })
  const res = await cipher.wrapFetch(async () => new Response(JSON.stringify(stored)))('https://x.supabase.co/rest/v1/rpc/some_fn', { method: 'POST', body: '{}' })
  assert.deepEqual(await res.json(), { phone: '777' })
})
