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
  // 32 random bytes, base64. Encrypts private columns (see utils/fieldEncryption.ts). Losing it loses that data.
  dataEncryptionKey: runtimeProcess.env.DATA_ENCRYPTION_KEY,
  clientOrigin: runtimeProcess.env.CLIENT_ORIGIN ?? 'http://localhost:5173',
  webauthnRpName: runtimeProcess.env.WEBAUTHN_RP_NAME?.trim() || 'ProdSync',
  webauthnRpId:
    runtimeProcess.env.WEBAUTHN_RP_ID?.trim() ||
    ((runtimeProcess.env.NODE_ENV ?? 'development') === 'production' ? 'prodsync.in' : 'localhost'),
  webauthnOrigins: [
    ...new Set(
      [
        ...(runtimeProcess.env.WEBAUTHN_ORIGIN ?? '')
          .split(',')
          .map(origin => origin.trim().replace(/\/+$/, ''))
          .filter(Boolean),
        'https://www.prodsync.in',
        'https://prodsync.in',
        ...((runtimeProcess.env.NODE_ENV ?? 'development') === 'production'
          ? []
          : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173']),
      ],
    ),
  ],
  redisUrl: normalizeRedisUrl(runtimeProcess.env.REDIS_URL),
  geminiApiKey: runtimeProcess.env.GEMINI_API_KEY ?? '',
  // Enterprise accounts: these emails can create any number of projects. Everyone else is on the Free plan.
  projectLimitExemptEmails: new Set((runtimeProcess.env.PROJECT_LIMIT_EXEMPT_EMAILS ?? '').split(',').map(email => email.trim().toLowerCase()).filter(Boolean)),
  // Tried in order; when one hits its rate limit or is overloaded the assistant moves on to the next.
  // GEMINI_MODEL (if set) goes first. gemini-3.5-flash is left out: it shares gemini-3.6-flash's quota.
  geminiModels: [...new Set([
    runtimeProcess.env.GEMINI_MODEL,
    ...(runtimeProcess.env.GEMINI_MODELS || 'gemini-3.6-flash,gemini-3.7-flash,gemini-3.8-flash,gemini-3.1-flash-lite').split(','),
  ].map(model => model?.trim()).filter((model): model is string => Boolean(model)))],
  mapboxAccessToken: runtimeProcess.env.MAPBOX_TOKEN ?? runtimeProcess.env.MAPBOX_ACCESS_TOKEN ?? '',
  mapboxStyleUrl: runtimeProcess.env.MAPBOX_STYLE_URL ?? '',
  mapboxStaticStyleOwner: runtimeProcess.env.MAPBOX_STATIC_STYLE_OWNER ?? 'mapbox',
  mapboxStaticStyleId: runtimeProcess.env.MAPBOX_STATIC_STYLE_ID ?? 'streets-v12',
  mapboxDailyLimit: Math.max(1, Number(runtimeProcess.env.MAPBOX_DAILY_LIMIT ?? 1500)),
  mapboxMonthlyLimit: Math.min(50_000, Math.max(1, Number(runtimeProcess.env.MAPBOX_MONTHLY_LIMIT ?? 50_000))),
  mapboxSafeLimit: Math.min(
    50_000,
    Math.max(
      1,
      Number(
        runtimeProcess.env.MAPBOX_SAFE_LIMIT ??
          Math.floor(
            Math.min(50_000, Number(runtimeProcess.env.MAPBOX_MONTHLY_LIMIT ?? 50_000)) *
              Math.min(1, Math.max(0.1, Number(runtimeProcess.env.MAPBOX_SAFE_LIMIT_PCT ?? 0.9))),
          ),
      ),
    ),
  ),
  osmUserAgent: runtimeProcess.env.OSM_USER_AGENT ?? 'ProdSync/1.0 (+https://prodsync.app; contact: support@prodsync.app)',
  osmGeocoderBaseUrl: (runtimeProcess.env.OSM_GEOCODER_BASE_URL ?? 'https://nominatim.openstreetmap.org').replace(/\/+$/, ''),
  overpassApiUrl: runtimeProcess.env.OVERPASS_API_URL ?? 'https://overpass-api.de/api/interpreter',
  transportTrackingIntervalMs: Math.max(5_000, Number(runtimeProcess.env.TRANSPORT_TRACKING_INTERVAL_MS ?? 10_000)),
  transportTrackingMinDistanceMeters: Math.max(10, Number(runtimeProcess.env.TRANSPORT_TRACKING_MIN_DISTANCE_METERS ?? 20)),
}

export function isProduction() {
  return env.nodeEnv === 'production'
}
