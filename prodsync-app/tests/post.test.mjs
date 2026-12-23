import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { canAccessRoute, getDefaultAuthorizedPath, isPostOnly, rememberInvitePath, toProjectUser } from '../src/features/auth/access-rules.ts'
import { postTabsFor } from '../src/modules/post/tabs.ts'
import { awaitsSignature, changedFields, fileSize, isWebLink, money, optionalNumber, parseCodes, recentMonths, storageLevel, today, USUAL_DELIVERABLES } from '../src/modules/post/format.ts'
import { DELIVERABLE_KINDS } from '../../backend/src/utils/postDelivery.ts'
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
  const work = ['overview', 'units', 'pipeline', 'media', 'delivery', 'legal']
  const money = ['finance', 'claims']
  const expected = {
    admin: [...work, ...money, 'team', 'vendors', 'audit', 'flags'],
    executive: [...work, ...money, 'team', 'vendors', 'audit'],
    auditor: [...work, ...money, 'team', 'vendors', 'audit', 'flags'],
    dept_head: [...work, ...money, 'team', 'audit'],
    crew: [...work.filter(tab => tab !== 'legal'), 'claims'],
    qc: [...work, 'audit'],
    vendor: ['pipeline', 'media', 'delivery', 'legal', 'finance', 'claims'],
  }
  for (const [key, role] of Object.entries(POST_ROLES)) {
    const projectRole = ['executive_producer', 'line_producer'].includes(key) ? key : 'post_member'
    const access = resolvePostAccess({ projectRole, postRole: key, vendorId: role.tier === 'vendor' ? 'v1' : null })
    assert.deepEqual(postTabsFor(access), key === 'ott_post_executive' ? [...work, 'audit'] : expected[role.tier], role.title)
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

test('shot codes can be pasted one per line or with commas, in any mess', () => {
  assert.deepEqual(parseCodes(' VFX_010\r\n\nVFX_020, VFX_030,,\n '), ['VFX_010', 'VFX_020', 'VFX_030'])
  assert.deepEqual(parseCodes(' \n, '), [])
})

test('only real web addresses become links', () => {
  assert.ok(isWebLink('https://files.test/a.mov') && isWebLink('HTTP://files.test'))
  for (const link of ['javascript:alert(1)', ' https://x', 'data:text/html,x', '/Volumes/SAN/a.mov', '//evil.test', 'ftp://x']) assert.equal(isWebLink(link), false, link)
})

test('storage warns at 85% and alarms at 95%', () => {
  assert.deepEqual([[0, 100], [84.9, 100], [85, 100], [94.9, 100], [95, 100], [100, 100], [0, 0]].map(([used, capacity]) => storageLevel(used, capacity).tone), ['ok', 'ok', 'low', 'low', 'full', 'full', 'ok'])
})

test('forms send only what changed, and an empty number stays unknown', () => {
  assert.deepEqual(changedFields({ a: 1, b: null, c: 'x' }, { a: 1, b: 'new', c: '' }), { b: 'new', c: '' })
  assert.deepEqual([optionalNumber(''), optionalNumber(' '), optionalNumber('0'), optionalNumber('1.5')], [null, null, 0, 1.5])
  assert.match(today(), /^\d{4}-\d{2}-\d{2}$/)
})

test('the sign-off list holds only what this person can sign now and has not decided on yet', () => {
  const ready = { status: 'ready', blockers: [], network: null }
  const signed = { status: 'signed', blockers: [], network: null }
  assert.deepEqual(['production', 'network', null].map(as => awaitsSignature(ready, as)), [true, true, false])
  assert.deepEqual([awaitsSignature(signed, 'production'), awaitsSignature(signed, 'network')], [false, true])
  for (const status of ['not_ready', 'declined']) assert.equal(awaitsSignature({ ...ready, status, blockers: status === 'not_ready' ? ['x'] : [] }, 'production'), false)
  assert.equal(awaitsSignature({ ...ready, network: { current: true } }, 'network'), false)
  assert.equal(awaitsSignature({ ...ready, network: { current: false } }, 'network'), true, 'it changed since they signed')
})

test('the usual delivery list is one the server accepts as it is', () => {
  assert.ok(USUAL_DELIVERABLES.every(item => item.kind in DELIVERABLE_KINDS))
  assert.equal(new Set(USUAL_DELIVERABLES.map(item => item.name.toLowerCase())).size, USUAL_DELIVERABLES.length)
  assert.deepEqual([fileSize(10), fileSize(2048), fileSize(1.5 * 1024 * 1024)], ['1 KB', '2 KB', '1.5 MB'])
})

test('amounts show paise only when there are any', () => {
  assert.match(money(1500), /1,500$/)
  assert.match(money(1500.5), /1,500\.50$/)
  assert.match(money(0), /0$/)
})

test('the month list crosses the new year and never skips a short month', () => {
  const months = recentMonths(new Date(2026, 2, 31)).map(month => month.value)
  assert.equal(months.length, 12)
  assert.deepEqual([months[0], months[1], months[2], months[3], months[11]], ['2026-03', '2026-02', '2026-01', '2025-12', '2025-04'])
})
