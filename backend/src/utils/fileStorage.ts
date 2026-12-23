import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { adminClient } from '../config/supabaseClient'
import { detectMagicSignature } from './fileValidation'
import { deleteCacheKey, getCacheString, setCacheString } from '../services/cache.service'

/**
 * Uploaded receipts, photos and invoices live in one private Supabase Storage bucket, not on the
 * server's disk (which is wiped on every deploy). Files are only reachable through short-lived signed links
 * that the API hands out to people who may see the record.
 */
const BUCKET = 'prodsync-private-files'
const LINK_SECONDS = 60 * 60
// Strictly shorter than LINK_SECONDS (60m) so cached URLs stay identical across navigations
// (enabling browser HTTP/memory cache) without ever returning an expired signature.
const SIGNED_URL_CACHE_TTL_SECONDS = 40 * 60

function signedUrlCacheKey(bucket: string, storagePath: string) {
  return `signed-url:${bucket}:${storagePath}`
}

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

const CONTENT_TYPES: Record<string, string> = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', pdf: 'application/pdf' }

/** Saves a file under the project and returns the path to keep in the database. */
export async function storeFile(projectId: string, folder: string, file: { buffer?: Uint8Array; originalname?: string; mimetype?: string }) {
  if (!file.buffer) {
    throw new Error('Uploaded file has no content.')
  }

  await ensureBucket()
  // Storage refuses paths with characters such as # or Hindi letters.
  const extension = /^\.[a-z0-9]{1,10}$/.exec(path.extname(file.originalname ?? '').toLowerCase())?.[0] ?? ''
  const storedName = `${randomUUID()}${extension}`
  const storagePath = `${projectId}/${folder}/${storedName}`
  const { error } = await adminClient.storage.from(BUCKET).upload(storagePath, file.buffer, {
    // What the file is, where that can be told, rather than what the sender calls it.
    contentType: CONTENT_TYPES[detectMagicSignature(file.buffer)] ?? (file.mimetype || 'application/octet-stream'),
    upsert: false,
  })
  if (error) {
    throw error
  }

  return { storagePath, storedName }
}

/** Saves a file at an explicit storage path inside the private bucket (used for upload staging). */
export async function storeFileAtPath(
  storagePath: string,
  file: { buffer?: Uint8Array; mimetype?: string },
) {
  if (!file.buffer) {
    throw new Error('Uploaded file has no content.')
  }
  await ensureBucket()
  const { error } = await adminClient.storage.from(BUCKET).upload(storagePath, file.buffer, {
    contentType: file.mimetype || 'application/octet-stream',
    upsert: true,
  })
  if (error) {
    throw error
  }
  return storagePath
}

/** Moves an object inside the private bucket (staging -> permanent script path). */
export async function moveStoredFile(fromPath: string, toPath: string) {
  await ensureBucket()
  const { error } = await adminClient.storage.from(BUCKET).move(fromPath, toPath)
  if (error) {
    const copied = await adminClient.storage.from(BUCKET).copy(fromPath, toPath)
    if (copied.error) {
      throw copied.error
    }
    await removeFile(fromPath, BUCKET)
  }
  return toPath
}

/** Best effort: a file that cannot be removed should not fail the request that no longer needs it. */
export async function removeFile(storagePath: string | null | undefined, bucket: string = BUCKET) {
  if (!storagePath) return
  try {
    await Promise.all([
      adminClient.storage.from(bucket).remove([storagePath]),
      invalidateSignedFileUrls([storagePath], bucket),
    ])
  } catch (error) {
    console.warn('[files] remove failed', { storagePath, error: error instanceof Error ? error.message : error })
  }
}

export async function invalidateSignedFileUrls(
  storagePaths: Array<string | null | undefined>,
  bucket: string = BUCKET,
) {
  const paths = [...new Set(storagePaths.filter((value): value is string => Boolean(value)))]
  if (paths.length === 0) return
  await Promise.all(
    paths.map(storagePath => deleteCacheKey(signedUrlCacheKey(bucket, storagePath)).catch(() => undefined)),
  )
}

/**
 * Signed links for many paths at once, backed by Redis/in-memory cache (40m TTL < 60m expiry)
 * so department switches return identical signed URLs and hit browser cache with zero flash.
 */
export async function signedFileUrls(storagePaths: Array<string | null | undefined>, bucket: string = BUCKET): Promise<FileUrls> {
  const urls: FileUrls = new Map()
  const paths = [...new Set(storagePaths.filter((value): value is string => Boolean(value)))]
  if (paths.length === 0) return urls

  const cacheHits = await Promise.all(
    paths.map(async storagePath => {
      try {
        const cached = await getCacheString(signedUrlCacheKey(bucket, storagePath))
        return { storagePath, cached }
      } catch {
        return { storagePath, cached: null }
      }
    }),
  )

  const missingPaths: string[] = []
  for (const entry of cacheHits) {
    if (entry.cached) {
      urls.set(entry.storagePath, entry.cached)
    } else {
      missingPaths.push(entry.storagePath)
    }
  }

  if (missingPaths.length === 0) {
    return urls
  }

  const { data, error } = await adminClient.storage.from(bucket).createSignedUrls(missingPaths, LINK_SECONDS)
  if (error) {
    console.warn('[files] signing failed', { error: error.message })
    return urls
  }

  const cacheWrites: Array<Promise<void>> = []
  for (const item of data ?? []) {
    if (item.path && item.signedUrl && !item.error) {
      urls.set(item.path, item.signedUrl)
      cacheWrites.push(
        setCacheString(signedUrlCacheKey(bucket, item.path), item.signedUrl, SIGNED_URL_CACHE_TTL_SECONDS).catch(
          () => undefined,
        ),
      )
    }
  }
  await Promise.all(cacheWrites)
  return urls
}
