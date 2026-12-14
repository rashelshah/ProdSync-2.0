import { adminClient } from '../config/supabaseClient'
import { env } from '../utils/env'
import { runtimeProcess } from '../utils/runtime'
import { getCacheString, incrementCacheCounter } from './cache.service'

export type MapboxMode = 'normal' | 'restricted' | 'disabled'
export type MapProvider = 'mapbox' | 'osm'
export type MapProviderRole = 'ADMIN' | 'PRODUCER' | 'CAPTAIN' | 'DRIVER' | 'MEMBER'

export interface MapboxUsageState {
  dailyCount: number
  monthlyCount: number
  dailyUsagePercent: number
  monthlyUsagePercent: number
  usagePercent: number
  enabled: boolean
  circuitOpen: boolean
  mapEngineOverride: 'osm' | null
  mode: MapboxMode
  reason?: string
}

export const LIMITS = {
  SAFE: 70,
  CIRCUIT_OPEN: 85,
  WARNING: 85,
  CRITICAL: 100,
} as const

function currentPeriodYm() {
  return new Date().toISOString().slice(0, 7)
}

function dailyUsageKey() {
  return `mapbox:daily_count:${new Date().toISOString().slice(0, 10)}`
}

function monthlyUsageKey() {
  return `mapbox:monthly_count:${currentPeriodYm()}`
}

function secondsUntilEndOfDay() {
  const now = new Date()
  const end = new Date(now)
  end.setHours(23, 59, 59, 999)
  return Math.max(1, Math.ceil((end.getTime() - now.getTime()) / 1000))
}

function secondsUntilEndOfMonth() {
  const now = new Date()
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  return Math.max(1, Math.ceil((end.getTime() - now.getTime()) / 1000))
}

export function getMapboxToken() {
  const token = runtimeProcess.env.MAPBOX_TOKEN ?? runtimeProcess.env.MAPBOX_ACCESS_TOKEN ?? env.mapboxAccessToken
  return typeof token === 'string' ? token : ''
}

export function hasMapboxToken() {
  const token = runtimeProcess.env.MAPBOX_TOKEN ?? runtimeProcess.env.MAPBOX_ACCESS_TOKEN ?? env.mapboxAccessToken
  return typeof token === 'string' && token.trim().length > 0
}

function calculateUsagePercent(dailyCount: number, monthlyCount: number, monthlyLimit = env.mapboxMonthlyLimit) {
  const dailyUsagePercent = env.mapboxDailyLimit > 0 ? (dailyCount / env.mapboxDailyLimit) * 100 : 0
  const monthlyUsagePercent = monthlyLimit > 0 ? (monthlyCount / monthlyLimit) * 100 : 0
  return {
    dailyUsagePercent,
    monthlyUsagePercent,
    usagePercent: Math.max(dailyUsagePercent, monthlyUsagePercent),
  }
}

let lastLoggedMode: MapboxMode | null = null

function logModeTransition(mode: MapboxMode) {
  if (lastLoggedMode === mode) {
    return
  }
  if (mode === 'restricted') {
    console.warn('Mapbox -> Restricted mode')
  }
  if (mode === 'disabled') {
    console.warn('Mapbox -> Circuit breaker open (85%+ quota or disabled), switching to OSM')
  }
  lastLoggedMode = mode
}

async function readDbMonthlyQuota(): Promise<{ count: number; limit: number; circuitOpen: boolean } | null> {
  try {
    const period = currentPeriodYm()
    const { data, error } = await adminClient
      .from('api_quota_usage')
      .select('request_count, monthly_limit, circuit_open')
      .eq('provider', 'mapbox')
      .eq('period_ym', period)
      .maybeSingle()

    if (error || !data) return null
    return {
      count: Number((data as { request_count?: number }).request_count ?? 0),
      limit: Number((data as { monthly_limit?: number }).monthly_limit ?? env.mapboxMonthlyLimit),
      circuitOpen: Boolean((data as { circuit_open?: boolean }).circuit_open),
    }
  } catch {
    return null
  }
}

export async function getMapboxUsageState(): Promise<MapboxUsageState> {
  if (!hasMapboxToken()) {
    logModeTransition('disabled')
    return {
      dailyCount: 0,
      monthlyCount: 0,
      dailyUsagePercent: 0,
      monthlyUsagePercent: 0,
      usagePercent: 0,
      enabled: false,
      circuitOpen: true,
      mapEngineOverride: 'osm',
      mode: 'disabled',
      reason: 'No token',
    }
  }

  const [dailyResult, monthlyResult, dbQuota] = await Promise.all([
    getCacheString(dailyUsageKey()).catch(() => null),
    getCacheString(monthlyUsageKey()).catch(() => null),
    readDbMonthlyQuota(),
  ])

  const dailyCount = Number(dailyResult ?? 0)
  const monthlyCount = Math.max(Number(monthlyResult ?? 0), dbQuota?.count ?? 0)
  const monthlyLimit = dbQuota?.limit ?? env.mapboxMonthlyLimit
  const percentages = calculateUsagePercent(dailyCount, monthlyCount, monthlyLimit)

  if (dbQuota?.circuitOpen || percentages.usagePercent >= LIMITS.CIRCUIT_OPEN) {
    logModeTransition('disabled')
    return {
      dailyCount,
      monthlyCount,
      ...percentages,
      enabled: false,
      circuitOpen: true,
      mapEngineOverride: 'osm',
      mode: 'disabled',
      reason: 'Monthly quota circuit breaker tripped (>=85%)',
    }
  }

  if (percentages.usagePercent < LIMITS.SAFE) {
    logModeTransition('normal')
    return {
      dailyCount,
      monthlyCount,
      ...percentages,
      enabled: true,
      circuitOpen: false,
      mapEngineOverride: null,
      mode: 'normal',
    }
  }

  logModeTransition('restricted')
  return {
    dailyCount,
    monthlyCount,
    ...percentages,
    enabled: true,
    circuitOpen: false,
    mapEngineOverride: null,
    mode: 'restricted',
  }
}

export async function incrementMapboxUsage() {
  if (!hasMapboxToken()) {
    return
  }

  const [, monthlyRes] = await Promise.allSettled([
    incrementCacheCounter(dailyUsageKey(), secondsUntilEndOfDay()),
    incrementCacheCounter(monthlyUsageKey(), secondsUntilEndOfMonth()),
  ])

  const period = currentPeriodYm()
  const monthlyCount = monthlyRes.status === 'fulfilled' ? Number(monthlyRes.value ?? 1) : 1
  const monthlyLimit = env.mapboxMonthlyLimit || 200_000
  const circuitOpen = monthlyLimit > 0 && (monthlyCount / monthlyLimit) * 100 >= LIMITS.CIRCUIT_OPEN

  try {
    const existing = await readDbMonthlyQuota()
    const nextCount = Math.max((existing?.count ?? 0) + 1, monthlyCount)
    const shouldOpen = circuitOpen || (monthlyLimit > 0 && (nextCount / monthlyLimit) * 100 >= LIMITS.CIRCUIT_OPEN)
    await adminClient
      .from('api_quota_usage')
      .upsert(
        {
          provider: 'mapbox',
          period_ym: period,
          request_count: nextCount,
          monthly_limit: monthlyLimit,
          circuit_open: shouldOpen,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'provider,period_ym' },
      )
  } catch {
    // Non-fatal fallback when DB migration 034 has not been applied yet
  }
}

export function mapboxUsageSnapshot(state: MapboxUsageState) {
  return {
    dailyCount: state.dailyCount,
    monthlyCount: state.monthlyCount,
    dailyUsagePercent: Number(state.dailyUsagePercent.toFixed(2)),
    monthlyUsagePercent: Number(state.monthlyUsagePercent.toFixed(2)),
    usagePercent: Number(state.usagePercent.toFixed(2)),
    enabled: state.enabled,
    circuitOpen: state.circuitOpen,
    mapEngineOverride: state.mapEngineOverride,
    mode: state.mode,
    reason: state.reason ?? null,
  }
}

export function selectMapProvider(userRole: MapProviderRole, state: MapboxUsageState): MapProvider {
  if (userRole === 'DRIVER') {
    return 'osm'
  }
  if (!state.enabled || state.circuitOpen || state.mapEngineOverride === 'osm') {
    return 'osm'
  }
  if (state.mode === 'restricted') {
    return userRole === 'ADMIN' ? 'mapbox' : 'osm'
  }
  if (userRole === 'ADMIN' || userRole === 'PRODUCER') {
    return 'mapbox'
  }
  return 'osm'
}

export async function safeMapboxCall<T>(fn: () => Promise<T>) {
  try {
    return await fn()
  } catch (error) {
    console.warn('[mapbox] safe fallback', {
      error: error instanceof Error ? error.message : error,
    })
    return null
  }
}
