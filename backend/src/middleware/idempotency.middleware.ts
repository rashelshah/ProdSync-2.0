import { createHash } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { adminClient } from '../config/supabaseClient'

interface CachedIdempotencyRecord {
  requestHash: string
  status: number
  body: unknown
  expiresAt: number
}

const memoryIdempotencyStore = new Map<string, CachedIdempotencyRecord>()
const inFlightKeys = new Set<string>()

const cleanTimer = setInterval(() => {
  const now = Date.now()
  for (const [key, entry] of memoryIdempotencyStore.entries()) {
    if (entry.expiresAt <= now) memoryIdempotencyStore.delete(key)
  }
}, 5 * 60_000)
cleanTimer.unref?.()

function hashPayload(method: string, routeKey: string, body: unknown): string {
  const serialized = JSON.stringify({ method, routeKey, body: body ?? null })
  return createHash('sha256').update(serialized).digest('hex')
}

export function requireIdempotency(routeName?: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const rawKey = req.headers['idempotency-key'] ?? req.headers['x-idempotency-key']
    const idempotencyKey = typeof rawKey === 'string' ? rawKey.trim().slice(0, 128) : ''

    if (!idempotencyKey) {
      next()
      return
    }

    const userId = req.authUser?.id ?? 'anon'
    const projectId = String(req.params?.projectId ?? req.projectAccess?.projectId ?? '') || null
    const routeKey = routeName || `${req.method}:${req.baseUrl}${req.route?.path ?? req.path}`
    const compositeKey = `${userId}::${routeKey}::${idempotencyKey}`
    const requestHash = hashPayload(req.method, routeKey, req.body)

    if (inFlightKeys.has(compositeKey)) {
      res.status(409).json({
        error: 'This request is already being processed. Please wait.',
      })
      return
    }

    // Check DB table first, fall back to memory store cleanly
    const memHit = memoryIdempotencyStore.get(compositeKey)
    if (memHit && memHit.expiresAt > Date.now()) {
      if (memHit.requestHash !== requestHash) {
        res.status(409).json({ error: 'Idempotency-Key cannot be reused with a different request payload.' })
        return
      }
      res.setHeader('X-Idempotency-Replayed', 'true')
      res.status(memHit.status).json(memHit.body)
      return
    }

    try {
      const { data: existingRow } = await adminClient
        .from('api_idempotency_keys')
        .select('request_hash, response_status, response_body, expires_at')
        .eq('idempotency_key', idempotencyKey)
        .eq('user_id', userId)
        .eq('route_key', routeKey)
        .maybeSingle()

      if (existingRow) {
        const rec = existingRow as {
          request_hash: string
          response_status: number
          response_body: unknown
          expires_at: string
        }
        if (new Date(rec.expires_at).getTime() > Date.now()) {
          if (rec.request_hash !== requestHash) {
            res.status(409).json({ error: 'Idempotency-Key cannot be reused with a different request payload.' })
            return
          }
          res.setHeader('X-Idempotency-Replayed', 'true')
          res.status(rec.response_status).json(rec.response_body)
          return
        }
      }
    } catch {
      // Non-fatal if migration 034 is not yet applied
    }

    inFlightKeys.add(compositeKey)
    const originalJson = res.json.bind(res)
    let recorded = false

    res.json = ((body: unknown) => {
      if (!recorded && res.statusCode < 500) {
        recorded = true
        const status = res.statusCode || 200
        memoryIdempotencyStore.set(compositeKey, {
          requestHash,
          status,
          body,
          expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        })

        void Promise.resolve(
          adminClient.from('api_idempotency_keys').upsert(
            {
              idempotency_key: idempotencyKey,
              user_id: userId,
              project_id: projectId,
              route_key: routeKey,
              request_hash: requestHash,
              response_status: status,
              response_body: body ?? null,
              expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
            },
            { onConflict: 'idempotency_key,user_id,route_key' },
          ),
        ).catch(() => {
          // Best-effort persistence
        })
      }
      inFlightKeys.delete(compositeKey)
      return originalJson(body)
    }) as Response['json']

    res.on('close', () => {
      inFlightKeys.delete(compositeKey)
    })

    next()
  }
}
