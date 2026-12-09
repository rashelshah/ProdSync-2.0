import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { adminClient } from '../config/supabaseClient'

/**
 * Uploaded receipts, photos and invoices live in one private Supabase Storage bucket, not on the
 * server's disk (which is wiped on every deploy). Files are only reachable through short-lived signed links
 * that the API hands out to people who may see the record.
 */
const BUCKET = 'prodsync-private-files'
const LINK_SECONDS = 60 * 60

export type FileUrls = Map<string, string>

let bucketReady: Promise<void> | null = null

function ensureBucket() {
  bucketReady ??= (async () => {
    const { error } = await adminClient.storage.createBucket(BUCKET, { public: false })
    const message = error?.message?.toLowerCase() ?? ''
    if (error && !message.includes('already exists') && !message.includes('duplicate')) {
      bucketReady = null
      throw error
    }
  })()

  return bucketReady
}

type BucketOptions = { fileSizeLimit?: number; allowedMimeTypes?: string[] }

const privateBuckets = new Map<string, Promise<void>>()

/** Creates the bucket as private, or switches an existing one to private. Safe to call on every upload. */
export function ensurePrivateBucket(name: string, options: BucketOptions = {}) {
  let ready = privateBuckets.get(name)
  if (!ready) {
    ready = (async () => {
      const created = await adminClient.storage.createBucket(name, { public: false, ...options })
      const message = created.error?.message?.toLowerCase() ?? ''
      if (!created.error) return
      if (!message.includes('already exists') && !message.includes('duplicate')) throw created.error

      const updated = await adminClient.storage.updateBucket(name, { public: false, ...options })
      if (updated.error) throw updated.error
    })().catch(error => {
      privateBuckets.delete(name)
      throw error
    })
    privateBuckets.set(name, ready)
  }

  return ready
}

/** Run at start-up: buckets made public by older versions stop serving files to anyone with the link. */
export async function lockExistingBuckets(names: string[]) {
  for (const name of names) {
    const { error } = await adminClient.storage.updateBucket(name, { public: false })
    if (error && !/not found/i.test(error.message ?? '')) {
      console.warn('[files] could not make bucket private', { name, error: error.message })
    }
  }
}

/** Saves a file under the project and returns the path to keep in the database. */
export async function storeFile(projectId: string, folder: string, file: { buffer?: Uint8Array; originalname?: string; mimetype?: string }) {
  if (!file.buffer) {
    throw new Error('Uploaded file has no content.')
  }

  await ensureBucket()
  const extension = path.extname(file.originalname ?? '').toLowerCase()
  const storedName = `${randomUUID()}${extension}`
  const storagePath = `${projectId}/${folder}/${storedName}`
  const { error } = await adminClient.storage.from(BUCKET).upload(storagePath, file.buffer, {
    contentType: file.mimetype || 'application/octet-stream',
    upsert: false,
  })
  if (error) {
    throw error
  }

  return { storagePath, storedName }
}

/** Best effort: a file that cannot be removed should not fail the request that no longer needs it. */
export async function removeFile(storagePath: string | null | undefined) {
  if (!storagePath) return
  try {
    await adminClient.storage.from(BUCKET).remove([storagePath])
  } catch (error) {
    console.warn('[files] remove failed', { storagePath, error: error instanceof Error ? error.message : error })
  }
}

/** Signed links for many paths at once. A path with no file behind it (for example an old local upload) gets none. */
export async function signedFileUrls(storagePaths: Array<string | null | undefined>, bucket: string = BUCKET): Promise<FileUrls> {
  const urls: FileUrls = new Map()
  const paths = [...new Set(storagePaths.filter((value): value is string => Boolean(value)))]
  if (paths.length === 0) return urls

  const { data, error } = await adminClient.storage.from(bucket).createSignedUrls(paths, LINK_SECONDS)
  if (error) {
    console.warn('[files] signing failed', { error: error.message })
    return urls
  }

  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) urls.set(item.path, item.signedUrl)
  }
  return urls
}
