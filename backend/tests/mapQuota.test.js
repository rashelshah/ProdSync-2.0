const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

test('per-service 45K (90%) circuit breaker trips independently and fails over to OSM', async () => {
  const SRC = path.join(__dirname, '..', 'src')
  Object.assign(process.env, {
    JWT_SECRET: 'test',
    SUPABASE_URL: 'http://localhost:9',
    SUPABASE_ANON_KEY: 'test',
    SUPABASE_SERVICE_ROLE_KEY: 'test',
    REDIS_URL: '',
    MAPBOX_TOKEN: 'pk.test_45k_guard_token',
    MAPBOX_MONTHLY_LIMIT: '50000',
    MAPBOX_SAFE_LIMIT: '45000',
  })

  require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })

  const quotaRows = new Map()
  const fakeAdminClient = {
    rpc: async (fnName, params) => {
      if (fnName !== 'consume_mapbox_quota') return { data: null, error: { message: 'unknown rpc' } }
      const key = `${params.p_provider}:${params.p_period_ym}`
      const existing = quotaRows.get(key) ?? {
        provider: params.p_provider,
        period_ym: params.p_period_ym,
        request_count: 0,
        monthly_limit: params.p_monthly_limit,
        safe_limit: params.p_safe_limit,
        circuit_open: false,
        tripped_at: null,
      }

      const inc = Number(params.p_amount ?? 1)
      if (existing.circuit_open || existing.request_count >= existing.safe_limit || existing.request_count + inc > existing.safe_limit) {
        existing.circuit_open = true
        existing.tripped_at = existing.tripped_at ?? new Date().toISOString()
        quotaRows.set(key, existing)
        return {
          data: [{
            allowed: false,
            request_count: existing.request_count,
            monthly_limit: existing.monthly_limit,
            safe_limit: existing.safe_limit,
            circuit_open: true,
            tripped_at: existing.tripped_at,
          }],
          error: null,
        }
      }

      existing.request_count += inc
      existing.circuit_open = existing.request_count >= existing.safe_limit
      if (existing.circuit_open) {
        existing.tripped_at = existing.tripped_at ?? new Date().toISOString()
      }
      quotaRows.set(key, existing)
      return {
        data: [{
          allowed: true,
          request_count: existing.request_count,
          monthly_limit: existing.monthly_limit,
          safe_limit: existing.safe_limit,
          circuit_open: existing.circuit_open,
          tripped_at: existing.tripped_at,
        }],
        error: null,
      }
    },
    from: (table) => {
      if (table !== 'api_quota_usage') {
        throw new Error(`Unexpected table ${table}`)
      }
      let providerFilter = null
      let periodFilter = null
      const chain = {
        select: () => chain,
        eq: (col, val) => {
          if (col === 'provider') providerFilter = val
          if (col === 'period_ym') periodFilter = val
          return chain
        },
        in: () => chain,
        maybeSingle: async () => {
          const row = quotaRows.get(`${providerFilter}:${periodFilter}`) ?? null
          return { data: row, error: null }
        },
      }
      return chain
    },
  }

  const clientPath = path.join(SRC, 'config', 'supabaseClient.ts')
  require.cache[clientPath] = {
    id: clientPath,
    filename: clientPath,
    loaded: true,
    exports: { adminClient: fakeAdminClient, publicClient: fakeAdminClient },
  }

  const { checkAndConsumeQuota } = require(path.join(SRC, 'services', 'mapQuotaService.ts'))
  const { getMapboxUsageState, selectMapProvider } = require(path.join(SRC, 'services', 'mapboxUsageService.ts'))

  const nearCap = await checkAndConsumeQuota('mapbox_web_loads', 44999)
  assert.equal(nearCap.allowed, true)
  assert.equal(nearCap.circuitOpen, false)
  assert.equal(nearCap.remaining, 1)

  const hit45k = await checkAndConsumeQuota('mapbox_web_loads', 1)
  assert.equal(hit45k.allowed, true)
  assert.equal(hit45k.requestCount, 45000)
  assert.equal(hit45k.circuitOpen, true)
  assert.equal(hit45k.usagePct, 90)

  const over45k = await checkAndConsumeQuota('mapbox_web_loads', 1)
  assert.equal(over45k.allowed, false)
  assert.equal(over45k.fallbackEngine, 'osm')
  assert.equal(over45k.circuitOpen, true)

  // Other Mapbox meters stay completely independent
  const searchMeter = await checkAndConsumeQuota('mapbox_search_box', 1)
  assert.equal(searchMeter.allowed, true)
  assert.equal(searchMeter.requestCount, 1)
  assert.equal(searchMeter.circuitOpen, false)

  const usageState = await getMapboxUsageState('mapbox_web_loads')
  assert.equal(usageState.circuitOpen, true)
  assert.equal(usageState.mapEngineOverride, 'osm')
  assert.equal(selectMapProvider('ADMIN', usageState), 'osm')
})
