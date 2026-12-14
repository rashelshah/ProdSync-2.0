import type { NextFunction, Request, Response } from 'express'

interface Bucket {
  count: number
  resetAt: number
}

interface RateLimiterOptions {
  windowMs: number
  max: number
  keyPrefix: string
  message?: string
  keyFn?: (req: Request) => string
}

const globalBuckets = new Map<string, Bucket>()

const sweepTimer = setInterval(() => {
  const now = Date.now()
  for (const [key, bucket] of globalBuckets.entries()) {
    if (bucket.resetAt <= now) {
      globalBuckets.delete(key)
    }
  }
}, 60_000)

// Allow Node process and test runners to exit without waiting for cleanup intervals.
sweepTimer.unref?.()

export function createRateLimiter({
  windowMs,
  max,
  keyPrefix,
  message = 'Too many requests. Please wait a moment and try again.',
  keyFn,
}: RateLimiterOptions) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now()
    const subject =
      keyFn?.(req) ??
      req.authUser?.id ??
      req.ip ??
      req.headers['x-forwarded-for']?.toString().split(',')[0]?.trim() ??
      'anon'

    const bucketKey = `${keyPrefix}:${subject}`
    const existing = globalBuckets.get(bucketKey)

    if (!existing || existing.resetAt <= now) {
      globalBuckets.set(bucketKey, { count: 1, resetAt: now + windowMs })
      res.setHeader('X-RateLimit-Limit', String(max))
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - 1)))
      next()
      return
    }

    if (existing.count >= max) {
      const retrySeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000))
      res.setHeader('Retry-After', String(retrySeconds))
      res.setHeader('X-RateLimit-Limit', String(max))
      res.setHeader('X-RateLimit-Remaining', '0')
      res.status(429).json({
        error: message,
        retryAfterSeconds: retrySeconds,
      })
      return
    }

    existing.count += 1
    res.setHeader('X-RateLimit-Limit', String(max))
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - existing.count)))
    next()
  }
}

export const authRateLimiter = createRateLimiter({
  keyPrefix: 'auth',
  windowMs: 60_000,
  max: 20,
  message: 'Too many authentication attempts. Please wait a minute and retry.',
})

export const inviteRateLimiter = createRateLimiter({
  keyPrefix: 'invite',
  windowMs: 60_000,
  max: 25,
  message: 'Too many project code lookups or join attempts. Please wait a minute.',
})

export const assistantRateLimiter = createRateLimiter({
  keyPrefix: 'assistant',
  windowMs: 60_000,
  max: 20,
  message: 'Assistant rate limit reached. Please pause briefly before sending more prompts.',
})

export const uploadRateLimiter = createRateLimiter({
  keyPrefix: 'upload',
  windowMs: 60_000,
  max: 45,
  message: 'Too many upload requests. Please slow down briefly.',
})
