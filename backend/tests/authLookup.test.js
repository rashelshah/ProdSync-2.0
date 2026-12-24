// Who a request is from: one lookup shared by everything a page asks for at once, and a token's own claim never trusted. `npm test` in backend/.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { loadApp } = require('./fakeSupabase')

const ASHA = '00000000-0000-4000-8000-00000000000a'
const RAVI = '00000000-0000-4000-8000-00000000000b'
loadApp({
  users: [{ id: ASHA, email: 'asha@test.dev', full_name: 'Asha' }, { id: RAVI, email: 'ravi@test.dev', full_name: 'Ravi' }],
  user_profiles: [{ user_id: ASHA, full_name: 'Asha Rao' }, { user_id: RAVI, full_name: 'Ravi Iyer' }],
})
const { adminClient, publicClient } = require('../src/config/supabaseClient')
const { getUserFromAccessToken } = require('../src/services/auth.service')

let checks = 0
let verifiedAs = null
const getUser = async () => {
  checks += 1
  return verifiedAs ? { data: { user: { id: verifiedAs, email: `${verifiedAs === ASHA ? 'asha' : 'ravi'}@test.dev`, user_metadata: {}, app_metadata: { provider: 'email' } } }, error: null } : { data: { user: null }, error: { message: 'bad token' } }
}
adminClient.auth.getUser = getUser
publicClient.auth.getUser = getUser
const tokenFor = (sub, note = '') => `h.${Buffer.from(JSON.stringify({ sub, note })).toString('base64url')}.s`

test('things asked for at once share one check, and a repeat needs none', async () => {
  checks = 0
  verifiedAs = ASHA
  const users = await Promise.all(Array.from({ length: 8 }, () => getUserFromAccessToken(tokenFor(ASHA))))
  assert.deepEqual([checks, new Set(users.map(user => user.fullName))], [1, new Set(['Asha Rao'])])
  await getUserFromAccessToken(tokenFor(ASHA))
  assert.equal(checks, 1)
  await getUserFromAccessToken(tokenFor(ASHA), { forceRefresh: true })
  assert.equal(checks, 2, 'asking for a fresh check gets one')
})

test('a token that claims to be someone else gets only the verified person', async () => {
  verifiedAs = RAVI
  const user = await getUserFromAccessToken(tokenFor(ASHA, 'forged'))
  assert.deepEqual([user.id, user.fullName], [RAVI, 'Ravi Iyer'])
})

test('a refused token stays refused, is not remembered, and odd tokens do no harm', async () => {
  verifiedAs = null
  await assert.rejects(getUserFromAccessToken(tokenFor(ASHA, 'expired')))
  checks = 0
  await assert.rejects(getUserFromAccessToken(tokenFor(ASHA, 'expired')))
  assert.equal(checks > 0, true)
  verifiedAs = RAVI
  for (const token of ['x', 'a.b.c', 'a..c', `h.${Buffer.from('null').toString('base64url')}.s`, tokenFor(42), tokenFor('x),id.neq.(y'), tokenFor({ a: 1 })]) assert.equal((await getUserFromAccessToken(token)).id, RAVI, token)
})
