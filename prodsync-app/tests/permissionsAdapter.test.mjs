import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clonePermissionProfile,
  getEffectiveAllowedModules,
  getEnabledModuleCount,
  getRoleAccessRole,
  getRolePresetPermissions,
  hasPermissionDiff,
  loadMemberPermissions,
  resetMemberPermissions,
  saveMemberPermissions,
} from '../src/features/auth/permissionsAdapter.ts'

test('role presets map Producer vs HOD vs Crew capabilities cleanly', () => {
  const ep = getRolePresetPermissions('Executive Producer')
  assert.equal(ep.guardrails.budgetTotals, true)
  assert.equal(ep.guardrails.crewRates, true)
  assert.equal(ep.modules.reports, 'approve')
  assert.equal(ep.modules.settings, 'approve')

  const dop = getRolePresetPermissions('DOP')
  assert.equal(dop.guardrails.budgetTotals, false)
  assert.equal(dop.guardrails.crewRates, false)
  assert.equal(dop.modules.camera, 'approve')
  assert.equal(dop.modules.reports, 'none')
  assert.equal(dop.modules.settings, 'none')

  const crew = getRolePresetPermissions('Crew Member')
  assert.equal(getEnabledModuleCount(crew), 1)
  assert.deepEqual(getEffectiveAllowedModules(crew), ['crew'])
})

test('hasPermissionDiff detects module and guardrail changes accurately', () => {
  const base = getRolePresetPermissions('Production Manager')
  const copy = clonePermissionProfile(base)
  assert.equal(hasPermissionDiff(base, copy), false)

  copy.guardrails.budgetTotals = true
  assert.equal(hasPermissionDiff(base, copy), true)

  const copy2 = clonePermissionProfile(base)
  copy2.modules.locations = 'view'
  assert.equal(hasPermissionDiff(base, copy2), true)
})

test('load/save/reset permissions handle localStorage override scoping by project', () => {
  const store = new Map()
  const originalWindow = globalThis.window
  globalThis.window = {
    localStorage: {
      getItem: key => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key),
    },
  }

  try {
    const draft = clonePermissionProfile(getRolePresetPermissions('1st AD'))
    draft.modules.approvals = 'view'
    draft.guardrails.crewRates = true

    const saved = saveMemberPermissions('proj-1', 'user-42', '1st AD', draft)
    assert.equal(saved.isCustom, true)

    const loaded = loadMemberPermissions('proj-1', 'user-42', '1st AD')
    assert.equal(loaded.isCustom, true)
    assert.equal(loaded.modules.approvals, 'view')
    assert.equal(loaded.guardrails.crewRates, true)

    // Separate project remains at clean default preset
    const otherProj = loadMemberPermissions('proj-2', 'user-42', '1st AD')
    assert.equal(otherProj.isCustom, false)
    assert.equal(otherProj.modules.approvals, 'none')

    const reset = resetMemberPermissions('proj-1', 'user-42', '1st AD')
    assert.equal(reset.isCustom, false)
    assert.equal(loadMemberPermissions('proj-1', 'user-42', '1st AD').modules.approvals, 'none')
  } finally {
    if (originalWindow === undefined) {
      delete globalThis.window
    } else {
      globalThis.window = originalWindow
    }
  }
})

test('getRoleAccessRole maps title to expected UserRole', () => {
  assert.equal(getRoleAccessRole('Executive Producer'), 'EP')
  assert.equal(getRoleAccessRole('Line Producer'), 'LineProducer')
  assert.equal(getRoleAccessRole('DOP'), 'HOD')
  assert.equal(getRoleAccessRole('1st AD'), 'Supervisor')
  assert.equal(getRoleAccessRole('Driver'), 'Driver')
  assert.equal(getRoleAccessRole('Data Wrangler'), 'DataWrangler')
  assert.equal(getRoleAccessRole('Crew Member'), 'Crew')
})
