import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { canAccessRoute, getDefaultAuthorizedPath, isPostOnly, rememberInvitePath, toProjectUser } from '../src/features/auth/access-rules.ts'
import { postTabsFor } from '../src/modules/post/tabs.ts'
import { POST_ROLES, resolvePostAccess } from '../../backend/src/utils/postRoles.ts'

const store = new Map()
globalThis.window = { localStorage: { getItem: key => store.get(key) ?? null, setItem: (key, value) => store.set(key, value), removeItem: key => store.delete(key) } }
beforeEach(() => store.clear())

const userWith = modules => toProjectUser({ id: 'u1', name: 'Test' }, { accessRole: 'CREW', role: 'x', department: 'post', modules })

test('someone who is only in Post can open Post and their projects, nothing else', () => {
  const user = userWith(['post'])
  assert.equal(isPostOnly(user), true)
  const routes = ['dashboard', 'screenplay', 'projects', 'budget', 'transport', 'camera', 'crew', 'expenses', 'actors', 'wardrobe', 'accommodation', 'food-beverages', 'locations', 'approvals', 'reports', 'post', 'settings']
  assert.deepEqual(routes.filter(route => canAccessRoute(user, route)), ['projects', 'post'])
})

test('crew who also work in Post are not treated as Post-only, nor is someone with no access yet', () => {
  assert.equal(isPostOnly(userWith(['camera', 'post'])), false)
  assert.equal(isPostOnly(userWith([])), false)
  assert.equal(isPostOnly(null), false)
  assert.equal(isPostOnly(undefined), false)
  assert.equal(canAccessRoute(userWith(['camera']), 'post'), false)
})

test('each role sees exactly its own tabs', () => {
  const expected = {
    admin: ['units', 'team', 'vendors', 'audit', 'flags'],
    executive: ['units', 'team', 'vendors', 'audit'],
    auditor: ['units', 'team', 'vendors', 'audit', 'flags'],
    dept_head: ['units', 'team', 'audit'],
    crew: ['units'],
    qc: ['units', 'audit'],
    vendor: [],
  }
  for (const [key, role] of Object.entries(POST_ROLES)) {
    const projectRole = ['executive_producer', 'line_producer'].includes(key) ? key : 'post_member'
    const access = resolvePostAccess({ projectRole, postRole: key, vendorId: role.tier === 'vendor' ? 'v1' : null })
    assert.deepEqual(postTabsFor(access), key === 'ott_post_executive' ? ['units', 'audit'] : expected[role.tier], role.title)
  }
  const owner = resolvePostAccess({ projectRole: 'executive_producer', isOwner: true })
  assert.deepEqual(postTabsFor(owner), expected.admin, 'the owner can set everything up')
})

test('an invite survives signing in, including being asked for twice', () => {
  rememberInvitePath('/post/join/abc123', false)
  rememberInvitePath('/auth', false)
  assert.equal(getDefaultAuthorizedPath(), '/post/join/abc123')
  rememberInvitePath('/post/join/abc123', true)
  assert.equal(getDefaultAuthorizedPath(), '/post/join/abc123', 'opening it does not clear it yet')
  rememberInvitePath('/post', true)
  assert.equal(getDefaultAuthorizedPath(), '/projects', 'moving on does')
})

test('project invites are remembered too, the newest link wins, and signed-in visits store nothing', () => {
  rememberInvitePath('/join/first', false)
  rememberInvitePath('/post/join/second', false)
  assert.equal(getDefaultAuthorizedPath(), '/post/join/second')
  store.clear()
  rememberInvitePath('/post/join/third', true)
  assert.equal(getDefaultAuthorizedPath(), '/projects')
})

test('a tampered or unrelated saved path never becomes a redirect', () => {
  for (const path of ['https://evil.test/join/x', '//evil.test/join/x', '/budget', '/post/join/', '/post/join/a/b', '/join', 'javascript:alert(1)', '']) {
    store.set('prodsync.pending_invite', path)
    assert.equal(getDefaultAuthorizedPath(), '/projects', path)
    rememberInvitePath(path, false)
    assert.equal(getDefaultAuthorizedPath(), '/projects', path)
  }
})
