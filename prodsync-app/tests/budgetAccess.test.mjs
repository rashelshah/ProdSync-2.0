import test from 'node:test'
import assert from 'node:assert/strict'
import { canAccessDepartmentPath, canAccessRoute, toProjectUser } from '../src/features/auth/access-rules.ts'
import { PROJECT_ROLES, roleSeesBudget } from '../../backend/src/utils/projectRoles.ts'

const asUser = definition => toProjectUser({ id: 'u1', name: 'Test' }, {
  accessRole: definition.accessRole,
  role: definition.title,
  department: definition.department,
  modules: definition.modules,
})

test('the app opens the budget to exactly the roles the server does', () => {
  const opened = []
  for (const [role, definition] of Object.entries(PROJECT_ROLES)) {
    assert.equal(canAccessRoute(asUser(definition), 'budget'), roleSeesBudget(role), definition.title)
    if (roleSeesBudget(role)) opened.push(definition.title)
  }
  assert.deepEqual(opened, ['Executive Producer', 'Line Producer'])
})

test('nobody sees the budget without a role, or when previewing a member who may not', () => {
  assert.equal(canAccessRoute(null, 'budget'), false)
  assert.equal(canAccessRoute({ ...asUser(PROJECT_ROLES.executive_producer), budgetTotalsOverride: false }, 'budget'), false)
})

test('links between modules only show where the role can go', () => {
  for (const [role, definition] of Object.entries(PROJECT_ROLES)) {
    for (const path of ['/wardrobe', '/locations', '/transport', '/actors', '/expenses', '/camera']) {
      assert.equal(canAccessDepartmentPath(asUser(definition), path), definition.modules.includes(path.slice(1)), `${role} ${path}`)
    }
    assert.equal(canAccessDepartmentPath(asUser(definition), '/budget'), roleSeesBudget(role), role)
  }
})
