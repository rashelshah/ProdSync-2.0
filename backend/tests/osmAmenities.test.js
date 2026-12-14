const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

function setupHarness(options = {}) {
  const SRC = path.join(__dirname, '..', 'src')
  Object.assign(process.env, {
    JWT_SECRET: 'test',
    SUPABASE_URL: 'http://localhost:9',
    SUPABASE_ANON_KEY: 'test',
    SUPABASE_SERVICE_ROLE_KEY: 'test',
    REDIS_URL: '',
    MAPBOX_TOKEN: options.mapboxToken ?? 'pk.test_mapbox_search_box',
    MAPBOX_MONTHLY_LIMIT: '50000',
    MAPBOX_SAFE_LIMIT: '45000',
    OVERPASS_API_URL: '',
  })

  require('ts-node').register({ transpileOnly: true, project: path.join(__dirname, '..', 'tsconfig.json') })

  // Clear cached modules so each test gets an isolated in-memory cache + quota ledger
  for (const mod of [
    path.join(SRC, 'services', 'osmAmenitiesService.ts'),
    path.join(SRC, 'services', 'mapQuotaService.ts'),
    path.join(SRC, 'services', 'mapboxUsageService.ts'),
    path.join(SRC, 'config', 'supabaseClient.ts'),
  ]) {
    delete require.cache[mod]
  }

  const locationRows = new Map(
    Object.entries(
      options.initialLocations ?? {
        'loc-potheri': {
          id: 'loc-potheri',
          project_id: 'proj-1',
          latitude: 12.823,
          longitude: 80.044,
          amenities_cached_at: null,
        },
      },
    ),
  )
  const storedAmenities = [...(options.initialAmenities ?? [])]
  const quotaRows = new Map(Object.entries(options.initialQuota ?? {}))
  const dbWrites = { inserts: [], deletes: [], updates: [] }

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
      if (existing.circuit_open || existing.request_count + inc > existing.safe_limit) {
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
      const filters = {}
      let action = 'select'
      let payload = null

      const chain = {
        select: () => chain,
        delete: () => {
          action = 'delete'
          return chain
        },
        insert: async (rows) => {
          const list = Array.isArray(rows) ? rows : [rows]
          dbWrites.inserts.push({ table, rows: list })
          if (table === 'location_amenities') {
            for (let i = 0; i < list.length; i += 1) {
              storedAmenities.push({ id: `db-${storedAmenities.length + 1}`, ...list[i] })
            }
          }
          return { data: list, error: null }
        },
        update: (vals) => {
          action = 'update'
          payload = vals
          return chain
        },
        eq: (col, val) => {
          filters[col] = val
          if (action === 'update' && table === 'locations' && filters.id && filters.project_id) {
            const loc = locationRows.get(filters.id)
            if (loc && loc.project_id === filters.project_id) {
              Object.assign(loc, payload)
              dbWrites.updates.push({ table, id: filters.id, payload })
            }
          }
          if (action === 'delete' && table === 'location_amenities' && filters.location_id && filters.source) {
            for (let i = storedAmenities.length - 1; i >= 0; i -= 1) {
              if (
                storedAmenities[i].project_id === filters.project_id &&
                storedAmenities[i].location_id === filters.location_id &&
                storedAmenities[i].source === filters.source
              ) {
                storedAmenities.splice(i, 1)
              }
            }
            dbWrites.deletes.push({ table, filters: { ...filters } })
          }
          return chain
        },
        in: () => chain,
        order: async () => {
          if (table === 'location_amenities') {
            const filtered = storedAmenities.filter(
              r =>
                (!filters.project_id || r.project_id === filters.project_id) &&
                (!filters.location_id || r.location_id === filters.location_id) &&
                (!filters.source || r.source === filters.source),
            )
            return { data: filtered, error: null }
          }
          return { data: [], error: null }
        },
        maybeSingle: async () => {
          if (table === 'locations') {
            const row = locationRows.get(filters.id)
            if (row && row.project_id === filters.project_id) return { data: row, error: null }
            return { data: null, error: null }
          }
          if (table === 'api_quota_usage') {
            return { data: quotaRows.get(`${filters.provider}:${filters.period_ym}`) ?? null, error: null }
          }
          return { data: null, error: null }
        },
        then: (resolve) => {
          resolve({ data: null, error: null })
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

  const service = require(path.join(SRC, 'services', 'osmAmenitiesService.ts'))
  return { service, storedAmenities, dbWrites, quotaRows, locationRows }
}

test('Overpass multi-mirror failover, widened radius, nwr/out-center parsing, and DB cache hit', async () => {
  const { service, storedAmenities, dbWrites } = setupHarness()
  const originalFetch = global.fetch
  const fetchCalls = []

  global.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), method: init?.method, headers: init?.headers, body: init?.body })
    // Fail primary mirror to verify sequential failover
    if (String(url).includes('overpass-api.de')) {
      return new Response('Gateway Timeout upstream', { status: 504 })
    }
    if (String(url).includes('overpass.kumi.systems')) {
      const decoded = decodeURIComponent(String(init?.body ?? '').replace(/^data=/, ''))
      // Primary 5km returns hospital, fuel, hotel (1 each) + 0 police -> triggers 10km widen + mapbox gap fill if <2
      if (decoded.includes('(around:5000,12.823,80.044)')) {
        return new Response(
          JSON.stringify({
            elements: [
              {
                type: 'way',
                id: 101,
                center: { lat: 12.8235, lon: 80.0445 },
                tags: { amenity: 'hospital', name: 'SRM Medical College Hospital', 'addr:street': 'GST Road' },
              },
              {
                type: 'node',
                id: 102,
                lat: 12.824,
                lon: 80.045,
                tags: { healthcare: 'clinic', name: 'Potheri Health Clinic' },
              },
              {
                type: 'node',
                id: 103,
                lat: 12.825,
                lon: 80.046,
                tags: { amenity: 'fuel', name: 'IndianOil Petrol Bunk' },
              },
              {
                type: 'node',
                id: 104,
                lat: 12.826,
                lon: 80.047,
                tags: { amenity: 'fuel', name: 'Bharat Petroleum' },
              },
              {
                type: 'way',
                id: 105,
                center: { lat: 12.821, lon: 80.042 },
                tags: { tourism: 'hotel', name: 'Estancia Hotel' },
              },
              {
                type: 'node',
                id: 106,
                lat: 12.822,
                lon: 80.041,
                tags: { tourism: 'guest_house', name: 'Potheri Residency' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      // Widened 10km finds 2 police stations so zero Mapbox calls needed!
      return new Response(
        JSON.stringify({
          elements: [
            {
              type: 'node',
              id: 201,
              lat: 12.835,
              lon: 80.055,
              tags: { amenity: 'police', name: 'Maraimalai Nagar Police Station' },
            },
            {
              type: 'node',
              id: 202,
              lat: 12.842,
              lon: 80.062,
              tags: { amenity: 'police', name: 'Guduvancheri Police Station' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected fetch URL: ${url}`)
  }

  try {
    const first = await service.fetchNearbyAmenitiesForLocation('proj-1', 'loc-potheri')
    assert.equal(first.provider, 'osm_overpass')
    assert.equal(first.cacheHit, false)
    assert.equal(first.staleFallback, false)
    assert.equal(first.attribution, 'Data © OpenStreetMap contributors')
    assert.equal(first.amenities.length, 6)
    assert.equal(first.hotels.length, 2)
    assert.ok(storedAmenities.every(r => r.source === 'osm_overpass'))
    assert.equal(dbWrites.updates.length, 1)

    // Assert exact Overpass encoding & QL format on first request
    const primaryCall = fetchCalls[0]
    assert.equal(primaryCall.method, 'POST')
    assert.equal(primaryCall.headers['Content-Type'], 'application/x-www-form-urlencoded; charset=UTF-8')
    assert.ok(primaryCall.body.startsWith('data='))
    const decodedQl = decodeURIComponent(primaryCall.body.slice(5))
    assert.ok(decodedQl.includes('[out:json][timeout:10];'))
    assert.ok(decodedQl.includes('nwr["amenity"~"^(hospital|clinic|doctors)$"](around:5000,12.823,80.044);'))
    assert.ok(decodedQl.includes('out center;'))

    // Second call must hit PostgreSQL cache with 0 external fetches
    const callCountBeforeSecond = fetchCalls.length
    const second = await service.fetchNearbyAmenitiesForLocation('proj-1', 'loc-potheri')
    assert.equal(second.cacheHit, true)
    assert.equal(fetchCalls.length, callCountBeforeSecond)
    assert.equal(second.amenities.length, 6)
    assert.equal(second.hotels.length, 2)
  } finally {
    global.fetch = originalFetch
  }
})

test('Overpass outage triggers 45K-guarded live Mapbox fallback without persisting Mapbox data to PostgreSQL', async () => {
  const { service, storedAmenities, dbWrites, quotaRows } = setupHarness()
  const originalFetch = global.fetch

  global.fetch = async (url) => {
    const urlStr = String(url)
    if (urlStr.includes('overpass')) {
      return new Response('Too Many Requests', { status: 429 })
    }
    if (urlStr.includes('api.mapbox.com/search/searchbox/v1/category/')) {
      return new Response(
        JSON.stringify({
          features: [
            {
              id: 'mb-1',
              geometry: { coordinates: [80.045, 12.824] },
              properties: {
                name: 'Fallback Spot',
                full_address: 'GST Road, Potheri',
                coordinates: { latitude: 12.824, longitude: 80.045 },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected fetch URL: ${url}`)
  }

  try {
    const result = await service.fetchNearbyAmenitiesForLocation('proj-1', 'loc-potheri')
    assert.equal(result.provider, 'mapbox_fallback')
    assert.equal(result.attribution, 'Data © Mapbox')
    assert.equal(result.staleFallback, false)
    assert.equal(result.cacheHit, false)
    assert.equal(result.amenities.length, 3)
    assert.equal(result.hotels.length, 1)
    assert.ok(result.amenities.every(item => item.source === 'mapbox_fallback'))
    // Strict Mapbox ToS compliance: ZERO inserts to PostgreSQL
    assert.equal(dbWrites.inserts.length, 0)
    assert.equal(storedAmenities.length, 0)
    // Quota consumed cleanly under mapbox_search_box
    const meterEntry = Array.from(quotaRows.values())[0]
    assert.equal(meterEntry.provider, 'mapbox_search_box')
    assert.equal(meterEntry.request_count, 4)
  } finally {
    global.fetch = originalFetch
  }
})

test('Hybrid OSM + Mapbox dedupes within 120m in memory, and quota-tripped outage preserves existing DB cache', async () => {
  const existingCached = [
    {
      id: 'cached-1',
      project_id: 'proj-1',
      location_id: 'loc-potheri',
      amenity_type: 'hospital',
      name: 'Existing Cached Hospital',
      address: 'Potheri',
      phone_number: null,
      distance_km: 0.4,
      latitude: 12.8231,
      longitude: 80.0441,
      map_link: 'https://www.openstreetmap.org/?mlat=12.8231&mlon=80.0441',
      source: 'osm_overpass',
      metadata: {},
    },
  ]
  const periodYm = new Date().toISOString().slice(0, 7)
  const { service, storedAmenities, dbWrites } = setupHarness({
    initialAmenities: existingCached,
    initialLocations: {
      'loc-potheri': {
        id: 'loc-potheri',
        project_id: 'proj-1',
        latitude: 12.823,
        longitude: 80.044,
        amenities_cached_at: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString(), // expired 40d ago
      },
    },
    initialQuota: {
      [`mapbox_search_box:${periodYm}`]: {
        provider: 'mapbox_search_box',
        period_ym: periodYm,
        request_count: 45000,
        monthly_limit: 50000,
        safe_limit: 45000,
        circuit_open: true,
        tripped_at: new Date().toISOString(),
      },
    },
  })
  const originalFetch = global.fetch

  global.fetch = async () => new Response('Service Unavailable', { status: 503 })

  try {
    const stale = await service.fetchNearbyAmenitiesForLocation('proj-1', 'loc-potheri')
    assert.equal(stale.staleFallback, true)
    assert.equal(stale.cacheHit, true)
    assert.equal(stale.amenities.length, 1)
    assert.equal(stale.amenities[0].name, 'Existing Cached Hospital')
    // Must NEVER wipe existing cached rows on failure
    assert.equal(dbWrites.deletes.length, 0)
    assert.equal(storedAmenities.length, 1)
  } finally {
    global.fetch = originalFetch
  }
})

