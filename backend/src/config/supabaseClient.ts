import { createClient } from '@supabase/supabase-js'
import { env } from '../utils/env'
import { createFieldCipher } from '../utils/fieldEncryption'

// Every database read and write goes through this fetch: private columns are encrypted before they leave the API.
// Throws at startup when DATA_ENCRYPTION_KEY is missing, so the API never writes private data in plain text.
const encryptedFetch = createFieldCipher(env.dataEncryptionKey).wrapFetch(fetch)

const options = {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
  global: { fetch: encryptedFetch },
}

export const publicClient = createClient(env.supabaseUrl, env.supabaseAnonKey, options)

export const adminClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, options)
