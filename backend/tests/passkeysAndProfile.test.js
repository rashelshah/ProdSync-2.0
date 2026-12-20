const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const path = require('node:path')
const { after, before, test } = require('node:test')

const SRC = path.join(__dirname, '..', 'src')
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(64).fill(1)])

const USER_GOOGLE_ONLY = '11111111-1111-4111-8111-111111111111'
const USER_PASSKEY_ONLY = '22222222-2222-4222-8222-222222222222'
const OTHER_USER = '33333333-3333-4333-8333-333333333333'

let server
let base
let db
let verificationMock = {
  counterToReturn: 0,
  shouldVerifyReg: true,
  shouldVerifyAuth: true,
}

before(async () => {
  for (const level of ['log', 'error', 'warn', 'info', 'debug']) console[level] = () => {}

  Object.assign(process.env, {
    JWT_SECRET: 'test-jwt-secret',
    SUPABASE_URL: 'https://test-project.supabase.co',
    SUPABASE_ANON_KEY: 'test-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    DATA_ENCRYPTION_KEY: crypto.randomBytes(32).toString('base64'),
    REDIS_URL: '',
    NODE_ENV: 'development',
    WEBAUTHN_RP_ID: 'localhost',
    WEBAUTHN_RP_NAME: 'ProdSync',
    WEBAUTHN_ORIGIN: 'http://localhost:5173',
  })

  require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })

  const { createFieldCipher } = require(path.join(SRC, 'utils', 'fieldEncryption.ts'))
  const cipher = createFieldCipher(process.env.DATA_ENCRYPTION_KEY)

  db = {
    users: [
      { id: USER_GOOGLE_ONLY, email: 'google@prodsync.in', full_name: 'Rhea Kapoor', auth_provider: 'google', is_google_linked: true, supabase_user_id: USER_GOOGLE_ONLY },
      { id: USER_PASSKEY_ONLY, email: 'passkeyonly@prodsync.in', full_name: 'Kabir Sen', auth_provider: null, is_google_linked: false, supabase_user_id: USER_PASSKEY_ONLY },
      { id: OTHER_USER, email: 'other@prodsync.in', full_name: 'Other Crew', auth_provider: 'email', is_google_linked: false, supabase_user_id: OTHER_USER },
    ],
    authIdentities: {
      [USER_GOOGLE_ONLY]: [{ provider: 'google' }],
      [USER_PASSKEY_ONLY]: [],
      [OTHER_USER]: [{ provider: 'email' }],
    },
    user_passkeys: [],
    user_profiles: [],
    projects: [],
    __storage: { buckets: { 'prodsync-private-files': { public: false } }, files: {} },
  }

  const fakeAdminClient = {
    auth: {
      getUser: async (token) => {
        const u = db.users.find(x => x.id === token)
        return u ? { data: { user: { id: u.id, email: u.email, user_metadata: { full_name: u.full_name }, app_metadata: { provider: u.auth_provider || 'email' } } }, error: null } : { data: { user: null }, error: { message: 'invalid' } }
      },
      admin: {
        getUserById: async (uid) => {
          const u = db.users.find(x => x.id === uid)
          if (!u) return { data: { user: null }, error: { message: 'not found' } }
          return {
            data: {
              user: {
                id: u.id,
                email: u.email,
                user_metadata: { full_name: u.full_name },
                app_metadata: { providers: (db.authIdentities[uid] ?? []).map(i => i.provider) },
                identities: db.authIdentities[uid] ?? [],
              },
            },
            error: null,
          }
        },
        generateLink: async ({ email }) => ({
          data: { properties: { hashed_token: `hashed-${email}` } },
          error: null,
        }),
        updateUserById: async () => ({ data: {}, error: null }),
        signOut: async () => ({ data: null, error: null }),
        deleteUser: async (uid) => {
          db.users = db.users.filter(u => u.id !== uid)
          return { data: {}, error: null }
        },
      },
    },
    storage: {
      createBucket: async (name, opts) => {
        db.__storage.buckets[name] = { public: Boolean(opts?.public) }
        return { data: { name }, error: null }
      },
      updateBucket: async (name, opts) => {
        db.__storage.buckets[name] = { public: Boolean(opts?.public) }
        return { data: { name }, error: null }
      },
      from: (bucket) => ({
        upload: async (filePath, bytes) => {
          db.__storage.files[`${bucket}/${filePath}`] = { bytes: bytes.length }
          return { data: { path: filePath }, error: null }
        },
        remove: async (paths) => {
          for (const p of paths) delete db.__storage.files[`${bucket}/${p}`]
          return { data: paths, error: null }
        },
        createSignedUrls: async (paths) => ({
          data: paths.map(p => ({ path: p, signedUrl: `https://files.test/${bucket}/${p}?token=tok_${p.slice(0, 8)}`, error: null })),
          error: null,
        }),
      }),
    },
    from: (table) => {
      const filters = []
      let write = null
      let one = null
      const builder = new Proxy({}, {
        get(_t, prop) {
          if (prop === 'then') return (res, rej) => Promise.resolve().then(run).then(res, rej)
          return (...args) => {
            const [col, val] = args
            if (prop === 'eq') filters.push(r => String(r[col]) === String(val))
            else if (prop === 'or') {
              const parts = col.split(',').map(p => p.split('.eq.'))
              filters.push(r => parts.some(([k, expected]) => String(r[k]) === String(expected)))
            } else if (prop === 'insert' || prop === 'update' || prop === 'upsert' || prop === 'delete') {
              write = { type: prop, payload: col }
            } else if (prop === 'single' || prop === 'maybeSingle') {
              one = prop
            }
            return builder
          }
        },
      })

      function run() {
        db[table] ??= []
        let rows
        if (write?.type === 'insert') {
          rows = [].concat(write.payload).map(item => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...cipher.encryptRow(table, item) }))
          db[table].push(...rows)
        } else if (write?.type === 'upsert') {
          const item = cipher.encryptRow(table, write.payload)
          const idx = db[table].findIndex(r => r.user_id === item.user_id)
          if (idx >= 0) {
            db[table][idx] = { ...db[table][idx], ...item }
            rows = [db[table][idx]]
          } else {
            const created = { id: crypto.randomUUID(), ...item }
            db[table].push(created)
            rows = [created]
          }
        } else {
          rows = db[table].filter(r => filters.every(f => f(r)))
          if (write?.type === 'update') {
            const enc = cipher.encryptRow(table, write.payload)
            rows.forEach(r => Object.assign(r, enc))
          }
          if (write?.type === 'delete') {
            db[table] = db[table].filter(r => !rows.includes(r))
          }
        }

        const decrypted = cipher.decryptDeep(rows)
        if (!one) return { data: decrypted, error: null, count: decrypted.length }
        if (one === 'single' && !decrypted[0]) return { data: null, error: { code: 'PGRST116', message: 'Not found' } }
        return { data: decrypted[0] ?? null, error: null }
      }
      return builder
    },
  }

  // Mock @supabase/supabase-js createClient for server-side OTP session minting
  const supaPkg = require.resolve('@supabase/supabase-js', { paths: [path.join(__dirname, '..')] })
  require.cache[supaPkg] = {
    id: supaPkg,
    filename: supaPkg,
    loaded: true,
    exports: {
      createClient: () => ({
        auth: {
          verifyOtp: async ({ token_hash }) => ({
            data: {
              session: {
                access_token: `minted-jwt-${token_hash}`,
                refresh_token: `minted-refresh-${token_hash}`,
                expires_in: 3600,
                expires_at: Math.floor(Date.now() / 1000) + 3600,
                token_type: 'bearer',
              },
            },
            error: null,
          }),
        },
      }),
    },
  }

  // Mock @simplewebauthn/server cryptographic verify while exercising real challenge & options generation
  const realWebAuthn = require('@simplewebauthn/server')
  const webAuthnResolved = require.resolve('@simplewebauthn/server', { paths: [path.join(__dirname, '..')] })
  require.cache[webAuthnResolved] = {
    id: webAuthnResolved,
    filename: webAuthnResolved,
    loaded: true,
    exports: {
      ...realWebAuthn,
      verifyRegistrationResponse: async ({ response, expectedOrigin, expectedRPID }) => {
        assert.ok(expectedOrigin.includes('http://localhost:5173'))
        assert.equal(expectedRPID, 'localhost')
        if (!verificationMock.shouldVerifyReg) return { verified: false }
        return {
          verified: true,
          registrationInfo: {
            fmt: 'none',
            aaguid: 'adce0002-35bc-c60a-648b-0b25f1f05503',
            credential: {
              id: response.id,
              publicKey: Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8]),
              counter: verificationMock.counterToReturn,
              transports: ['internal'],
            },
            credentialType: 'public-key',
            userVerified: true,
            credentialDeviceType: 'singleDevice',
            credentialBackedUp: false,
            origin: 'http://localhost:5173',
          },
        }
      },
      verifyAuthenticationResponse: async ({ expectedChallenge }) => {
        assert.ok(expectedChallenge)
        if (!verificationMock.shouldVerifyAuth) return { verified: false }
        return {
          verified: true,
          authenticationInfo: {
            credentialID: 'cred-1',
            newCounter: verificationMock.counterToReturn,
            userVerified: true,
            credentialDeviceType: 'multiDevice',
            credentialBackedUp: true,
            origin: 'http://localhost:5173',
            rpID: 'localhost',
          },
        }
      },
    },
  }

  const clientPath = path.join(SRC, 'config', 'supabaseClient.ts')
  require.cache[clientPath] = {
    id: clientPath,
    filename: clientPath,
    loaded: true,
    exports: { adminClient: fakeAdminClient, publicClient: fakeAdminClient },
  }

  const { createApp } = require(path.join(SRC, 'app.ts'))
  const app = createApp()
  await new Promise(resolve => { server = app.listen(0, resolve) })
  base = `http://127.0.0.1:${server.address().port}`
})

after(() => server.close())

async function reqJson(method, url, { token, origin = 'http://localhost:5173', body } = {}) {
  const headers = { Origin: origin }
  if (token) headers.Authorization = `Bearer ${token}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(base + url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  return { status: res.status, body: await res.json().catch(() => null) }
}

test('WebAuthn origin pinning blocks untrusted origins and unauthenticated registration', async () => {
  const badOrigin = await reqJson('POST', '/api/auth/passkeys/login/options', { origin: 'https://evil.example.com' })
  assert.equal(badOrigin.status, 403)

  const unauth = await reqJson('POST', '/api/auth/passkeys/register/options')
  assert.equal(unauth.status, 401)
})

test('Passkey registration, one-time challenge anti-replay, cloned counter block, and recovery guardrail', async () => {
  verificationMock.counterToReturn = 1
  const optRes = await reqJson('POST', '/api/auth/passkeys/register/options', { token: USER_GOOGLE_ONLY })
  assert.equal(optRes.status, 200)
  assert.ok(optRes.body.options.challenge)
  assert.ok(optRes.body.challengeToken)

  const regVerify = await reqJson('POST', '/api/auth/passkeys/register/verify', {
    token: USER_GOOGLE_ONLY,
    body: {
      challengeToken: optRes.body.challengeToken,
      response: { id: 'cred-google-1', rawId: 'cred-google-1', type: 'public-key', response: { transports: ['internal'] } },
    },
  })
  assert.equal(regVerify.status, 201, JSON.stringify(regVerify.body))
  assert.equal(regVerify.body.passkey.deviceName, 'MacBook Touch ID')

  // Public key must never be returned by GET /api/auth/passkeys
  const listRes = await reqJson('GET', '/api/auth/passkeys', { token: USER_GOOGLE_ONLY })
  assert.equal(listRes.status, 200)
  assert.equal(listRes.body.passkeys.length, 1)
  assert.equal(listRes.body.passkeys[0].publicKey, undefined)
  assert.equal(listRes.body.passkeys[0].public_key, undefined)

  // Replay attempt with same registration challenge fails
  const regReplay = await reqJson('POST', '/api/auth/passkeys/register/verify', {
    token: USER_GOOGLE_ONLY,
    body: {
      challengeToken: optRes.body.challengeToken,
      response: { id: 'cred-google-2', rawId: 'cred-google-2', type: 'public-key', response: {} },
    },
  })
  assert.equal(regReplay.status, 400)

  // Login options -> verify with strictly advancing counter succeeds & mints Supabase session
  const loginOpt = await reqJson('POST', '/api/auth/passkeys/login/options')
  assert.equal(loginOpt.status, 200)
  verificationMock.counterToReturn = 2
  const loginOk = await reqJson('POST', '/api/auth/passkeys/login/verify', {
    body: { challengeToken: loginOpt.body.challengeToken, response: { id: 'cred-google-1', response: {} } },
  })
  assert.equal(loginOk.status, 200, JSON.stringify(loginOk.body))
  assert.match(loginOk.body.session.access_token, /^minted-jwt-hashed-google@prodsync\.in$/)

  // Cloned counter (2 -> 2) is rejected cleanly with 401
  const cloneOpt = await reqJson('POST', '/api/auth/passkeys/login/options')
  verificationMock.counterToReturn = 2
  const cloneBlocked = await reqJson('POST', '/api/auth/passkeys/login/verify', {
    body: { challengeToken: cloneOpt.body.challengeToken, response: { id: 'cred-google-1', response: {} } },
  })
  assert.equal(cloneBlocked.status, 401)
  assert.match(cloneBlocked.body.error, /cloned/i)

  // Passkey-only user cannot delete their sole passkey (Recovery Guardrail)
  verificationMock.counterToReturn = 0
  const pkOnlyOpt = await reqJson('POST', '/api/auth/passkeys/register/options', { token: USER_PASSKEY_ONLY })
  const pkOnlyReg = await reqJson('POST', '/api/auth/passkeys/register/verify', {
    token: USER_PASSKEY_ONLY,
    body: { challengeToken: pkOnlyOpt.body.challengeToken, deviceName: 'Pixel Fingerprint', response: { id: 'cred-only-1', response: {} } },
  })
  assert.equal(pkOnlyReg.status, 201)

  const deleteBlocked = await reqJson('DELETE', `/api/auth/passkeys/${pkOnlyReg.body.passkey.id}`, { token: USER_PASSKEY_ONLY })
  assert.equal(deleteBlocked.status, 400)
  assert.match(deleteBlocked.body.error, /last remaining/i)

  // Synced passkey (0 -> 0) works cleanly without false-positive clone trigger
  const zeroOpt = await reqJson('POST', '/api/auth/passkeys/login/options')
  verificationMock.counterToReturn = 0
  const zeroOk = await reqJson('POST', '/api/auth/passkeys/login/verify', {
    body: { challengeToken: zeroOpt.body.challengeToken, response: { id: 'cred-only-1', response: {} } },
  })
  assert.equal(zeroOk.status, 200)
})

test('Profile encrypts emergency contact at rest, computes completion, and stores private avatar', async () => {
  const patchRes = await reqJson('PATCH', '/api/profile', {
    token: USER_GOOGLE_ONLY,
    body: {
      fullName: 'Rhea Kapoor',
      phone: '+91 98200 11223',
      primaryDepartment: 'Art Department',
      emergencyContactName: 'Dev Kapoor',
      emergencyContactPhone: '+91 98200 99887',
    },
  })
  assert.equal(patchRes.status, 200, JSON.stringify(patchRes.body))
  assert.equal(patchRes.body.profile.emergencyContactPhone, '+91 98200 99887')
  assert.equal(patchRes.body.completionPercent, 60)

  // Verify raw DB stores ciphertext (unreadable without DATA_ENCRYPTION_KEY)
  const rawDbRow = db.user_profiles.find(r => r.user_id === USER_GOOGLE_ONLY)
  assert.match(rawDbRow.emergency_contact_phone, /^enc:v1:/)
  assert.ok(!JSON.stringify(rawDbRow).includes('99887'))

  // Upload avatar -> stored in private bucket + signed URL returned
  const form = new FormData()
  form.append('avatar', new Blob([PNG], { type: 'image/png' }), 'avatar.png')
  const avatarRes = await fetch(`${base}/api/profile/avatar`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${USER_GOOGLE_ONLY}`, Origin: 'http://localhost:5173' },
    body: form,
  })
  const avatarJson = await avatarRes.json()
  assert.equal(avatarRes.status, 200, JSON.stringify(avatarJson))
  assert.equal(avatarJson.profile.hasCustomAvatar, true)
  assert.match(avatarJson.profile.avatarUrl, /^https:\/\/files\.test\/prodsync-private-files\//)
  assert.equal(Object.keys(db.__storage.files).length, 1)

  const rmAvatar = await reqJson('DELETE', '/api/profile/avatar', { token: USER_GOOGLE_ONLY })
  assert.equal(rmAvatar.status, 200)
  assert.equal(rmAvatar.body.profile.hasCustomAvatar, false)
  assert.equal(Object.keys(db.__storage.files).length, 0)
})
