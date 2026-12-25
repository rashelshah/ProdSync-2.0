import { createClient } from '@supabase/supabase-js'
import { env } from '../utils/env'
import { createFieldCipher } from '../utils/fieldEncryption'

// Node drops a connection after 4 idle seconds, and the next click then pays for a new one: about as much as the query itself.
// Its own Agent is only reachable through these symbols: newer Node keeps it under .2 and leaves a wrapper that is no Agent under .1.
// This is only a speed-up, so if Node changes it again, requests go out over the default connections instead of failing.
let connections: unknown
const steadyFetch: typeof fetch = (input, init) => {
  if (connections === undefined) {
    const globals = globalThis as Record<symbol, { constructor: new (options: object) => unknown } | undefined>
    const agent = globals[Symbol.for('undici.globalDispatcher.2')] ?? globals[Symbol.for('undici.globalDispatcher.1')]
    try {
      connections = agent && new agent.constructor({ keepAliveTimeout: 60_000 })
    } catch (error) {
      connections = null
      console.warn('[supabase] keep-alive unavailable on this Node version, using default connections', error)
    }
  }
  return fetch(input, connections ? { ...init, dispatcher: connections } as RequestInit : init)
}

// Every database read and write goes through this fetch: private columns are encrypted before they leave the API.
// Throws at startup when DATA_ENCRYPTION_KEY is missing, so the API never writes private data in plain text.
const encryptedFetch = createFieldCipher(env.dataEncryptionKey).wrapFetch(steadyFetch)

const options = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
  global: { fetch: encryptedFetch },
}

export const publicClient = createClient(env.supabaseUrl, env.supabaseAnonKey, options)

export const adminClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, options)
