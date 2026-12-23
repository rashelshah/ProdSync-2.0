import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { Buffer } from 'node:buffer'

/**
 * Field-level encryption for private data. Columns listed below are encrypted with AES-256-GCM inside the API
 * before they reach Supabase, so a database dump, a leaked service key or a dashboard login shows ciphertext.
 * Nothing calls this directly: the Supabase client's fetch encrypts request bodies and decrypts responses.
 *
 * Amounts, names, dates and statuses stay in plain text on purpose: reports, sums and search run in SQL over them.
 * An encrypted column cannot be filtered, searched or sorted in a query; keep such columns off this list.
 */
export const ENCRYPTED_COLUMNS: Record<string, Record<string, 'text' | 'json'>> = {
  crew_members: { bank_details: 'json' },
  vendor_payments: { vendor_contact: 'json', payment_reference: 'text' },
  project_vendors: { phone: 'text', gstin: 'text', bank_upi_ref: 'text' },
  vendor_settlements: { utr_reference: 'text' },
  post_invoices: { payment_reference: 'text' },
  hotels: { contact_person: 'text', contact_number: 'text', phone: 'text' },
  food_beverage_vendors: { contact_name: 'text', email: 'text', phone: 'text' },
  food_beverage_dietary_profiles: { contact_name: 'text', contact_phone: 'text', allergen_notes: 'text' },
  food_beverage_forecasts: { vendor_contact_number: 'text' },
  food_beverage_invoices: { vendor_contact_number: 'text' },
  food_beverage_meal_logs: { vendor_contact_number: 'text' },
  location_permissions: { authority_contact: 'text' },
  art_expenses: { ocr_text: 'text' },
  user_profiles: { emergency_contact_name: 'text', emergency_contact_phone: 'text' },
  assistant_conversations: { contents: 'json', display: 'json', pending: 'json' },
  script_scenes: { encrypted_body: 'text' },
  scene_director_notes: { encrypted_note: 'text' },
  // Audit snapshots and cached responses carry copies of the rows above.
  activity_logs: { old_data: 'json', new_data: 'json' },
  food_beverage_activity_logs: { before_state: 'json', after_state: 'json' },
  location_audit_logs: { before_state: 'json', after_state: 'json' },
  api_idempotency_keys: { response_body: 'json' },
}

const PREFIX = 'enc:v1:'
// A json column stores { "__enc": "<ciphertext>" }, which keeps `jsonb_typeof(...) = 'object'` checks passing.
const JSON_KEY = '__enc'

function loadKey(raw: string | undefined) {
  const key = Buffer.from(raw ?? '', 'base64')
  if (key.length !== 32) {
    throw new Error('DATA_ENCRYPTION_KEY must be 32 random bytes in base64. Generate one with: openssl rand -base64 32')
  }
  return key
}

export function createFieldCipher(rawKey: string | undefined) {
  const key = loadKey(rawKey)

  function encryptString(plain: string) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
  }

  let warned = false

  /**
   * The plain text of a value encrypted with this key, or undefined for anything else: plain text that happens to
   * start with "enc:v1:", or ciphertext from another key. Never throws, so one odd value cannot break a page.
   */
  function tryDecrypt(value: string): string | undefined {
    if (!value.startsWith(PREFIX)) return undefined
    try {
      const raw = Buffer.from(value.slice(PREFIX.length), 'base64')
      if (raw.length < 28) return undefined
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12))
      decipher.setAuthTag(raw.subarray(12, 28))
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
    } catch {
      if (!warned) {
        warned = true
        console.error('[field-encryption] A stored value could not be decrypted. If this is not plain text starting with "enc:v1:", DATA_ENCRYPTION_KEY differs from the key the data was written with.')
      }
      return undefined
    }
  }

  const wrapped = (value: unknown): string | undefined =>
    value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 && typeof (value as Record<string, unknown>)[JSON_KEY] === 'string'
      ? (value as Record<string, string>)[JSON_KEY]
      : undefined

  /** True only for real ciphertext from this key (a text value, or a json column's { "__enc": ... }). */
  function isEncrypted(value: unknown) {
    const text = typeof value === 'string' ? value : wrapped(value)
    return text !== undefined && tryDecrypt(text) !== undefined
  }

  /** Encrypts the listed columns of one row (or an array of rows) about to be written to `table`. */
  function encryptRow(table: string, row: unknown): unknown {
    const columns = ENCRYPTED_COLUMNS[table]
    if (!columns || !row || typeof row !== 'object') return row
    if (Array.isArray(row)) return row.map(item => encryptRow(table, item))

    const out: Record<string, unknown> = { ...(row as Record<string, unknown>) }
    for (const [column, kind] of Object.entries(columns)) {
      const value = out[column]
      if (value === undefined || value === null || value === '' || isEncrypted(value)) continue
      out[column] = kind === 'text' ? encryptString(String(value)) : { [JSON_KEY]: encryptString(JSON.stringify(value)) }
    }
    return out
  }

  /** Decrypts every encrypted value anywhere in a response (rows, embedded relations, RPC results). */
  function decryptDeep(value: unknown): unknown {
    if (typeof value === 'string') return tryDecrypt(value) ?? value
    if (!value || typeof value !== 'object') return value
    if (Array.isArray(value)) return value.map(decryptDeep)
    const inner = wrapped(value)
    const plain = inner === undefined ? undefined : tryDecrypt(inner)
    if (plain !== undefined) return decryptDeep(JSON.parse(plain))
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decryptDeep(v)]))
  }

  function decryptBody(text: string) {
    try {
      return JSON.stringify(decryptDeep(JSON.parse(text)))
    } catch {
      return text // not JSON (e.g. a CSV export): pass through untouched
    }
  }

  /** A fetch for the Supabase client: encrypts PostgREST writes and decrypts every PostgREST response. */
  function wrapFetch(baseFetch: typeof fetch): typeof fetch {
    return async (input, init) => {
      const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      const table = url.pathname.split('/rest/v1/')[1]
      if (table === undefined) return baseFetch(input, init) // auth and storage calls

      let request = init
      if (ENCRYPTED_COLUMNS[table] && typeof init?.body === 'string' && init.body) {
        request = { ...init, body: JSON.stringify(encryptRow(table, JSON.parse(init.body))) }
      }

      const response = await baseFetch(input, request)
      const text = await response.text()
      const body = text.includes(PREFIX) ? decryptBody(text) : text
      const headers = new Headers(response.headers)
      headers.delete('content-length')
      headers.delete('content-encoding')
      return new Response([101, 204, 205, 304].includes(response.status) ? null : body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      })
    }
  }

  return { encryptRow, decryptDeep, wrapFetch, isEncrypted }
}
