import assert from 'node:assert/strict'
import test from 'node:test'
import {
  areAllocationRowsEqual,
  areProjectFieldsEqual,
  buildAllocationsBaseline,
  buildProjectBaseline,
  formatGroupedNumber,
  getCurrencySymbol,
  isValidSettingsTab,
  mapPhaseToStage,
  sanitizeDecimalInput,
} from '@/modules/settings/types'
import {
  buildTeamCacheKey,
  filterTeamMembers,
  isAbortError,
  normalizeTeamQuery,
  TeamSearchCache,
} from '@/modules/settings/hooks/teamSearchUtils'

test('currency formatting uses Indian numbering for INR and standard grouping for USD/EUR', () => {
  assert.equal(getCurrencySymbol('INR'), '₹')
  assert.equal(getCurrencySymbol('USD'), '$')
  assert.equal(getCurrencySymbol('EUR'), '€')

  assert.equal(formatGroupedNumber('1200000', 'INR'), '12,00,000')
  assert.equal(formatGroupedNumber('11999999.99', 'INR'), '1,19,99,999.99')
  assert.equal(formatGroupedNumber('0', 'INR'), '0')
  assert.equal(formatGroupedNumber('', 'INR'), '')

  assert.equal(formatGroupedNumber('1200000', 'USD'), '1,200,000')
  assert.equal(formatGroupedNumber('1200000.5', 'EUR'), '1,200,000.5')
})

test('sanitizeDecimalInput cleans formatted values and enforces decimal precision', () => {
  assert.equal(sanitizeDecimalInput('₹ 12,00,000'), '1200000')
  assert.equal(sanitizeDecimalInput('12,345.6789'), '12345.67')
  assert.equal(sanitizeDecimalInput('12.3.4'), '12.34')
  assert.equal(sanitizeDecimalInput('abc'), '')
})

test('dirty-state comparison detects real edits and ignores order/formatting noise', () => {
  const baseProject = {
    id: 'proj-1',
    name: 'Monsoon Nights',
    ownerId: 'user-1',
    ownerName: 'Test EP',
    location: 'Mumbai',
    status: 'pre-production',
    projectPhase: 'planning',
    projectType: '',
    productionHouse: '',
    client: '',
    director: '',
    language: '',
    description: '',
    progressPercent: 10,
    spentAmount: 100000,
    isOverBudget: false,
    budgetUSD: 1200000,
    currency: 'INR',
    activeCrew: 4,
    startDate: '2026-09-01',
    endDate: '2026-10-01',
    enabledDepartments: ['camera', 'production'],
    otRulesLabel: '1.5x after 12 hrs',
  }

  const baseline = buildProjectBaseline(baseProject)
  assert.equal(areProjectFieldsEqual(baseline, { ...baseline }), true)
  assert.equal(
    areProjectFieldsEqual(baseline, { ...baseline, enabledDepartments: ['production', 'camera'] }),
    true,
  )
  assert.equal(areProjectFieldsEqual(baseline, { ...baseline, budget: '1200000.00' }), true)
  assert.equal(areProjectFieldsEqual(baseline, { ...baseline, name: 'Monsoon Days' }), false)
  assert.equal(areProjectFieldsEqual(baseline, { ...baseline, projectPhase: 'pre_production' }), false)
  assert.equal(
    areProjectFieldsEqual(baseline, { ...baseline, enabledDepartments: ['camera', 'production', 'art'] }),
    false,
  )

  const baseRows = buildAllocationsBaseline('proj-1', [
    {
      id: 'a1',
      projectId: 'proj-1',
      department: 'camera',
      allocatedAmount: 300000,
      allocatedPercentage: 25,
      createdAt: '2026-09-01T00:00:00Z',
    },
  ])
  assert.equal(areAllocationRowsEqual(baseRows, [...baseRows]), true)
  const modifiedRows = baseRows.map(row =>
    row.department === 'camera' ? { ...row, allocatedAmount: '350000' } : row,
  )
  assert.equal(areAllocationRowsEqual(baseRows, modifiedRows), false)
})

test('mapPhaseToStage and isValidSettingsTab map project workflow states cleanly', () => {
  assert.equal(mapPhaseToStage('planning'), 'pre-production')
  assert.equal(mapPhaseToStage('pre_production'), 'pre-production')
  assert.equal(mapPhaseToStage('production'), 'shooting')
  assert.equal(mapPhaseToStage('post_production'), 'post')
  assert.equal(mapPhaseToStage('completed'), 'post')

  assert.equal(isValidSettingsTab('general'), true)
  assert.equal(isValidSettingsTab('budget'), true)
  assert.equal(isValidSettingsTab('team'), true)
  assert.equal(isValidSettingsTab('phase'), true)
  assert.equal(isValidSettingsTab('unknown'), false)
  assert.equal(isValidSettingsTab(null), false)
})

test('team search filtering matches name, role, and email case-insensitively', () => {
  const members = [
    { userId: 'u1', name: 'Asha Menon', email: 'asha@film.in', role: 'Executive Producer', isOwner: true, isYou: true, canManage: false, joinedAt: null },
    { userId: 'u2', name: 'Rohan Kapoor', email: 'rohan@camera.in', role: 'DOP', isOwner: false, isYou: false, canManage: true, joinedAt: null },
    { userId: 'u3', name: 'Meera Nair', email: null, role: '1st AD', isOwner: false, isYou: false, canManage: true, joinedAt: null },
  ]

  assert.equal(filterTeamMembers(members, '').length, 3)
  assert.deepEqual(filterTeamMembers(members, normalizeTeamQuery('  ROHAN ')).map(m => m.userId), ['u2'])
  assert.deepEqual(filterTeamMembers(members, normalizeTeamQuery('1st ad')).map(m => m.userId), ['u3'])
  assert.deepEqual(filterTeamMembers(members, normalizeTeamQuery('film.in')).map(m => m.userId), ['u1'])
  assert.equal(filterTeamMembers(members, 'nonexistent').length, 0)
})

test('TeamSearchCache enforces TTL, 50-entry cap, and project invalidation', () => {
  const cache = new TeamSearchCache(1000, 3)
  const baseEntry = { members: [], canAssignProducerRoles: true, timestamp: 1000 }

  cache.set(buildTeamCacheKey('p1', 'a'), { ...baseEntry, timestamp: 1000 })
  cache.set(buildTeamCacheKey('p1', 'b'), { ...baseEntry, timestamp: 1000 })
  cache.set(buildTeamCacheKey('p2', 'c'), { ...baseEntry, timestamp: 1000 })
  assert.equal(cache.size, 3)

  // Hit refreshes 'p1::a' so 'p1::b' becomes oldest
  assert.ok(cache.get('p1::a', 1500))
  cache.set(buildTeamCacheKey('p1', 'd'), { ...baseEntry, timestamp: 1500 })
  assert.equal(cache.size, 3)
  assert.equal(cache.get('p1::b', 1600), null)
  assert.ok(cache.get('p1::a', 1600))

  // TTL expiry
  assert.equal(cache.get('p1::a', 2500), null)

  // Project-scoped invalidation keeps other projects intact
  cache.invalidateProject('p1')
  assert.equal(cache.get('p1::d', 1600), null)
  assert.ok(cache.get('p2::c', 1600))

  assert.equal(isAbortError(new DOMException('Aborted', 'AbortError')), true)
  assert.equal(isAbortError(new Error('Network error')), false)
})

