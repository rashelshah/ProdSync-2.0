/**
 * One-time backfill: encrypts private columns in rows written before field encryption existed.
 * Safe to run more than once; rows already encrypted are skipped. See database/migrations/037_field_encryption.sql.
 *
 *   npm run encrypt-existing-data
 */
import { createClient } from '@supabase/supabase-js'
import { adminClient } from '../config/supabaseClient'
import { env } from '../utils/env'
import { ENCRYPTED_COLUMNS, createFieldCipher } from '../utils/fieldEncryption'

const PRIMARY_KEYS: Record<string, string[]> = {
  assistant_conversations: ['user_id'],
  api_idempotency_keys: ['idempotency_key', 'user_id', 'route_key'],
}
const PAGE = 500

// Reads raw stored values (no decryption) so plain rows can be told apart from encrypted ones.
const rawClient = createClient(env.supabaseUrl, env.supabaseServiceRoleKey, { auth: { autoRefreshToken: false, persistSession: false } })
const { isEncrypted } = createFieldCipher(env.dataEncryptionKey)

async function backfill(table: string, columns: string[]) {
  const keys = PRIMARY_KEYS[table] ?? ['id']
  let updated = 0

  for (let from = 0; ; from += PAGE) {
    let query = rawClient.from(table).select([...keys, ...columns].join(', '))
    for (const key of keys) query = query.order(key)
    const { data, error } = await query.range(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)

    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const plain = Object.fromEntries(columns.filter(c => row[c] !== null && row[c] !== '' && !isEncrypted(row[c])).map(c => [c, row[c]]))
      if (Object.keys(plain).length === 0) continue

      // The encrypting client encrypts `plain` on the way out.
      const { error: updateError } = await adminClient.from(table).update(plain).match(Object.fromEntries(keys.map(k => [k, row[k]])))
      if (updateError) throw new Error(`${table}: ${updateError.message}`)
      updated += 1
    }

    if (!data || data.length < PAGE) break
  }

  console.log(`${table}: encrypted ${updated} row(s)`)
  return updated
}

async function main() {
  // activity_logs last: the audit trigger on vendor_payments copies the old plain row into it while we update.
  const tables = Object.keys(ENCRYPTED_COLUMNS).sort((a, b) => Number(a === 'activity_logs') - Number(b === 'activity_logs'))

  // Pages are read by offset, so rows added or deleted while this runs can shift a page and skip a row.
  // Repeat until a full pass finds nothing left to encrypt.
  for (let pass = 1; pass <= 5; pass += 1) {
    console.log(`\nPass ${pass}`)
    const failed: string[] = []
    let updated = 0
    for (const table of tables) {
      try {
        updated += await backfill(table, Object.keys(ENCRYPTED_COLUMNS[table]))
      } catch (error) {
        console.error(String(error instanceof Error ? error.message : error))
        failed.push(table)
      }
    }
    if (failed.length) {
      console.error(`\nNot finished: ${failed.join(', ')}. If the error says the audit log is immutable, disable its trigger first (see 037_field_encryption.sql), then run again.`)
      process.exitCode = 1
      return
    }
    if (updated === 0) {
      console.log('\nDone: every private column is encrypted.')
      return
    }
  }
  console.error('\nStill finding plain rows after 5 passes (the app is writing a lot); run again.')
  process.exitCode = 1
}

void main()
