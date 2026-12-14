import { adminClient } from '../config/supabaseClient'
import { env } from '../utils/env'
import { runtimeProcess } from '../utils/runtime'
import { getCacheString, incrementCacheCounter } from './cache.service'
import { checkAndConsumeQuota, currentUtcPeriodYm, type MapboxServiceKey } from './mapQuotaService'

export type MapboxMode = 'normal' | 'restricted' | 'disabled'
export type MapProvider = 'mapbox' | 'osm'
export type MapProviderRole = 'ADMIN' | 'PRODUCER' | 'CAPTAIN' | 'DRIVER' | 'MEMBER'
export type { MapboxServiceKey }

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
  CIRCUIT_OPEN: 90,
  WARNING: 85,
  CRITICAL: 100,
} as const

function currentPeriodYm() {
  return currentUtcPeriodYm()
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
    console.warn('Mapbox -> Circuit breaker open (90% / 45K quota or disabled), switching to OSM')
  }
  lastLoggedMode = mode
}

async function readDbMonthlyQuota(serviceKey: MapboxServiceKey = 'mapbox_web_loads'): Promise<{ count: number; limit: number; safeLimit: number; circuitOpen: boolean } | null> {
  try {
    const period = currentPeriodYm()
    const { data, error } = await adminClient
      .from('api_quota_usage')
      .select('request_count, monthly_limit, safe_limit, circuit_open')
      .eq('provider', serviceKey)
      .eq('period_ym', period)
      .maybeSingle()

    if (error || !data) return null
    const typed = data as { request_count?: number; monthly_limit?: number; safe_limit?: number; circuit_open?: boolean }
    const limit = Math.min(50_000, Number(typed.monthly_limit ?? env.mapboxMonthlyLimit))
    const safeLimit = Math.min(limit, Number(typed.safe_limit ?? env.mapboxSafeLimit))
    return {
      count: Number(typed.request_count ?? 0),
      limit,
      safeLimit,
      circuitOpen: Boolean(typed.circuit_open) || Number(typed.request_count ?? 0) >= safeLimit,
    }
  } catch {
    return null
  }
}

export async function getMapboxUsageState(serviceKey: MapboxServiceKey = 'mapbox_web_loads'): Promise<MapboxUsageState> {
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

  const [dailyResult, monthlyResult, fallbackCounterResult, dbQuota] = await Promise.all([
    getCacheString(dailyUsageKey()).catch(() => null),
    getCacheString(monthlyUsageKey()).catch(() => null),
    getCacheString(`mapbox:quota:${serviceKey}:${currentPeriodYm()}`).catch(() => null),
    readDbMonthlyQuota(serviceKey),
  ])

  const dailyCount = Number(dailyResult ?? 0)
  const monthlyCount = Math.max(Number(monthlyResult ?? 0), Number(fallbackCounterResult ?? 0), dbQuota?.count ?? 0)
  const monthlyLimit = dbQuota?.limit ?? env.mapboxMonthlyLimit
  const safeLimit = dbQuota?.safeLimit ?? env.mapboxSafeLimit
  const percentages = calculateUsagePercent(dailyCount, monthlyCount, monthlyLimit)

  if (dbQuota?.circuitOpen || monthlyCount >= safeLimit || percentages.monthlyUsagePercent >= LIMITS.CIRCUIT_OPEN) {
    logModeTransition('disabled')
    return {
      dailyCount,
      monthlyCount,
      ...percentages,
      enabled: false,
      circuitOpen: true,
      mapEngineOverride: 'osm',
      mode: 'disabled',
      reason: 'Monthly quota circuit breaker tripped (>=90% / 45,000)',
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

export async function incrementMapboxUsage(serviceKey: MapboxServiceKey = 'mapbox_web_loads') {
  if (!hasMapboxToken()) {
    return
  }

  await Promise.allSettled([
    incrementCacheCounter(dailyUsageKey(), secondsUntilEndOfDay()),
    incrementCacheCounter(monthlyUsageKey(), secondsUntilEndOfMonth()),
    checkAndConsumeQuota(serviceKey, 1),
  ])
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
