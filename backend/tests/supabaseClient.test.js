// Supabase calls must survive Node moving its built-in connection Agent: when they threw, nobody could sign in.
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const http = require('node:http')
const path = require('node:path')

require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })

const AGENT = Symbol.for('undici.globalDispatcher.2')
const LEGACY = Symbol.for('undici.globalDispatcher.1')
const modulePath = require.resolve('../src/config/supabaseClient.ts')

// What newer Node leaves under .1: it takes a dispatcher, not options.
class Dispatcher1Wrapper {
  constructor(dispatcher) {
    if (typeof dispatcher?.dispatch !== 'function') throw new Error('Argument dispatcher must implement dispatch')
  }
}

test('signs in when the Agent has moved, and when it is gone', async t => {
  const server = http.createServer((_req, res) => {
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ id: 'u1', email: 'a@example.com' }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  process.env.SUPABASE_URL = `http://127.0.0.1:${server.address().port}`
  process.env.JWT_SECRET = 'test'
  process.env.SUPABASE_ANON_KEY = 'anon'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
  process.env.DATA_ENCRYPTION_KEY = crypto.randomBytes(32).toString('base64')

  await fetch('data:,') // Node only sets the symbols once fetch has loaded
  const original = { agent: globalThis[AGENT], legacy: globalThis[LEGACY] }
  const RealAgent = (original.agent ?? original.legacy).constructor
  const wrapper = Object.create(Dispatcher1Wrapper.prototype)
  wrapper.dispatch = (...args) => (original.agent ?? original.legacy).dispatch(...args)

  t.after(() => {
    globalThis[AGENT] = original.agent
    globalThis[LEGACY] = original.legacy
    server.closeAllConnections()
    server.close()
  })

  const signIn = async () => {
    delete require.cache[modulePath] // the Agent is made once per load
    const { data, error } = await require(modulePath).adminClient.auth.getUser('token')
    assert.equal(error, null)
    assert.equal(data.user.id, 'u1')
  }

  const made = []
  class SpyAgent extends RealAgent {
    constructor(options) { super(options); made.push(options) }
  }
  globalThis[LEGACY] = wrapper
  globalThis[AGENT] = new SpyAgent()
  made.length = 0
  await signIn()
  assert.deepEqual(made, [{ keepAliveTimeout: 60_000 }], 'keeps the long keep-alive')

  globalThis[AGENT] = undefined
  await signIn()
})
