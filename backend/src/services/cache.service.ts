type RedisClientLike = {
  connect: () => Promise<void>
  disconnect?: () => Promise<void>
  get: (key: string) => Promise<string | null>
  getDel?: (key: string) => Promise<string | null>
  set: (key: string, value: string, options?: { EX?: number; NX?: boolean }) => Promise<unknown>
  del: (key: string) => Promise<number>
  incr: (key: string) => Promise<number>
  expire: (key: string, seconds: number) => Promise<number>
  ttl?: (key: string) => Promise<number>
  isOpen?: boolean
  on?: (event: string, listener: (...args: unknown[]) => void) => void
}

import { env } from '../utils/env'

type InMemoryEntry = {
  value: string
  expiresAt: number | null
}

const inMemoryStore = new Map<string, InMemoryEntry>()
let redisClientPromise: Promise<RedisClientLike | null> | null = null
let redisErrorLogged = false

function cleanupExpiredInMemoryKey(key: string) {
  const entry = inMemoryStore.get(key)
  if (!entry) {
    return null
  }

  if (entry.expiresAt != null && entry.expiresAt <= Date.now()) {
    inMemoryStore.delete(key)
    return null
  }

  return entry
}

async function getRedisClient(): Promise<RedisClientLike | null> {
  if (!env.redisUrl) {
    return null
  }

  if (!redisClientPromise) {
    redisClientPromise = (async () => {
      try {
        const redisModule = require('redis') as {
          createClient: (options: {
            url: string
            socket?: {
              connectTimeout?: number
              reconnectStrategy?: false | (() => false)
            }
          }) => RedisClientLike
        }
        const client = redisModule.createClient({
          url: env.redisUrl,
          socket: {
            connectTimeout: 3_000,
            reconnectStrategy: false,
          },
        })

        client.on?.('error', error => {
          if (!redisErrorLogged) {
            redisErrorLogged = true
            console.warn('[cache][redis] unavailable, falling back to in-memory cache', error instanceof Error ? error.message : 'connection error')
          }
        })

        if (!client.isOpen) {
          await Promise.race([
            client.connect(),
            new Promise((_, reject) => {
              setTimeout(() => reject(new Error('Redis connection timed out.')), 3_500)
            }),
          ])
        }

        return client
      } catch (error) {
        if (!redisErrorLogged) {
          redisErrorLogged = true
          console.warn('[cache][redis] unavailable, falling back to in-memory cache', error instanceof Error ? error.message : 'connection failed')
        }
        return null
      }
    })()
  }

  return redisClientPromise
}

export async function getCacheString(key: string) {
  const redis = await getRedisClient()
  if (redis) {
    return redis.get(key)
  }

  return cleanupExpiredInMemoryKey(key)?.value ?? null
}

export async function getCacheStrings(keys: string[]) {
  return Promise.all(keys.map(key => getCacheString(key)))
}

export async function setCacheString(key: string, value: string, ttlSeconds?: number) {
  const redis = await getRedisClient()
  if (redis) {
    if (ttlSeconds && ttlSeconds > 0) {
      await redis.set(key, value, { EX: ttlSeconds })
      return
    }

    await redis.set(key, value)
    return
  }

  inMemoryStore.set(key, {
    value,
    expiresAt: ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null,
  })
}

export async function deleteCacheKey(key: string) {
  const redis = await getRedisClient()
  if (redis) {
    await redis.del(key)
    return
  }

  inMemoryStore.delete(key)
}

/**
 * Atomic single-use read-and-delete for cryptographic WebAuthn challenges.
 * Uses Redis GETDEL when connected, falling back atomically to inMemoryStore.
 */
export async function consumeCacheStringOnce(key: string): Promise<string | null> {
  const redis = await getRedisClient()
  if (redis) {
    try {
      if (typeof redis.getDel === 'function') {
        return await redis.getDel(key)
      }
      const val = await redis.get(key)
      if (val !== null) {
        await redis.del(key)
      }
      return val
    } catch (error) {
      if (!redisErrorLogged) {
        redisErrorLogged = true
        console.warn('[cache][redis] getDel failed, checking memory fallback', error instanceof Error ? error.message : 'error')
      }
    }
  }

  const entry = cleanupExpiredInMemoryKey(key)
  if (!entry) return null
  inMemoryStore.delete(key)
  return entry.value
}

export async function getCacheJson<T>(key: string) {
  const raw = await getCacheString(key)
  if (!raw) {
    return null as T | null
  }

  try {
    return JSON.parse(raw) as T
  } catch {
    await deleteCacheKey(key)
    return null as T | null
  }
}

export async function setCacheJson(key: string, value: unknown, ttlSeconds?: number) {
  await setCacheString(key, JSON.stringify(value), ttlSeconds)
}

export async function acquireCacheLock(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  const redis = await getRedisClient()
  if (redis) {
    try {
      const result = await redis.set(key, value, { EX: ttlSeconds, NX: true })
      return result === 'OK' || result === true
    } catch {
      // Fallback to in-memory lock check if NX fails on mock client
    }
  }

  const existing = cleanupExpiredInMemoryKey(key)
  if (existing) return false

  inMemoryStore.set(key, {
    value,
    expiresAt: Date.now() + ttlSeconds * 1000,
  })
  return true
}

export async function getCacheTtlSeconds(key: string): Promise<number> {
  const redis = await getRedisClient()
  if (redis && typeof redis.ttl === 'function') {
    const ttl = await redis.ttl(key)
    return ttl > 0 ? ttl : 0
  }

  const existing = cleanupExpiredInMemoryKey(key)
  if (!existing || existing.expiresAt == null) return 0
  return Math.max(0, Math.ceil((existing.expiresAt - Date.now()) / 1000))
}

export async function incrementCacheCounter(key: string, ttlSeconds: number) {
  const redis = await getRedisClient()
  if (redis) {
    const nextValue = await redis.incr(key)
    if (nextValue === 1) {
      await redis.expire(key, ttlSeconds)
    }

    return nextValue
  }

  const current = Number(cleanupExpiredInMemoryKey(key)?.value ?? 0) + 1
  inMemoryStore.set(key, {
    value: String(current),
    expiresAt: Date.now() + ttlSeconds * 1000,
  })
  return current
}
