import type { NextFunction, Request, Response } from 'express'
import cors from 'cors'
import { env, isProduction } from '../utils/env'
import { HttpError } from '../utils/httpError'

function parseAllowedOrigins(): Set<string> {
  const raw = env.clientOrigin || ''
  const origins = raw
    .split(',')
    .map(origin => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)

  if (!isProduction()) {
    origins.push('http://localhost:5173', 'http://localhost:4173', 'http://127.0.0.1:5173', 'http://127.0.0.1:4173')
  }

  return new Set(origins)
}

export function buildCorsOptions(): NonNullable<Parameters<typeof cors>[0]> {
  const allowedOrigins = parseAllowedOrigins()

  return {
    credentials: true,
    origin(requestOrigin, callback) {
      if (!requestOrigin) {
        callback(null, true)
        return
      }
      const normalized = requestOrigin.trim().replace(/\/+$/, '')
      if (allowedOrigins.has(normalized) || (!isProduction() && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized))) {
        callback(null, true)
        return
      }
      callback(new HttpError(403, `Origin ${requestOrigin} is not allowed by CORS policy.`))
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Idempotency-Key', 'X-Requested-With'],
  }
}

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com https://api.mapbox.com https://*.tiles.mapbox.com https://*.supabase.co",
  "connect-src 'self' https://api.mapbox.com https://events.mapbox.com https://*.tiles.mapbox.com https://nominatim.openstreetmap.org https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com https://*.supabase.co wss: ws:",
  "font-src 'self' data:",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
].join('; ')

export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()')
  res.setHeader('Content-Security-Policy', CSP_HEADER)

  if (isProduction()) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }

  next()
}
