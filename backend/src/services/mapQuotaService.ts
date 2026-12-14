import { adminClient } from '../config/supabaseClient'
import { emitFinanceEvent } from '../realtime/socket'
import { env } from '../utils/env'
import { runtimeProcess } from '../utils/runtime'
import { getCacheString, incrementCacheCounter } from './cache.service'

export const MAPBOX_SERVICE_KEYS = [
  'mapbox_web_loads',
  'mapbox_static_images',
  'mapbox_search_box',
  'mapbox_geocoding',
  'mapbox_directions',
] as const

export type MapboxServiceKey = (typeof MAPBOX_SERVICE_KEYS)[number]

export interface QuotaCheckResult {
  serviceKey: MapboxServiceKey
  allowed: boolean
  engine: 'mapbox' | 'osm'
  fallbackEngine: 'osm' | null
  requestCount: number
  monthlyLimit: number
  safeLimit: number
  remaining: number
  usagePct: number
  circuitOpen: boolean
  trippedAt: string | null
}

const alertedCycles = new Set<string>()
const inMemoryServiceCounts = new Map<string, number>()

export function currentUtcPeriodYm(now = new Date()) {
  return now.toISOString().slice(0, 7)
}

function secondsUntilEndOfUtcMonth(now = new Date()) {
  const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0)
  return Math.max(1, Math.ceil((nextMonth - now.getTime()) / 1000))
}

function hasConfiguredMapboxToken() {
  const token = runtimeProcess.env.MAPBOX_TOKEN ?? runtimeProcess.env.MAPBOX_ACCESS_TOKEN ?? env.mapboxAccessToken
  return typeof token === 'string' && token.trim().length > 0
}

function computeUsagePct(requestCount: number, monthlyLimit: number) {
  if (monthlyLimit <= 0) return 100
  return Number(((requestCount / monthlyLimit) * 100).toFixed(2))
}

function notifyCircuitTrippedOnce(
  serviceKey: MapboxServiceKey,
  periodYm: string,
  usagePct: number,
  projectId?: string,
) {
  const alertKey = `${serviceKey}:${periodYm}`
  if (alertedCycles.has(alertKey)) return
  alertedCycles.add(alertKey)
  console.warn('[mapbox][quota-circuit-open]', {
    serviceKey,
    periodYm,
    usagePct,
    fallbackEngine: 'osm',
  })
  if (projectId) {
    emitFinanceEvent(projectId, 'mapbox_quota_circuit_open', {
      serviceKey,
      periodYm,
      usagePct,
      fallbackEngine: 'osm',
    })
  }
}

async function consumeInFallbackStore(
  serviceKey: MapboxServiceKey,
  periodYm: string,
  amount: number,
  monthlyLimit: number,
  safeLimit: number,
  projectId?: string,
): Promise<QuotaCheckResult> {
  const key = `mapbox:quota:${serviceKey}:${periodYm}`
  const safeInc = Math.max(0, Math.floor(amount))
  let current = inMemoryServiceCounts.get(key) ?? 0
  try {
    const cachedVal = await getCacheString(key)
    if (cachedVal != null) {
      current = Math.max(current, Number(cachedVal) || 0)
    }
  } catch {
    // Non-fatal fallback
  }

  if (current >= safeLimit || current + safeInc > safeLimit) {
    const usagePct = computeUsagePct(current, monthlyLimit)
    notifyCircuitTrippedOnce(serviceKey, periodYm, usagePct, projectId)
    return {
      serviceKey,
      allowed: false,
      engine: 'osm',
      fallbackEngine: 'osm',
      requestCount: current,
      monthlyLimit,
      safeLimit,
      remaining: 0,
      usagePct,
      circuitOpen: true,
      trippedAt: new Date().toISOString(),
    }
  }

  let nextCount = current + safeInc
  if (safeInc > 0) {
    try {
      for (let i = 0; i < safeInc; i++) {
        const incremented = await incrementCacheCounter(key, secondsUntilEndOfUtcMonth())
        if (typeof incremented === 'number' && Number.isFinite(incremented)) {
          nextCount = Math.max(nextCount, incremented)
        }
      }
    } catch {
      // Keep local counter
    }
    inMemoryServiceCounts.set(key, nextCount)
  }

  const circuitOpen = nextCount >= safeLimit
  const usagePct = computeUsagePct(nextCount, monthlyLimit)
  if (circuitOpen) {
    notifyCircuitTrippedOnce(serviceKey, periodYm, usagePct, projectId)
  }

  return {
    serviceKey,
    allowed: true,
    engine: 'mapbox',
    fallbackEngine: null,
    requestCount: nextCount,
    monthlyLimit,
    safeLimit,
    remaining: Math.max(0, safeLimit - nextCount),
    usagePct,
    circuitOpen,
    trippedAt: circuitOpen ? new Date().toISOString() : null,
  }
}

export async function checkAndConsumeQuota(
  serviceKey: MapboxServiceKey,
  amount = 1,
  options?: { projectId?: string },
): Promise<QuotaCheckResult> {
  const monthlyLimit = env.mapboxMonthlyLimit
  const safeLimit = env.mapboxSafeLimit
  const periodYm = currentUtcPeriodYm()

  if (!hasConfiguredMapboxToken()) {
    return {
      serviceKey,
      allowed: false,
      engine: 'osm',
      fallbackEngine: 'osm',
      requestCount: 0,
      monthlyLimit,
      safeLimit,
      remaining: 0,
      usagePct: 0,
      circuitOpen: true,
      trippedAt: null,
    }
  }

  try {
    const { data, error } = await adminClient.rpc('consume_mapbox_quota', {
      p_provider: serviceKey,
      p_period_ym: periodYm,
      p_amount: Math.max(0, Math.floor(amount)),
      p_monthly_limit: monthlyLimit,
      p_safe_limit: safeLimit,
    })

    if (!error && Array.isArray(data) && data.length > 0) {
      const row = data[0] as {
        allowed: boolean
        request_count: number | string
        monthly_limit: number | string
        safe_limit: number | string
        circuit_open: boolean
        tripped_at: string | null
      }
      const requestCount = Number(row.request_count ?? 0)
      const resolvedMonthly = Number(row.monthly_limit ?? monthlyLimit)
      const resolvedSafe = Number(row.safe_limit ?? safeLimit)
      const allowed = Boolean(row.allowed)
      const circuitOpen = Boolean(row.circuit_open)
      const usagePct = computeUsagePct(requestCount, resolvedMonthly)

      if (!allowed || circuitOpen) {
        notifyCircuitTrippedOnce(serviceKey, periodYm, usagePct, options?.projectId)
      }

      return {
        serviceKey,
        allowed,
        engine: allowed ? 'mapbox' : 'osm',
        fallbackEngine: allowed ? null : 'osm',
        requestCount,
        monthlyLimit: resolvedMonthly,
        safeLimit: resolvedSafe,
        remaining: allowed ? Math.max(0, resolvedSafe - requestCount) : 0,
        usagePct,
        circuitOpen,
        trippedAt: row.tripped_at ?? null,
      }
    }
  } catch {
    // Fallback below when migration 035 RPC is not yet present in DB
  }

  return consumeInFallbackStore(
    serviceKey,
    periodYm,
    amount,
    monthlyLimit,
    safeLimit,
    options?.projectId,
  )
}

export async function getQuotaStatusSummary(): Promise<{
  periodYm: string
  monthlyLimit: number
  safeLimit: number
  meters: QuotaCheckResult[]
}> {
  const periodYm = currentUtcPeriodYm()
  const monthlyLimit = env.mapboxMonthlyLimit
  const safeLimit = env.mapboxSafeLimit

  try {
    const { data, error } = await adminClient
      .from('api_quota_usage')
      .select('provider, request_count, monthly_limit, safe_limit, circuit_open, tripped_at')
      .eq('period_ym', periodYm)
      .in('provider', [...MAPBOX_SERVICE_KEYS])

    if (!error && Array.isArray(data)) {
      const byProvider = new Map(
        data.map(row => [String((row as { provider: string }).provider), row as {
          provider: string
          request_count: number | string
          monthly_limit: number | string
          safe_limit: number | string
          circuit_open: boolean
          tripped_at: string | null
        }]),
      )

      const meters = MAPBOX_SERVICE_KEYS.map(serviceKey => {
        const row = byProvider.get(serviceKey)
        const requestCount = Number(row?.request_count ?? 0)
        const resolvedMonthly = Number(row?.monthly_limit ?? monthlyLimit)
        const resolvedSafe = Number(row?.safe_limit ?? safeLimit)
        const circuitOpen = Boolean(row?.circuit_open) || requestCount >= resolvedSafe
        return {
          serviceKey,
          allowed: !circuitOpen && hasConfiguredMapboxToken(),
          engine: (!circuitOpen && hasConfiguredMapboxToken() ? 'mapbox' : 'osm') as 'mapbox' | 'osm',
          fallbackEngine: (circuitOpen || !hasConfiguredMapboxToken() ? 'osm' : null) as 'osm' | null,
          requestCount,
          monthlyLimit: resolvedMonthly,
          safeLimit: resolvedSafe,
          remaining: circuitOpen ? 0 : Math.max(0, resolvedSafe - requestCount),
          usagePct: computeUsagePct(requestCount, resolvedMonthly),
          circuitOpen,
          trippedAt: row?.tripped_at ?? null,
        }
      })

      return { periodYm, monthlyLimit, safeLimit, meters }
    }
  } catch {
    // Fallback to reading 0-increment status from cache/memory store
  }

  const meters = await Promise.all(
    MAPBOX_SERVICE_KEYS.map(serviceKey =>
      consumeInFallbackStore(serviceKey, periodYm, 0, monthlyLimit, safeLimit),
    ),
  )
  return { periodYm, monthlyLimit, safeLimit, meters }
}
