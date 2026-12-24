import { createClient } from '@supabase/supabase-js'
import { env } from '../utils/env'
import { createFieldCipher } from '../utils/fieldEncryption'

// Node drops a connection after 4 idle seconds, and the next click then pays for a new one: about as much as the query itself.
// Its own Agent is only reachable through this symbol. Should that ever change, requests simply go out as they did before.
let connections: unknown
const steadyFetch: typeof fetch = (input, init) => {
  const Agent = (globalThis as Record<symbol, { constructor?: new (options: object) => unknown } | undefined>)[Symbol.for('undici.globalDispatcher.1')]?.constructor
  connections ??= Agent && new Agent({ keepAliveTimeout: 60_000 })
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
