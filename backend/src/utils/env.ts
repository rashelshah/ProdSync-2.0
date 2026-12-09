import { config } from 'dotenv'
import { runtimeProcess } from './runtime'

config()

function requireEnv(name: string) {
  const value = runtimeProcess.env[name]
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`)
  }

  return value
}

function normalizeRedisUrl(value?: string) {
  const trimmed = value?.trim() ?? ''
  const redisCliMatch = trimmed.match(/^redis-cli\s+-u\s+(.+)$/i)
  return redisCliMatch?.[1]?.trim() ?? trimmed
}

export const env = {
  nodeEnv: runtimeProcess.env.NODE_ENV ?? 'development',
  port: Number(runtimeProcess.env.PORT ?? 5000),
  jwtSecret: requireEnv('JWT_SECRET'),
  supabaseUrl: requireEnv('SUPABASE_URL'),
  supabaseAnonKey: requireEnv('SUPABASE_ANON_KEY'),
  supabaseServiceRoleKey: requireEnv('SUPABASE_SERVICE_ROLE_KEY'),
  clientOrigin: runtimeProcess.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  redisUrl: normalizeRedisUrl(runtimeProcess.env.REDIS_URL),
  geminiApiKey: runtimeProcess.env.GEMINI_API_KEY ?? '',
  geminiModel: runtimeProcess.env.GEMINI_MODEL || 'gemini-3.5-flash',
  mapboxAccessToken: runtimeProcess.env.MAPBOX_TOKEN ?? runtimeProcess.env.MAPBOX_ACCESS_TOKEN ?? '',
  mapboxStyleUrl: runtimeProcess.env.MAPBOX_STYLE_URL ?? '',
  mapboxStaticStyleOwner: runtimeProcess.env.MAPBOX_STATIC_STYLE_OWNER ?? 'mapbox',
  mapboxStaticStyleId: runtimeProcess.env.MAPBOX_STATIC_STYLE_ID ?? 'streets-v12',
  mapboxDailyLimit: Math.max(1, Number(runtimeProcess.env.MAPBOX_DAILY_LIMIT ?? 1500)),
  mapboxMonthlyLimit: Math.max(1, Number(runtimeProcess.env.MAPBOX_MONTHLY_LIMIT ?? 30000)),
  transportTrackingIntervalMs: Math.max(5_000, Number(runtimeProcess.env.TRANSPORT_TRACKING_INTERVAL_MS ?? 10_000)),
  transportTrackingMinDistanceMeters: Math.max(10, Number(runtimeProcess.env.TRANSPORT_TRACKING_MIN_DISTANCE_METERS ?? 20)),
}

export function isProduction() {
  return env.nodeEnv === 'production'
}
